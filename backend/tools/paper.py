"""PDF processing utilities: page-to-image conversion and text chunking."""
import base64
import io
import logging
import os

from PIL import Image

logger = logging.getLogger(__name__)

# Nemotron-Parse target image dimensions (must be between 1024x1280 and 1648x2048)
TARGET_WIDTH = 1024
TARGET_HEIGHT = 1280


def pdf_to_page_images(pdf_path: str, output_dir: str, session_id: str) -> list[str]:
    """Convert each page of a PDF to a PNG image using PyMuPDF (no poppler needed).

    Renders at 120 DPI then resizes to TARGET_WIDTH×TARGET_HEIGHT for Nemotron-Parse.
    Returns list of absolute paths to saved PNG files.
    """
    try:
        import fitz  # PyMuPDF — already required for text extraction
    except ImportError as e:
        logger.error(f"PyMuPDF import failed: {e}. Run: pip install pymupdf")
        return []

    session_dir = os.path.join(output_dir, session_id)
    os.makedirs(session_dir, exist_ok=True)

    try:
        doc = fitz.open(pdf_path)
    except Exception as e:
        logger.error(f"Failed to open PDF for rendering: {e}")
        return []

    # Scale factor: render at 120 DPI (72 DPI is PyMuPDF default)
    scale = 120 / 72
    matrix = fitz.Matrix(scale, scale)

    saved_paths: list[str] = []
    for i, page in enumerate(doc):
        try:
            pix = page.get_pixmap(matrix=matrix, colorspace=fitz.csRGB)
            img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
            resized = img.resize((TARGET_WIDTH, TARGET_HEIGHT), Image.LANCZOS)
            out_path = os.path.join(session_dir, f"page_{i+1:03d}.png")
            resized.save(out_path, "PNG", optimize=False)
            saved_paths.append(out_path)
            logger.info(f"Saved page {i+1} → {out_path}")
        except Exception as e:
            logger.warning(f"Failed to render page {i+1}: {e}")

    doc.close()
    return saved_paths


def image_to_base64(image_path: str) -> str:
    """Read a PNG image file and return its base64-encoded string."""
    with open(image_path, "rb") as f:
        return base64.b64encode(f.read()).decode("utf-8")


def crop_figure(image_path: str, bbox: dict, out_path: str) -> str:
    """Crop a figure from a page image using normalised bounding box coords.

    bbox: {"x1": 0..1, "y1": 0..1, "x2": 0..1, "y2": 0..1}
    Returns path to cropped image.
    """
    img = Image.open(image_path)
    w, h = img.size
    left = int(bbox["x1"] * w)
    top = int(bbox["y1"] * h)
    right = int(bbox["x2"] * w)
    bottom = int(bbox["y2"] * h)
    cropped = img.crop((left, top, right, bottom))
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    cropped.save(out_path, "PNG")
    return out_path


def extract_text_direct(pdf_path: str) -> list[dict]:
    """Extract text from each PDF page using PyMuPDF — fast, no API calls needed.

    Returns a list of {page: int, text: str} dicts, one per page.
    Falls back to an empty list if PyMuPDF is not installed.
    """
    try:
        import fitz  # PyMuPDF
    except ImportError:
        logger.error("PyMuPDF not installed. Run: pip install pymupdf")
        return []

    doc = fitz.open(pdf_path)
    pages: list[dict] = []
    for i, page in enumerate(doc):
        text = page.get_text("text").strip()
        pages.append({"page": i + 1, "text": text})
    doc.close()
    logger.info(f"PyMuPDF extracted text from {len(pages)} pages ({pdf_path})")
    return pages


def chunk_text(text: str, chunk_size: int = 512, overlap: int = 64) -> list[str]:
    """Split text into overlapping word-level chunks."""
    words = text.split()
    if not words:
        return []
    chunks: list[str] = []
    start = 0
    while start < len(words):
        end = min(start + chunk_size, len(words))
        chunks.append(" ".join(words[start:end]))
        if end == len(words):
            break
        start += chunk_size - overlap
    return chunks
