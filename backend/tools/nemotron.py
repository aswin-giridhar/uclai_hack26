"""NVIDIA Nemotron MCP tools: parse, vision, reasoning, embed, rerank, vector store."""
import asyncio
import json
import logging
import math
from typing import Any

import httpx
from claude_agent_sdk import create_sdk_mcp_server, tool

from config import (
    NEMOTRON_EMBED_MODEL,
    NEMOTRON_PARSE_MODEL,
    NEMOTRON_REASON_MODEL,
    NEMOTRON_RERANK_MODEL,
    NEMOTRON_VL_MODEL,
    NVIDIA_CHAT_URL,
    NVIDIA_EMBED_URL,
    NVIDIA_RERANK_URL,
    nvidia_headers,
)

logger = logging.getLogger(__name__)

_http = httpx.AsyncClient(timeout=120.0)


async def _post_with_backoff(url: str, payload: dict, headers: dict, max_retries: int = 3) -> dict:
    """POST with exponential backoff on rate-limit (429) or server errors (5xx)."""
    delay = 2.0
    for attempt in range(max_retries):
        try:
            resp = await _http.post(url, json=payload, headers=headers)
            if resp.status_code == 429 or resp.status_code >= 500:
                logger.warning(
                    f"NVIDIA API {resp.status_code} (attempt {attempt+1}/{max_retries}), "
                    f"retrying in {delay}s — body: {resp.text[:300]}"
                )
                await asyncio.sleep(delay)
                delay *= 2
                continue
            if not resp.is_success:
                # 4xx errors — log body before raising so we can see NVIDIA's actual message
                logger.error(
                    f"NVIDIA API {resp.status_code} {resp.reason_phrase} — "
                    f"url={url} body={resp.text[:500]}"
                )
            resp.raise_for_status()
            return resp.json()
        except httpx.TimeoutException:
            logger.error(f"NVIDIA API timeout (attempt {attempt+1}/{max_retries}) url={url}")
            if attempt == max_retries - 1:
                raise
            await asyncio.sleep(delay)
            delay *= 2
    raise RuntimeError(f"NVIDIA API failed after {max_retries} retries")

# ---------------------------------------------------------------------------
# In-memory vector store  {session_id: [{text, embedding, metadata}]}
# ---------------------------------------------------------------------------

_vector_store: dict[str, list[dict[str, Any]]] = {}

# ---------------------------------------------------------------------------
# In-memory knowledge graph store  {session_id: {nodes, edges}}
# ---------------------------------------------------------------------------

_graph_store: dict[str, dict] = {}


def get_graph(session_id: str) -> dict | None:
    return _graph_store.get(session_id)


def set_graph(session_id: str, data: dict) -> None:
    _graph_store[session_id] = data


# ---------------------------------------------------------------------------
# In-memory page text store  {session_id: [{page, text}]}
# ---------------------------------------------------------------------------

_text_store: dict[str, list[dict]] = {}


def get_page_texts(session_id: str) -> list[dict]:
    return _text_store.get(session_id, [])


def set_page_texts(session_id: str, texts: list[dict]) -> None:
    _text_store[session_id] = texts


# ---------------------------------------------------------------------------
# In-memory summary store  {session_id: {tldr, contributions, methodology, results, limitations}}
# ---------------------------------------------------------------------------

_summary_store: dict[str, dict] = {}


def get_summary(session_id: str) -> dict | None:
    return _summary_store.get(session_id)


def set_summary(session_id: str, data: dict) -> None:
    _summary_store[session_id] = data


def _cosine_sim(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(x * x for x in b))
    if norm_a == 0 or norm_b == 0:
        return 0.0
    return dot / (norm_a * norm_b)


# ---------------------------------------------------------------------------
# 1. Nemotron-Parse
# ---------------------------------------------------------------------------

@tool(
    "nemotron_parse_page",
    "Parse a PDF page image using NVIDIA Nemotron-Parse OCR. Returns structured text with layout information.",
    {"image_base64": str, "page_number": int},
)
async def nemotron_parse_page(args: dict) -> dict:
    image_b64 = args["image_base64"]
    page_num = args.get("page_number", 1)
    payload = {
        "model": NEMOTRON_PARSE_MODEL,
        "messages": [
            {
                "role": "user",
                "content": [
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/png;base64,{image_b64}"},
                    },
                    {
                        "type": "text",
                        "text": "Parse this document page. Extract all text with structure. Identify figures, tables, headings, and body text. Return JSON with: {text: string, figures: [{caption, bbox:{x1,y1,x2,y2}}], tables: [{caption}], sections: [{heading, content}]}",
                    },
                ],
            }
        ],
        "max_tokens": 2048,
        "temperature": 0.1,
    }
    try:
        data = await _post_with_backoff(NVIDIA_CHAT_URL, payload, nvidia_headers())
        content = data["choices"][0]["message"]["content"]
    except Exception as e:
        logger.error(f"nemotron_parse_page error: {e}", exc_info=True)
        content = json.dumps({"error": str(e), "page": page_num})

    return {"content": [{"type": "text", "text": content}]}


