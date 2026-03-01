import os
from dotenv import load_dotenv

load_dotenv()

ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
NVIDIA_API_KEY = os.getenv("NVIDIA_API_KEY", "")
BACKEND_PORT = int(os.getenv("BACKEND_PORT", "8001"))
UPLOAD_DIR = os.getenv("UPLOAD_DIR", "./uploads")
PARSED_DIR = os.getenv("PARSED_DIR", "./parsed")

# NVIDIA NIM Endpoints
NVIDIA_CHAT_URL = "https://integrate.api.nvidia.com/v1/chat/completions"
NVIDIA_EMBED_URL = "https://integrate.api.nvidia.com/v1/embeddings"
NVIDIA_RERANK_URL = "https://ai.api.nvidia.com/v1/retrieval/nvidia/llama-3.2-nv-rerankqa-1b-v2/reranking"

# NVIDIA Model IDs (from NVIDIA NIM catalog)
NEMOTRON_PARSE_MODEL = "nvidia/nemotron-parse"
NEMOTRON_VL_MODEL = "nvidia/nemotron-nano-12b-v2-vl"
NEMOTRON_REASON_MODEL = "nvidia/nvidia-nemotron-nano-9b-v2"
NEMOTRON_EMBED_MODEL = "nvidia/nv-embedqa-e5-v5"
NEMOTRON_RERANK_MODEL = "nvidia/llama-3.2-nv-rerankqa-1b-v2"


def nvidia_headers() -> dict[str, str]:
    return {
        "Authorization": f"Bearer {NVIDIA_API_KEY}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
