"""External API MCP tools: Semantic Scholar and arXiv."""
import json
import logging
import xml.etree.ElementTree as ET
from urllib.parse import quote_plus

import httpx
from claude_agent_sdk import create_sdk_mcp_server, tool

logger = logging.getLogger(__name__)

_http = httpx.AsyncClient(timeout=30.0)

# ---------------------------------------------------------------------------
# Semantic Scholar
# ---------------------------------------------------------------------------

@tool(
    "search_semantic_scholar",
    "Search Semantic Scholar for related academic papers by keyword, title, or paper ID. Returns titles, abstracts, citation counts, and URLs.",
    {
        "query": str,
        "limit": int,
    },
)
async def search_semantic_scholar(args: dict) -> dict:
    query = args.get("query", "")
    limit = min(int(args.get("limit", 5)), 10)
    encoded = quote_plus(query)
    fields = "title,abstract,citationCount,url,authors,year,externalIds"
    url = (
        f"https://api.semanticscholar.org/graph/v1/paper/search"
        f"?query={encoded}&limit={limit}&fields={fields}"
    )
    try:
        resp = await _http.get(url)
        resp.raise_for_status()
        data = resp.json()
        papers = data.get("data", [])
        results = []
        for p in papers:
            authors = ", ".join(a.get("name", "") for a in p.get("authors", [])[:3])
            results.append({
                "title": p.get("title", ""),
                "abstract": (p.get("abstract") or "")[:300],
                "citations": p.get("citationCount", 0),
                "year": p.get("year"),
                "authors": authors,
                "url": p.get("url", ""),
            })
        text = json.dumps(results, indent=2)
    except Exception as e:
        text = json.dumps({"error": str(e)})

    return {"content": [{"type": "text", "text": text}]}


# ---------------------------------------------------------------------------
# arXiv
# ---------------------------------------------------------------------------

def _parse_arxiv_xml(xml_text: str) -> list[dict]:
    """Parse arXiv Atom feed into a list of paper dicts."""
    ns = {"atom": "http://www.w3.org/2005/Atom"}
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return []

    papers = []
    for entry in root.findall("atom:entry", ns):
        def txt(tag: str) -> str:
            el = entry.find(f"atom:{tag}", ns)
            return (el.text or "").strip() if el is not None else ""

        arxiv_id = txt("id").split("/abs/")[-1]
        pdf_url = f"https://arxiv.org/pdf/{arxiv_id}"
        papers.append({
            "id": arxiv_id,
            "title": " ".join(txt("title").split()),
            "authors": [
                a.find("atom:name", ns).text.strip()
                for a in entry.findall("atom:author", ns)
                if a.find("atom:name", ns) is not None
            ],
            "abstract": " ".join(txt("summary").split())[:400],
            "published": txt("published")[:10],
            "pdf_url": pdf_url,
        })
    return papers


@tool(
    "fetch_arxiv_metadata",
    "Fetch paper metadata from arXiv by ID (e.g. '2307.09288') or by free-text search query. Returns title, authors, abstract, published date, and PDF URL.",
    {
        "arxiv_id": str,
        "search_query": str,
    },
)
async def fetch_arxiv_metadata(args: dict) -> dict:
    arxiv_id = args.get("arxiv_id", "").strip()
    search_query = args.get("search_query", "").strip()

    if arxiv_id:
        url = f"http://export.arxiv.org/api/query?id_list={arxiv_id}&max_results=1"
    elif search_query:
        encoded = quote_plus(search_query)
        url = f"http://export.arxiv.org/api/query?search_query=all:{encoded}&max_results=5&sortBy=relevance"
    else:
        return {"content": [{"type": "text", "text": json.dumps({"error": "Provide arxiv_id or search_query"})}]}

    try:
        resp = await _http.get(url)
        resp.raise_for_status()
        papers = _parse_arxiv_xml(resp.text)
        text = json.dumps(papers, indent=2)
    except Exception as e:
        text = json.dumps({"error": str(e)})

    return {"content": [{"type": "text", "text": text}]}


# ---------------------------------------------------------------------------
# MCP Server
# ---------------------------------------------------------------------------

external_server = create_sdk_mcp_server(
    name="external",
    version="1.0.0",
    tools=[search_semantic_scholar, fetch_arxiv_metadata],
)
