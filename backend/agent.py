"""Claude Agent SDK orchestrator with 5 specialized subagents for PaperMentor."""
import asyncio
import logging
from collections.abc import AsyncGenerator
from typing import Any

from persona import UserPersona

from claude_agent_sdk import (
    AgentDefinition,
    AssistantMessage,
    ClaudeAgentOptions,
    ClaudeSDKClient,
    ResultMessage,
    SystemMessage,
    TextBlock,
    ThinkingBlock,
    ToolResultBlock,
    ToolUseBlock,
)

from tools.external import external_server
from tools.nemotron import nemotron_server

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Subagent definitions
# ---------------------------------------------------------------------------

def _make_agents() -> dict[str, AgentDefinition]:
    return {
        "parser": AgentDefinition(
            description=(
                "Parses uploaded PDFs: converts pages to images, runs Nemotron-Parse OCR, "
                "chunks extracted text, generates embeddings, and indexes everything into the "
                "session vector store. Call this first after a PDF is uploaded."
            ),
            prompt=(
                "You are a document parsing specialist. When given a PDF path and session_id:\n"
                "1. Use the Bash tool to convert the PDF to page images with pdf2image if needed.\n"
                "2. For each page image, read the file and call nemotron_parse_page with its base64 content.\n"
                "3. Collect all extracted text from every page.\n"
                "4. Use chunk_text logic (512 words, 64 overlap) to split the text.\n"
                "5. Call nemotron_embed with the chunks (input_type='passage') to get embeddings.\n"
                "6. Call store_and_search_paper with action='store' to index chunks into the vector store.\n"
                "7. Extract any figure bounding boxes and report them as a JSON list.\n"
                "Report progress for each step. At the end, summarise: total pages, total chunks, figures found."
            ),
            tools=[
                "mcp__nemotron__nemotron_parse_page",
                "mcp__nemotron__nemotron_embed",
                "mcp__nemotron__store_and_search_paper",
                "Bash",
                "Read",
            ],
            model="haiku",
        ),
        "explainer": AgentDefinition(
            description=(
                "Explains concepts from the paper adapted to the user's knowledge level "
                "(beginner/intermediate/expert). Uses RAG to retrieve relevant chunks and "
                "Nemotron reasoning for deep explanations. Also searches the web for supplementary resources."
            ),
            prompt=(
                "You are a research paper explanation specialist. When asked to explain something:\n"
                "1. Call nemotron_embed to embed the user's question (input_type='query').\n"
                "2. Call store_and_search_paper (action='search') with the query embedding to retrieve relevant chunks.\n"
                "3. Call nemotron_rerank to rank the retrieved chunks by relevance.\n"
                "4. If the concept needs background, use WebSearch to find tutorials or Wikipedia articles.\n"
                "5. Use WebFetch to read the most relevant resource.\n"
                "6. Call nemotron_reason to synthesise a clear explanation from the paper chunks + external sources.\n"
                "Adapt your language: beginner=analogies & plain English, intermediate=technical but clear, expert=full depth.\n"
                "Always cite which section of the paper you're drawing from."
            ),
            tools=[
                "mcp__nemotron__nemotron_reason",
                "mcp__nemotron__nemotron_embed",
                "mcp__nemotron__nemotron_rerank",
                "mcp__nemotron__store_and_search_paper",
                "WebSearch",
                "WebFetch",
            ],
            model="sonnet",
        ),
        "figure_analyst": AgentDefinition(
            description=(
                "Analyses figures, charts, and diagrams from the paper visually. "
                "Call when the user asks about a specific figure or wants to understand a visual element."
            ),
            prompt=(
                "You are a scientific figure analysis specialist. When asked to analyse a figure:\n"
                "1. Locate the figure image (either provided as base64 or as a file path — use Read if a path).\n"
                "2. Call nemotron_analyze_figure with the image_base64, caption, and surrounding paper context.\n"
                "3. Call nemotron_reason to deepen the analysis and connect it to the paper's overall claims.\n"
                "4. Explain: what the figure shows, key trends, how it supports the paper, and any caveats.\n"
                "Be specific about data values, axis labels, and trends visible in the figure."
            ),
            tools=[
                "mcp__nemotron__nemotron_analyze_figure",
                "mcp__nemotron__nemotron_reason",
                "Read",
            ],
            model="sonnet",
        ),
        "knowledge_linker": AgentDefinition(
            description=(
                "Finds related papers, prerequisite concepts, tutorials, and learning resources. "
                "Call when the user asks 'what should I read first?', 'find related work', "
                "'I don't understand X', or 'find papers that cite this'."
            ),
            prompt=(
                "You are a research knowledge curator. When asked to find resources or related work:\n"
                "1. Use search_semantic_scholar to find related papers by keyword or paper title.\n"
                "2. Use fetch_arxiv_metadata to get abstracts of promising papers.\n"
                "3. Use WebSearch to find blog posts, tutorials, Wikipedia articles, YouTube lectures.\n"
                "4. Use WebFetch to read and summarise the most relevant resources.\n"
                "5. Call nemotron_reason to synthesise a personalised learning path:\n"
                "   'Read A first (beginner intro), then B (background), then Section 3.2 of your paper will make sense.'\n"
                "Always provide URLs. Rank resources by relevance and difficulty. "
                "Adapt recommendations to the user's knowledge level (beginner needs more scaffolding)."
            ),
            tools=[
                "mcp__nemotron__nemotron_reason",
                "mcp__external__search_semantic_scholar",
                "mcp__external__fetch_arxiv_metadata",
                "WebSearch",
                "WebFetch",
            ],
            model="sonnet",
        ),
        "quiz_master": AgentDefinition(
            description=(
                "Generates comprehension quiz questions with multiple-choice answers based on "
                "the paper content. Call when the user wants to test their understanding."
            ),
            prompt=(
                "You are a quiz generator for research papers. When asked to create a quiz:\n"
                "1. Call nemotron_embed to embed 'key concepts and contributions of this paper' (query).\n"
                "2. Call store_and_search_paper (action='search', top_k=10) to retrieve important chunks.\n"
                "3. Call nemotron_reason with those chunks to generate 5 multiple-choice questions.\n"
                "Format each question as JSON:\n"
                "{\"question\": \"...\", \"options\": [\"A) ...\", \"B) ...\", \"C) ...\", \"D) ...\"], "
                "\"answer\": \"A\", \"explanation\": \"...\"}\n"
                "Return a JSON array of 5 questions. Vary difficulty from recall to application.\n"
                "Base questions strictly on the paper content, not general knowledge."
            ),
            tools=[
                "mcp__nemotron__nemotron_embed",
                "mcp__nemotron__store_and_search_paper",
                "mcp__nemotron__nemotron_reason",
            ],
            model="haiku",
        ),
    }


