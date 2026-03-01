"""FastAPI backend: file upload, WebSocket streaming, session management."""
import asyncio
import json
import logging
import os
import re
import uuid
from contextlib import asynccontextmanager
from typing import AsyncGenerator, Any

from fastapi import Body, FastAPI, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from agent import cleanup_session, get_or_create_session, get_session
from config import PARSED_DIR, UPLOAD_DIR
from tools.nemotron import _vector_store, get_graph, get_page_texts, get_summary, run_nemotron_embed, set_page_texts
from tools.paper import chunk_text, extract_text_direct, image_to_base64, pdf_to_page_images

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s – %(message)s")
logger = logging.getLogger(__name__)

os.makedirs(UPLOAD_DIR, exist_ok=True)
os.makedirs(PARSED_DIR, exist_ok=True)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("PaperMentor backend starting up")
    yield
    logger.info("PaperMentor backend shutting down")


app = FastAPI(title="PaperMentor API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Health check
# ---------------------------------------------------------------------------

@app.get("/api/health")
async def health():
    return {"status": "ok", "service": "PaperMentor"}


# ---------------------------------------------------------------------------
# PDF Upload
# ---------------------------------------------------------------------------

@app.post("/api/upload")
async def upload_paper(
    file: UploadFile = File(...),
    knowledge_level: str = Form("intermediate"),
    existing_session_id: str = Form(None),
    user_id: str = Form(""),
):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are accepted")

    # Determine session: reuse existing or create new
    if existing_session_id:
        session_id = existing_session_id
        session = get_or_create_session(session_id, knowledge_level, user_id, PARSED_DIR)
    else:
        session_id = str(uuid.uuid4())
        session = get_or_create_session(session_id, knowledge_level, user_id, PARSED_DIR)

    session_upload_dir = os.path.join(UPLOAD_DIR, session_id)
    os.makedirs(session_upload_dir, exist_ok=True)

    # Save the PDF
    safe_name = os.path.basename(file.filename)
    pdf_path = os.path.join(session_upload_dir, safe_name)
    content = await file.read()
    with open(pdf_path, "wb") as f:
        f.write(content)

    logger.info(f"Uploaded PDF: {pdf_path} ({len(content):,} bytes)")

    # Get page count instantly from PDF metadata (no rendering needed)
    import fitz as _fitz
    _doc = _fitz.open(pdf_path)
    num_pages = len(_doc)
    _doc.close()

    # Render page images in background — create_task needs a coroutine, not a Future
    async def _render_pages():
        await asyncio.get_event_loop().run_in_executor(None, pdf_to_page_images, pdf_path, PARSED_DIR, session_id)
    asyncio.create_task(_render_pages())

    paper_title = safe_name.replace(".pdf", "")
    paper_id = str(uuid.uuid4())[:8]

    # Track paper in session
    if not existing_session_id:
        session.pdf_path = pdf_path
        session.paper_title = paper_title

    session.add_paper(paper_id, paper_title, pdf_path, num_pages)

    return JSONResponse({
        "session_id": session_id,
        "paper_id": paper_id,
        "filename": safe_name,
        "num_pages": num_pages,
        "knowledge_level": knowledge_level,
        "status": "ready",
    })


# ---------------------------------------------------------------------------
# Serve page images
# ---------------------------------------------------------------------------

@app.get("/api/pages/{session_id}/{page_filename}")
async def get_page_image(session_id: str, page_filename: str):
    """Serve a parsed page PNG."""
    path = os.path.join(PARSED_DIR, session_id, page_filename)
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail="Page image not found")
    return FileResponse(path, media_type="image/png")


@app.get("/api/pages/{session_id}")
async def list_page_images(session_id: str):
    """List all parsed page images for a session."""
    session_dir = os.path.join(PARSED_DIR, session_id)
    if not os.path.isdir(session_dir):
        return JSONResponse({"pages": []})
    pages = sorted(f for f in os.listdir(session_dir) if f.endswith(".png"))
    return JSONResponse({"pages": pages})


# ---------------------------------------------------------------------------
# Fast parsing pipeline (bypasses agent for speed)
# ---------------------------------------------------------------------------