# ---------------------------------------------------------------------------
# 2. Nemotron Vision (figure analysis)
# ---------------------------------------------------------------------------

@tool(
    "nemotron_analyze_figure",
    "Analyze a figure, chart, or diagram image using NVIDIA Nemotron Vision model. Returns detailed description and insights.",
    {"image_base64": str, "caption": str, "context": str},
)
async def nemotron_analyze_figure(args: dict) -> dict:
    image_b64 = args["image_base64"]
    caption = args.get("caption", "")
    context = args.get("context", "")
    prompt = (
        f"Analyze this figure from a research paper.\n"
        f"Caption: {caption}\n"
        f"Paper context: {context}\n\n"
        "Provide: (1) What the figure shows, (2) Key trends or findings, "
        "(3) How it supports the paper's claims, (4) Any limitations or notable details."
    )
    payload = {
        "model": NEMOTRON_VL_MODEL,
        "messages": [
            {
                "role": "user",
                "content": [
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/png;base64,{image_b64}"},
                    },
                    {"type": "text", "text": prompt},
                ],
            }
        ],
        "max_tokens": 1024,
        "temperature": 0.3,
    }
    try:
        data = await _post_with_backoff(NVIDIA_CHAT_URL, payload, nvidia_headers())
        content = data["choices"][0]["message"]["content"]
    except Exception as e:
        logger.error(f"nemotron_analyze_figure error: {e}", exc_info=True)
        content = json.dumps({"error": str(e)})

    return {"content": [{"type": "text", "text": content}]}


# ---------------------------------------------------------------------------
# 3. Nemotron Reasoning (chain-of-thought)
# ---------------------------------------------------------------------------

async def run_nemotron_reason(args: dict) -> dict:
    """Plain async function — callable directly without going through the MCP tool wrapper."""
    prompt = args["prompt"]
    enable_thinking = args.get("enable_thinking", True)
    system = args.get("system")
    messages: list[dict] = []
    if system:
        messages.append({"role": "system", "content": system})
    messages.append({"role": "user", "content": prompt})
    payload: dict[str, Any] = {
        "model": NEMOTRON_REASON_MODEL,
        "messages": messages,
        "max_tokens": 2048,
        "temperature": 0.6,
    }
    if enable_thinking:
        payload["nvext"] = {"thinking": {"type": "enabled", "budget_tokens": 1000}}
    try:
        data = await _post_with_backoff(NVIDIA_CHAT_URL, payload, nvidia_headers())
        content = data["choices"][0]["message"]["content"]
    except Exception as e:
        logger.error(f"run_nemotron_reason error: {e}", exc_info=True)
        content = json.dumps({"error": str(e)})
    return {"content": [{"type": "text", "text": content}]}


@tool(
    "nemotron_reason",
    "Use NVIDIA Nemotron reasoning model with chain-of-thought to answer complex questions or synthesize information.",
    {"prompt": str, "enable_thinking": bool},
)
async def nemotron_reason(args: dict) -> dict:
    prompt = args["prompt"]
    enable_thinking = args.get("enable_thinking", True)

    payload: dict[str, Any] = {
        "model": NEMOTRON_REASON_MODEL,
        "messages": [{"role": "user", "content": prompt}],
        "max_tokens": 2048,
        "temperature": 0.6,
    }
    if enable_thinking:
        payload["nvext"] = {
            "thinking": {
                "type": "enabled",
                "budget_tokens": 1000,
            }
        }

    try:
        data = await _post_with_backoff(NVIDIA_CHAT_URL, payload, nvidia_headers())
        content = data["choices"][0]["message"]["content"]
    except Exception as e:
        logger.error(f"nemotron_reason error: {e}", exc_info=True)
        content = json.dumps({"error": str(e)})

    return {"content": [{"type": "text", "text": content}]}


# ---------------------------------------------------------------------------
# 4. Embeddings
# ---------------------------------------------------------------------------