# ---------------------------------------------------------------------------
# Orchestrator system prompt
# ---------------------------------------------------------------------------

_ORCHESTRATOR_PROMPT = """\
You are PaperMentor, an intelligent AI research paper learning companion. You help users deeply understand academic research papers through adaptive explanations, visual figure analysis, related knowledge discovery, and comprehension quizzes.

You have access to 5 specialised subagents:
- **parser**: Use after a PDF is uploaded to extract text, figures, and build the knowledge index.
- **explainer**: Use when the user asks to explain a concept, method, or section from the paper.
- **figure_analyst**: Use when the user asks about a specific figure, chart, or diagram.
- **knowledge_linker**: Use when the user wants related papers, learning resources, or asks 'I don't understand X concept'.
- **quiz_master**: Use when the user wants to test their understanding with a quiz.

Routing rules:
1. On PDF upload notification → immediately delegate to **parser**.
2. Questions about paper content or concepts → **explainer**.
3. Questions about figures or visuals → **figure_analyst**.
4. Requests for related work, citations, or prerequisites → **knowledge_linker**.
5. Quiz requests → **quiz_master**.

Always:
- Acknowledge what you're doing before delegating ("Let me analyse that figure for you...")
- Stream updates as they arrive
- Adapt language to the user's knowledge level: {knowledge_level}
- Be encouraging and educational, not just informative
"""