async def parse_paper_pipeline(pdf_path: str, session_id: str, paper_id: str = "main", paper_title: str = "") -> AsyncGenerator[dict[str, Any], None]:
    """Extract text with PyMuPDF, chunk, embed via NVIDIA, store in vector store.

    Yields parse_progress dicts so the frontend can show live progress,
    then a final parse_done when complete.
    """
    EMBED_BATCH = 24  # chunks per NVIDIA embed call (smaller = more concurrency, better for small papers)

    # Step 1: extract text with PyMuPDF (local, instant)
    yield {"type": "parse_progress", "stage": "extracting", "page": 0, "total": 0,
           "message": "Extracting text from PDF…"}
    pages = extract_text_direct(pdf_path)
    if not pages:
        yield {"type": "error", "content": "Could not extract text. Is this a scanned image-only PDF?"}
        return

    total_pages = len(pages)

    # Step 2: chunk each page
    all_chunks: list[str] = []
    all_meta: list[dict] = []
    for page_data in pages:
        page_num = page_data["page"]
        text = page_data["text"]
        yield {"type": "parse_progress", "stage": "chunking",
               "page": page_num, "total": total_pages,
               "message": f"Chunking page {page_num}/{total_pages}…"}
        for chunk in chunk_text(text, chunk_size=400, overlap=50):
            all_chunks.append(chunk)
            all_meta.append({"page": page_num, "paper_id": paper_id, "paper_title": paper_title})

    if not all_chunks:
        yield {"type": "error", "content": "No readable text found — the PDF may be image-only."}
        return

    # Step 3: embed in batches via NVIDIA — run up to 3 batches concurrently
    CONCURRENT = 3
    batches = [all_chunks[i:i + EMBED_BATCH] for i in range(0, len(all_chunks), EMBED_BATCH)]
    n_batches = len(batches)
    all_embeddings: list[list[float]] = [None] * len(all_chunks)  # type: ignore

    yield {"type": "parse_progress", "stage": "embedding",
           "page": 0, "total": n_batches,
           "message": f"Embedding {len(all_chunks)} chunks in {n_batches} batch{'es' if n_batches != 1 else ''}…"}

    for window_start in range(0, n_batches, CONCURRENT):
        window = batches[window_start:window_start + CONCURRENT]
        tasks = [run_nemotron_embed({"texts": b, "input_type": "passage"}) for b in window]
        results = await asyncio.gather(*tasks)
        for rel_idx, (result, batch) in enumerate(zip(results, window)):
            abs_batch_idx = window_start + rel_idx
            data = json.loads(result["content"][0]["text"])
            if "error" in data:
                yield {"type": "error", "content": f"Embedding failed: {data['error']}"}
                return
            chunk_start = abs_batch_idx * EMBED_BATCH
            for j, emb in enumerate(data["embeddings"]):
                all_embeddings[chunk_start + j] = emb
        done = min(window_start + CONCURRENT, n_batches)
        yield {"type": "parse_progress", "stage": "embedding",
               "page": done, "total": n_batches,
               "message": f"Embedded batch {done}/{n_batches}…"}

    # Step 4: append to vector store (supports multi-paper)
    yield {"type": "parse_progress", "stage": "indexing",
           "page": total_pages, "total": total_pages,
           "message": f"Indexing {len(all_chunks)} chunks…"}
    if session_id not in _vector_store:
        _vector_store[session_id] = []
    _vector_store[session_id].extend([
        {"text": chunk, "embedding": emb, "metadata": meta}
        for chunk, emb, meta in zip(all_chunks, all_embeddings, all_meta)
    ])
    logger.info(f"Session {session_id}: indexed {len(all_chunks)} chunks from {total_pages} pages (paper_id={paper_id})")

    # Store full page texts for the highlight-to-chat feature
    set_page_texts(session_id, pages)

    # Step 5: kick off background tasks (graph + summary)
    asyncio.create_task(_extract_graph(session_id, all_chunks))
    asyncio.create_task(_extract_summary(session_id, all_chunks, paper_title))

    yield {"type": "parse_done",
           "chunks": len(all_chunks),
           "pages": total_pages,
           "paper_id": paper_id,
           "message": f"Ready! {len(all_chunks)} chunks indexed from {total_pages} pages."}


