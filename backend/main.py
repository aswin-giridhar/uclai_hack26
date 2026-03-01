"""FastAPI backend: file upload, WebSocket streaming, session management."""
import json
import logging
import os
import uuid
from contextlib import asynccontextmanager
from typing import AsyncGenerator, Any

from fastapi import FastAPI, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from agent import cleanup_session, get_or_create_session, get_session
from config import PARSED_DIR, UPLOAD_DIR
from tools.nemotron import _vector_store, nemotron_embed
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
):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are accepted")

    session_id = str(uuid.uuid4())
    session_upload_dir = os.path.join(UPLOAD_DIR, session_id)
    os.makedirs(session_upload_dir, exist_ok=True)

    # Save the PDF
    safe_name = os.path.basename(file.filename)
    pdf_path = os.path.join(session_upload_dir, safe_name)
    content = await file.read()
    with open(pdf_path, "wb") as f:
        f.write(content)

    logger.info(f"Uploaded PDF: {pdf_path} ({len(content):,} bytes)")

    # Convert pages to images immediately so the frontend can show them
    page_paths = pdf_to_page_images(pdf_path, PARSED_DIR, session_id)
    num_pages = len(page_paths)

    # Create agent session
    session = get_or_create_session(session_id, knowledge_level)
    session.pdf_path = pdf_path
    session.paper_title = safe_name.replace(".pdf", "")

    return JSONResponse({
        "session_id": session_id,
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

async def parse_paper_pipeline(pdf_path: str, session_id: str) -> AsyncGenerator[dict[str, Any], None]:
    """Extract text with PyMuPDF, chunk, embed via NVIDIA, store in vector store.

    Yields parse_progress dicts so the frontend can show live progress,
    then a final parse_done when complete.
    """
    EMBED_BATCH = 32  # chunks per NVIDIA embed call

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
            all_meta.append({"page": page_num})

    if not all_chunks:
        yield {"type": "error", "content": "No readable text found — the PDF may be image-only."}
        return

    # Step 3: embed in batches via NVIDIA
    n_batches = (len(all_chunks) + EMBED_BATCH - 1) // EMBED_BATCH
    all_embeddings: list[list[float]] = []
    for i in range(0, len(all_chunks), EMBED_BATCH):
        batch_num = i // EMBED_BATCH + 1
        batch = all_chunks[i:i + EMBED_BATCH]
        yield {"type": "parse_progress", "stage": "embedding",
               "page": batch_num, "total": n_batches,
               "message": f"Embedding batch {batch_num}/{n_batches} ({len(batch)} chunks)…"}
        result = await nemotron_embed({"texts": batch, "input_type": "passage"})
        data = json.loads(result["content"][0]["text"])
        if "error" in data:
            yield {"type": "error", "content": f"Embedding failed: {data['error']}"}
            return
        all_embeddings.extend(data["embeddings"])

    # Step 4: write directly to vector store
    yield {"type": "parse_progress", "stage": "indexing",
           "page": total_pages, "total": total_pages,
           "message": f"Indexing {len(all_chunks)} chunks…"}
    _vector_store[session_id] = [
        {"text": chunk, "embedding": emb, "metadata": meta}
        for chunk, emb, meta in zip(all_chunks, all_embeddings, all_meta)
    ]
    logger.info(f"Session {session_id}: indexed {len(all_chunks)} chunks from {total_pages} pages")

    yield {"type": "parse_done",
           "chunks": len(all_chunks),
           "pages": total_pages,
           "message": f"Ready! {len(all_chunks)} chunks indexed from {total_pages} pages."}


# ---------------------------------------------------------------------------
# WebSocket streaming endpoint
# ---------------------------------------------------------------------------

@app.websocket("/ws/{session_id}")
async def websocket_endpoint(websocket: WebSocket, session_id: str):
    await websocket.accept()
    logger.info(f"WebSocket connected: {session_id}")

    session = get_or_create_session(session_id)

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
                    enriched = (
                        f"[Session: {session_id} | PDF: {session.pdf_path} | "
                        f"Parsed images dir: {os.path.join(PARSED_DIR, session_id)} | "
                        f"Level: {session.knowledge_level}]\n\n{content}"
                    )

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
                if not session.pdf_path:
                    await websocket.send_json({"type": "error", "content": "No PDF uploaded yet"})
                    continue
                async for chunk in parse_paper_pipeline(session.pdf_path, session_id):
                    await websocket.send_json(chunk)
                await websocket.send_json({"type": "done"})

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
# Graceful session cleanup
# ---------------------------------------------------------------------------

@app.delete("/api/session/{session_id}")
async def delete_session(session_id: str):
    await cleanup_session(session_id)
    return {"deleted": session_id}