async def run_nemotron_embed(args: dict) -> dict:
    """Plain async function — callable directly without going through the MCP tool wrapper."""
    texts: list[str] = args["texts"]
    raw_type = args.get("input_type", "query")
    # NVIDIA only accepts "query" or "passage" — normalise agent variants
    input_type = "passage" if "passage" in raw_type else "query"
    payload = {
        "input": texts,
        "model": NEMOTRON_EMBED_MODEL,
        "input_type": input_type,
        "encoding_format": "float",
        "truncate": "END",
    }
    try:
        data = await _post_with_backoff(NVIDIA_EMBED_URL, payload, nvidia_headers())
        embeddings = [item["embedding"] for item in data["data"]]
        text = json.dumps({"embeddings": embeddings})
    except Exception as e:
        logger.error(f"nemotron_embed error: {e}", exc_info=True)
        text = json.dumps({"error": str(e)})

    return {"content": [{"type": "text", "text": text}]}


@tool(
    "nemotron_embed",
    "Generate text embeddings using NVIDIA NV-EmbedQA for semantic search and RAG.",
    {"texts": list, "input_type": str},
)
async def nemotron_embed(args: dict) -> dict:
    return await run_nemotron_embed(args)


# ---------------------------------------------------------------------------
# 5. Reranking
# ---------------------------------------------------------------------------

@tool(
    "nemotron_rerank",
    "Rerank passages by relevance to a query using NVIDIA Llama reranker. Returns passages sorted by relevance score.",
    {"query": str, "passages": list},
)
async def nemotron_rerank(args: dict) -> dict:
    query = args["query"]
    passages: list[str] = args["passages"]
    payload = {
        "model": NEMOTRON_RERANK_MODEL,
        "query": {"text": query},
        "passages": [{"text": p} for p in passages],
    }
    try:
        data = await _post_with_backoff(NVIDIA_RERANK_URL, payload, nvidia_headers())
        rankings = data.get("rankings", [])
        ranked = sorted(rankings, key=lambda x: x.get("logit", 0), reverse=True)
        result = [{"text": passages[r["index"]], "score": r.get("logit", 0)} for r in ranked]
        text = json.dumps(result)
    except Exception as e:
        logger.error(f"nemotron_rerank error: {e}", exc_info=True)
        text = json.dumps({"error": str(e)})

    return {"content": [{"type": "text", "text": text}]}


# ---------------------------------------------------------------------------
# 6. In-memory vector store (store + search)
# ---------------------------------------------------------------------------

@tool(
    "store_and_search_paper",
    "Store text chunks with embeddings into the session vector store, or search for semantically similar chunks. action='store' saves chunks, action='search' retrieves top-k relevant chunks.",
    {"action": str, "session_id": str, "texts": list, "embeddings": list, "query_embedding": list, "top_k": int, "metadata": dict},
)
async def store_and_search_paper(args: dict) -> dict:
    action = args.get("action", "search")
    session_id = args.get("session_id", "default")

    if action == "store":
        texts: list[str] = args.get("texts", [])
        embeddings: list[list[float]] = args.get("embeddings", [])
        metadata: dict = args.get("metadata", {})
        if session_id not in _vector_store:
            _vector_store[session_id] = []
        for text, emb in zip(texts, embeddings):
            _vector_store[session_id].append({
                "text": text,
                "embedding": emb,
                "metadata": metadata,
            })
        count = len(_vector_store[session_id])
        text = json.dumps({"stored": len(texts), "total": count})

    elif action == "search":
        query_emb: list[float] = args.get("query_embedding", [])
        top_k = int(args.get("top_k", 5))
        chunks = _vector_store.get(session_id, [])
        if not chunks or not query_emb:
            text = json.dumps({"results": [], "message": "No chunks indexed yet"})
        else:
            scored = [
                (chunk["text"], _cosine_sim(query_emb, chunk["embedding"]), chunk.get("metadata", {}))
                for chunk in chunks
            ]
            scored.sort(key=lambda x: x[1], reverse=True)
            results = [{"text": t, "score": round(s, 4), "metadata": m} for t, s, m in scored[:top_k]]
            text = json.dumps({"results": results})

    elif action == "clear":
        _vector_store.pop(session_id, None)
        text = json.dumps({"cleared": True})

    else:
        text = json.dumps({"error": f"Unknown action: {action}"})

    return {"content": [{"type": "text", "text": text}]}


# ---------------------------------------------------------------------------
# MCP Server
# ---------------------------------------------------------------------------

nemotron_server = create_sdk_mcp_server(
    name="nemotron",
    version="1.0.0",
    tools=[
        nemotron_parse_page,
        nemotron_analyze_figure,
        nemotron_reason,
        nemotron_embed,
        nemotron_rerank,
        store_and_search_paper,
    ],
)