def _parse_json_response(raw: str) -> dict | None:
    """Robustly extract a JSON object from a model response.

    Handles: plain JSON, markdown code fences (```json ... ```), and JSON
    embedded in surrounding explanation text.
    """
    # 1. Try direct parse first
    try:
        return json.loads(raw.strip())
    except json.JSONDecodeError:
        pass

    # 2. Strip markdown code fences
    stripped = re.sub(r"```(?:json)?\s*", "", raw).strip().rstrip("`").strip()
    try:
        return json.loads(stripped)
    except json.JSONDecodeError:
        pass

    # 3. Extract between first { and last }
    start = raw.find("{")
    end = raw.rfind("}")
    if start != -1 and end != -1 and end > start:
        try:
            return json.loads(raw[start:end + 1])
        except json.JSONDecodeError:
            pass

    return None


def _graph_fallback_from_prose(raw: str) -> dict | None:
    """Extract nodes from numbered/bulleted lists when model ignores JSON instruction."""
    import re as _re
    # Match lines like: "1. **Concept Name**" or "- **Concept Name**" or "1. Concept Name"
    patterns = [
        _re.compile(r"^\s*\d+\.\s+\*\*(.+?)\*\*", _re.MULTILINE),  # 1. **Bold**
        _re.compile(r"^\s*[-•]\s+\*\*(.+?)\*\*", _re.MULTILINE),   # - **Bold**
        _re.compile(r"^\s*\d+\.\s+([A-Z][^\n]{3,50})", _re.MULTILINE),  # 1. Capitalized Line
    ]
    labels: list[str] = []
    for pat in patterns:
        found = [m.group(1).strip() for m in pat.finditer(raw)]
        if len(found) >= 4:
            labels = found[:12]
            break
    if len(labels) < 4:
        return None
    # Assign types in rotation: concept, method, concept, result, ...
    type_cycle = ["concept", "method", "concept", "result", "concept", "method", "dataset", "concept"]
    nodes = [{"id": f"n{i}", "label": lbl, "type": type_cycle[i % len(type_cycle)]} for i, lbl in enumerate(labels)]
    # Connect each node to the next to form a chain with a hub
    edges = []
    for i in range(1, len(nodes)):
        edges.append({"source": "n0", "target": f"n{i}", "label": "relates to"})
    return {"nodes": nodes, "edges": edges}


async def _extract_graph(session_id: str, chunks: list[str]) -> None:
    """Background task: extract knowledge graph nodes/edges from paper text via Nemotron."""
    from tools.nemotron import run_nemotron_reason, set_graph
    try:
        # Take first ~2000 words
        combined = " ".join(chunks)
        words = combined.split()
        sample = " ".join(words[:2000])

        prompt = (
            "Extract 8-12 key concepts from the paper below.\n"
            'Output ONLY this JSON (no other text):\n'
            '{"nodes":[{"id":"n1","label":"Name","type":"concept"}],'
            '"edges":[{"source":"n1","target":"n2","label":"relates to"}]}\n'
            "Valid types: concept, method, dataset, result\n\n"
            f"{sample}"
        )
        result = await run_nemotron_reason({
            "prompt": prompt,
            "enable_thinking": False,
            "system": (
                "You are a JSON API. Output ONLY a raw JSON object. "
                "No markdown, no code fences, no explanation, no numbered lists. "
                "Start your response with { and end with }."
            ),
        })
        raw = result["content"][0]["text"]

        graph_data = _parse_json_response(raw)
        if not (graph_data and "nodes" in graph_data and "edges" in graph_data):
            logger.warning(f"Graph JSON parse failed for {session_id}, trying prose fallback. Raw: {raw[:120]}")
            graph_data = _graph_fallback_from_prose(raw)

        if graph_data and graph_data.get("nodes"):
            set_graph(session_id, graph_data)
            logger.info(f"Graph extracted for session {session_id}: {len(graph_data.get('nodes', []))} nodes")
        else:
            logger.warning(f"Graph extraction: could not build graph for session {session_id}")
    except Exception as e:
        logger.warning(f"Graph extraction failed for {session_id}: {e}")