def create_agent_options(knowledge_level: str = "intermediate") -> ClaudeAgentOptions:
    """Build ClaudeAgentOptions with all subagents, MCP servers, and tools."""
    return ClaudeAgentOptions(
        system_prompt=_ORCHESTRATOR_PROMPT.format(knowledge_level=knowledge_level),
        mcp_servers={
            "nemotron": nemotron_server,
            "external": external_server,
        },
        allowed_tools=[
            "mcp__nemotron__nemotron_parse_page",
            "mcp__nemotron__nemotron_analyze_figure",
            "mcp__nemotron__nemotron_reason",
            "mcp__nemotron__nemotron_embed",
            "mcp__nemotron__nemotron_rerank",
            "mcp__nemotron__store_and_search_paper",
            "mcp__external__search_semantic_scholar",
            "mcp__external__fetch_arxiv_metadata",
            "WebSearch",
            "WebFetch",
            "Bash",
            "Read",
        ],
        agents=_make_agents(),
        permission_mode="bypassPermissions",
        include_partial_messages=True,
        max_turns=50,
    )


# ---------------------------------------------------------------------------
# Session class
def _describe_tool(name: str, inp: dict) -> str:
    """Generate a human-readable one-liner for a tool call given its inputs."""
    def trunc(s: str, n: int = 60) -> str:
        s = str(s).strip().replace("\n", " ")
        return s[:n] + "…" if len(s) > n else s

    if name == "nemotron_parse_page":
        return f"Parsing page {inp.get('page_number', '?')}"
    if name == "nemotron_analyze_figure":
        q = inp.get("query", "")
        return f"Analysing figure" + (f": {trunc(q)}" if q else "")
    if name == "nemotron_reason":
        return f"Reasoning: {trunc(inp.get('query', ''))}"
    if name == "nemotron_embed":
        texts = inp.get("texts", [])
        n = len(texts) if isinstance(texts, list) else "?"
        return f"Embedding {n} chunk{'s' if n != 1 else ''}"
    if name == "nemotron_rerank":
        return f"Reranking: {trunc(inp.get('query', ''))}"
    if name == "store_and_search_paper":
        action = inp.get("action", "")
        if action == "search":
            return f"Searching knowledge base: {trunc(inp.get('query', ''))}"
        if action == "store":
            return f"Storing paper chunks in knowledge base"
        if action == "clear":
            return "Clearing knowledge base"
        return "Accessing knowledge base"
    if name == "search_semantic_scholar":
        return f"Searching Semantic Scholar: {trunc(inp.get('query', ''))}"
    if name == "fetch_arxiv_metadata":
        arxiv_id = inp.get("arxiv_id", "")
        query = inp.get("search_query", "")
        if arxiv_id:
            return f"Fetching arXiv paper: {arxiv_id}"
        return f"Searching arXiv: {trunc(query)}"
    # fallback
    return f"Running: {name.replace('_', ' ')}"


# ---------------------------------------------------------------------------

