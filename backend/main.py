"""FastAPI backend: file upload, WebSocket streaming, session management."""
import logging
import os
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from agent import cleanup_session, get_or_create_session, get_session
from config import PARSED_DIR, UPLOAD_DIR
from tools.paper import image_to_base64, pdf_to_page_images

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
                # Explicit trigger to parse the uploaded PDF
                if not session.pdf_path:
                    await websocket.send_json({"type": "error", "content": "No PDF uploaded yet"})
                    continue

                parse_msg = (
                    f"Please parse the uploaded PDF paper.\n"
                    f"Session: {session_id}\n"
                    f"PDF path: {session.pdf_path}\n"
                    f"Page images directory: {os.path.join(PARSED_DIR, session_id)}\n"
                    "Extract all text, identify figures, chunk the content, embed chunks, and index them. "
                    "Report progress at each step."
                )
                async for chunk in session.send_message(parse_msg):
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