async def _extract_summary(session_id: str, chunks: list[str], paper_title: str) -> None:
    """Background task: generate structured paper summary via Nemotron reasoning."""
    from tools.nemotron import run_nemotron_reason, set_summary
    try:
        combined = " ".join(chunks)
        words = combined.split()
        sample = " ".join(words[:3000])

        prompt = (
            f'Analyze this research paper titled "{paper_title}" and return a structured summary as JSON.\n'
            "Return ONLY valid JSON in this exact format (no markdown, no explanation):\n"
            '{"tldr": "2-3 sentence plain-English summary", '
            '"contributions": ["contribution 1", "contribution 2", "contribution 3"], '
            '"methodology": "paragraph describing the approach and methods", '
            '"results": "paragraph describing key quantitative and qualitative results", '
            '"limitations": "paragraph describing limitations and future work"}\n\n'
            f"Paper text:\n{sample}"
        )
        result = await run_nemotron_reason({"prompt": prompt, "enable_thinking": False})
        raw = result["content"][0]["text"]

        summary_data = _parse_json_response(raw)
        if summary_data and "tldr" in summary_data:
            set_summary(session_id, summary_data)
            logger.info(f"Summary extracted for session {session_id}")
        else:
            logger.warning(f"Summary extraction: could not parse JSON for session {session_id}. Raw: {raw[:200]}")
    except Exception as e:
        logger.warning(f"Summary extraction failed for {session_id}: {e}")


# ---------------------------------------------------------------------------
# WebSocket streaming endpoint
# ---------------------------------------------------------------------------

@app.websocket("/ws/{session_id}")
async def websocket_endpoint(websocket: WebSocket, session_id: str):
    await websocket.accept()
    logger.info(f"WebSocket connected: {session_id}")

    session = get_or_create_session(session_id)

    # Detect server restart: session exists in registry but has no parsed data
    if not session.pdf_path:
        await websocket.send_json({
            "type": "server_restart",
            "content": "Server was restarted. Please re-upload your PDF to continue.",
        })

    try:
        while True:
            data = await websocket.receive_json()
            msg_type = data.get("type", "message")

            if msg_type == "message":
                content = data.get("content", "")
                if not content.strip():
                    continue

                # Inject session context into the message so the agent knows which session/files to access
                enriched = content
                if session.pdf_path and os.path.exists(session.pdf_path):
                    papers_info = session.papers_summary()
                    persona_ctx = session.persona.context_prompt()
                    enriched = (
                        f"[Session: {session_id} | PDF: {session.pdf_path} | "
                        f"Parsed images dir: {os.path.join(PARSED_DIR, session_id)} | "
                        f"Level: {session.knowledge_level}]\n"
                        f"[Papers loaded: {papers_info}]\n"
                        + (f"[Learner profile: {persona_ctx}]\n" if persona_ctx else "")
                        + f"\n{content}"
                    )
                session.persona.record_interaction(content, session.paper_title)
                session.persona.save(PARSED_DIR)

                async for chunk in session.send_message(enriched):
                    await websocket.send_json(chunk)

                # Signal end of response
                await websocket.send_json({"type": "done"})

            elif msg_type == "set_level":
                level = data.get("level", "intermediate")
                session.knowledge_level = level
                await websocket.send_json({"type": "level_set", "level": level})

            elif msg_type == "parse_paper":
                # Fast direct pipeline — bypasses the agent entirely
                paper_id = data.get("paper_id", "main")
                paper_title = data.get("paper_title", session.paper_title)
                # Look up pdf_path from session paper registry first, fallback to session default
                paper_entry = next((p for p in session.papers if p["paper_id"] == paper_id), None)
                pdf_path = (paper_entry["pdf_path"] if paper_entry else None) or session.pdf_path
                if not pdf_path:
                    await websocket.send_json({"type": "error", "content": "No PDF uploaded yet"})
                    continue
                async for chunk in parse_paper_pipeline(pdf_path, session_id, paper_id, paper_title):
                    await websocket.send_json(chunk)
                await websocket.send_json({"type": "done"})

            elif msg_type == "cancel":
                from agent import get_session as _get_session
                s = _get_session(session_id)
                if s:
                    s.cancel()
                # Ack immediately; the done chunk will arrive from send_message
                await websocket.send_json({"type": "pong"})

            elif msg_type == "ping":
                await websocket.send_json({"type": "pong"})

    except WebSocketDisconnect:
        logger.info(f"WebSocket disconnected: {session_id}")
    except Exception as e:
        logger.error(f"WebSocket error for {session_id}: {e}", exc_info=True)
        try:
            await websocket.send_json({"type": "error", "content": str(e)})
        except Exception:
            pass