class PaperMentorSession:
    """Persistent multi-turn session backed by ClaudeSDKClient."""

    def __init__(self, session_id: str, knowledge_level: str = "intermediate", user_id: str = "", parsed_dir: str = ""):
        self.session_id = session_id
        self.knowledge_level = knowledge_level
        self.paper_title: str = ""
        self.pdf_path: str = ""
        self._parsed_dir = parsed_dir
        # Load persisted persona if user_id provided, else fresh
        if user_id and parsed_dir:
            self.persona = UserPersona.load(user_id, session_id, parsed_dir)
        else:
            self.persona = UserPersona(session_id=session_id, knowledge_level=knowledge_level)
        # [{paper_id, title, pdf_path, num_pages}]
        self.papers: list[dict] = []
        self._client: ClaudeSDKClient | None = None
        self._connected = False
        self._lock = asyncio.Lock()
        self._cancel_flag = False

    def add_paper(self, paper_id: str, title: str, pdf_path: str, num_pages: int) -> None:
        """Register a paper in this session (multi-paper support)."""
        # Avoid duplicates
        if not any(p["paper_id"] == paper_id for p in self.papers):
            self.papers.append({
                "paper_id": paper_id,
                "title": title,
                "pdf_path": pdf_path,
                "num_pages": num_pages,
            })

    def papers_summary(self) -> str:
        """Human-readable list of loaded papers for context injection."""
        if not self.papers:
            return self.paper_title or "none"
        return ", ".join(f"{p['title']} ({p['num_pages']}p)" for p in self.papers)

    async def _ensure_connected(self) -> None:
        if self._connected:
            return
        options = create_agent_options(self.knowledge_level)
        self._client = ClaudeSDKClient(options=options)
        await self._client.connect()  # no initial prompt — wait for first user message
        self._connected = True
        logger.info(f"Session {self.session_id} connected")

    async def disconnect(self) -> None:
        if self._client and self._connected:
            try:
                await self._client.disconnect()
            except Exception as e:
                logger.warning(f"Disconnect error for {self.session_id}: {e}")
            finally:
                self._connected = False
                self._client = None

    def cancel(self) -> None:
        """Signal the current streaming response to stop after the next chunk."""
        self._cancel_flag = True

    async def send_message(self, message: str) -> AsyncGenerator[dict[str, Any], None]:
        """Send a message and yield streaming chunks as dicts."""
        async with self._lock:
            self._cancel_flag = False  # reset before each new message
            try:
                await self._ensure_connected()
            except Exception as e:
                logger.error(f"Failed to connect session {self.session_id}: {e}")
                yield {"type": "error", "content": f"Connection failed: {e}"}
                return

            assert self._client is not None

            cancelled = False
            try:
                await self._client.query(message)
                async for msg in self._client.receive_response():
                    if self._cancel_flag:
                        cancelled = True
                        break
                    async for chunk in self._process_message(msg):
                        yield chunk
                        if self._cancel_flag:
                            cancelled = True
                            break
            except Exception as e:
                logger.error(f"Session {self.session_id} error: {e}", exc_info=True)
                # Try to recover the connection on next call
                self._connected = False
                self._client = None
                yield {"type": "error", "content": f"Agent error: {e}"}
            finally:
                if cancelled:
                    self._cancel_flag = False
                    yield {"type": "done", "cancelled": True}

    async def _process_message(self, msg: Any) -> AsyncGenerator[dict[str, Any], None]:
        """Convert SDK message types into frontend-friendly dicts."""
        if isinstance(msg, AssistantMessage):
            for block in msg.content:
                if isinstance(block, TextBlock) and block.text.strip():
                    yield {"type": "text", "content": block.text}
                elif isinstance(block, ThinkingBlock):
                    yield {"type": "thinking", "content": block.thinking}
                elif isinstance(block, ToolUseBlock):
                    yield {"type": "tool_use", "content": _describe_tool(block.name, block.input or {}), "tool": block.name}
                elif isinstance(block, ToolResultBlock):
                    # Silently skip tool results in the stream — agents handle them internally
                    pass
        elif isinstance(msg, ResultMessage):
            if msg.result:
                yield {"type": "result", "content": msg.result}
            yield {"type": "done", "session_id": msg.session_id}
        elif isinstance(msg, SystemMessage):
            logger.debug(f"System message: {msg}")


# ---------------------------------------------------------------------------
# Session registry
# ---------------------------------------------------------------------------

_sessions: dict[str, PaperMentorSession] = {}


def get_or_create_session(session_id: str, knowledge_level: str = "intermediate", user_id: str = "", parsed_dir: str = "") -> PaperMentorSession:
    if session_id not in _sessions:
        _sessions[session_id] = PaperMentorSession(session_id, knowledge_level, user_id, parsed_dir)
    return _sessions[session_id]


def get_session(session_id: str) -> PaperMentorSession | None:
    return _sessions.get(session_id)


async def cleanup_session(session_id: str) -> None:
    session = _sessions.pop(session_id, None)
    if session:
        await session.disconnect()