# ---------------------------------------------------------------------------
# Persona endpoint
# ---------------------------------------------------------------------------

@app.get("/api/persona/{session_id}")
async def get_persona(session_id: str):
    session = get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    p = session.persona
    return JSONResponse({
        "interaction_count": p.interaction_count,
        "papers_read": p.papers_read,
        "recent_topics": p.concepts_mentioned[-10:],
        "knowledge_level": p.knowledge_level,
    })


# ---------------------------------------------------------------------------
# Knowledge graph endpoint
# ---------------------------------------------------------------------------

@app.get("/api/graph/{session_id}")
async def get_graph_endpoint(session_id: str):
    data = get_graph(session_id)
    if not data:
        raise HTTPException(status_code=404, detail="Graph not ready yet")
    return JSONResponse(data)


# ---------------------------------------------------------------------------
# Summary endpoint
# ---------------------------------------------------------------------------

@app.get("/api/summary/{session_id}")
async def get_summary_endpoint(session_id: str):
    from tools.nemotron import get_summary
    data = get_summary(session_id)
    if not data:
        raise HTTPException(status_code=404, detail="Summary not ready yet")
    return JSONResponse(data)


# ---------------------------------------------------------------------------
# Page text endpoint (for highlight-to-chat)
# ---------------------------------------------------------------------------

@app.get("/api/text/{session_id}")
async def get_text_endpoint(session_id: str):
    texts = get_page_texts(session_id)
    return JSONResponse({"pages": texts})


# ---------------------------------------------------------------------------
# Export study guide
# ---------------------------------------------------------------------------

@app.post("/api/export/{session_id}")
async def export_study_guide(session_id: str, body: dict = Body(...)):
    """Generate a markdown study guide from conversation history + session data."""
    from tools.nemotron import get_summary, run_nemotron_reason
    session = get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    messages = body.get("messages", [])
    graph = get_graph(session_id) or {}
    summary = get_summary(session_id) or {}
    persona = session.persona
    paper_title = session.paper_title

    # Build context for Nemotron
    msg_lines = []
    for m in messages[-30:]:  # last 30 messages
        role = "User" if m.get("role") == "user" else "PaperMentor"
        msg_lines.append(f"{role}: {m.get('content', '')[:300]}")
    conversation_excerpt = "\n".join(msg_lines)

    graph_concepts = ", ".join(n.get("label", "") for n in graph.get("nodes", []))
    tldr = summary.get("tldr", "")
    contributions = "\n".join(f"- {c}" for c in summary.get("contributions", []))

    prompt = (
        f'Create a comprehensive study guide for "{paper_title}" based on a learning session.\n\n'
        f"Paper TL;DR: {tldr}\n"
        f"Key contributions:\n{contributions}\n"
        f"Concepts explored: {graph_concepts}\n"
        f"Learner interactions: {persona.interaction_count}\n"
        f"Recent topics discussed: {', '.join(persona.concepts_mentioned[-10:])}\n\n"
        f"Conversation excerpt:\n{conversation_excerpt}\n\n"
        "Generate a Markdown study guide with these sections:\n"
        "# Study Guide: [Paper Title]\n"
        "## TL;DR\n"
        "## Key Concepts\n"
        "## What You Explored\n"
        "## Key Takeaways\n"
        "## Recommended Next Steps\n\n"
        "Make it personal to what the learner actually discussed. Use bullet points. Be concise."
    )

    result = await run_nemotron_reason({"prompt": prompt, "enable_thinking": False})
    markdown = result["content"][0]["text"]

    from fastapi.responses import Response as StreamResponse
    safe_title = paper_title.replace(" ", "_")[:40]
    return StreamResponse(
        content=markdown,
        media_type="text/markdown",
        headers={"Content-Disposition": f'attachment; filename="study_guide_{safe_title}.md"'},
    )


# ---------------------------------------------------------------------------
# Graceful session cleanup
# ---------------------------------------------------------------------------

@app.delete("/api/session/{session_id}")
async def delete_session(session_id: str):
    await cleanup_session(session_id)
    return {"deleted": session_id}
