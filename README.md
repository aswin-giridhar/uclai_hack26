# PaperMentor

**AI-powered research paper learning companion — UCL AI Hack 2026**

> Turn any research paper into an interactive study session in seconds.

---

## Problem Statement

Research papers are dense and inaccessible — no adaptive guidance, no way to test understanding, no connection to broader literature. Most papers go unread or poorly understood.

Students and practitioners spend hours wrestling with jargon-heavy text, with no support for checking their comprehension, no visual summary of key ideas, and no easy path to related work. PaperMentor solves all of this in one interface.

---

## What It Does

Upload a PDF and PaperMentor immediately gives you:

| Feature | Description |
|---------|-------------|
| **Adaptive Explanations** | Chat with an AI tuned to your level — beginner, intermediate, or expert |
| **Learner Persona** | Builds a persistent profile of you across sessions — tracks concepts explored, papers read, and interaction history to progressively personalise every explanation |
| **Auto Summary** | TL;DR, key contributions, methodology, results, and limitations extracted automatically |
| **Knowledge Graph** | Interactive concept map — click any node to dive deeper |
| **Figure Analysis** | Vision model describes what each figure shows and how it supports the paper's claims |
| **Quiz Mode** | 5-question multiple-choice quiz with explanations to test retention |
| **Feynman Technique** | "Test me" button asks you to explain a concept back — AI evaluates and corrects misconceptions |
| **Highlight-to-Chat** | Select any passage in the paper to instantly ask about it |
| **Knowledge Linker** | Finds related papers, prerequisites, and tutorials via Semantic Scholar and arXiv |
| **Study Guide Export** | Generates a personalised Markdown summary of your session |
| **Multi-Paper Sessions** | Load multiple papers into one session and ask questions across all of them |

---

## Learner Persona — Adaptive by Design

PaperMentor doesn't just answer questions — it learns who you are as a reader.

Every interaction updates a **persistent learner profile** stored per browser user:

- **Interaction count** — how many questions you've asked across all sessions
- **Concepts explored** — a rolling window of topics extracted from your messages
- **Papers read** — titles of all papers you've studied
- **Knowledge level** — your current setting (beginner / intermediate / expert)

This profile is injected into every agent message as context:

```
[Learner profile: 12 interactions, papers: Attention Is All You Need,
 recent topics: attention, transformer, self-attention, softmax, positional encoding]
```

The agent uses this to calibrate depth, skip re-explaining concepts you've already seen, and proactively connect new ideas to your prior reading — across sessions, not just within one.

The profile is saved to disk per `user_id` (a stable UUID stored in the browser's localStorage), so it persists across page reloads and server restarts.

---

## Architecture

```
Frontend (Next.js 14)
    │  REST + WebSocket
    ▼
Backend (FastAPI + Python)
    │  Claude Agent SDK orchestrator
    ▼
5 Specialised Subagents
    ├── Parser        (Claude Haiku)  → Nemotron-Parse OCR, embed, index
    ├── Explainer     (Claude Sonnet) → Nemotron-9B reasoning + RAG
    ├── Figure Analyst(Claude Sonnet) → Nemotron-12B-VL vision
    ├── Knowledge Linker (Claude Sonnet) → Semantic Scholar, arXiv, web
    └── Quiz Master   (Claude Haiku)  → RAG + Nemotron reasoning
```

The fast parse pipeline runs outside the agent for speed:
1. Extract text with PyMuPDF (local, instant)
2. Chunk into overlapping 400-word segments
3. Embed in parallel batches via NVIDIA NV-EmbedQA
4. Store in an in-memory cosine-similarity vector store
5. Background tasks extract the knowledge graph and summary via Nemotron reasoning

---

## Tech Stack

**Frontend**
- Next.js 14, React 18, TypeScript, Tailwind CSS
- `react-markdown`, `remark-gfm` for rendered AI responses

**Backend**
- Python 3.13, FastAPI, WebSockets
- PyMuPDF — PDF-to-image rendering and text extraction (no system deps needed)

**Agent Orchestration**
- Anthropic Claude Agent SDK — 5 subagents, custom MCP tools, multi-turn sessions, streaming

**NVIDIA NIM**
- `nvidia/nemotron-parse` — PDF page OCR and structure extraction
- `nvidia/nemotron-nano-12b-v2-vl` — Figure and diagram visual analysis
- `nvidia/nvidia-nemotron-nano-9b-v2` — Chain-of-thought reasoning
- `nvidia/nv-embedqa-e5-v5` — RAG text embeddings
- `nvidia/llama-3.2-nv-rerankqa-1b-v2` — Passage reranking

**External APIs**
- Semantic Scholar (related papers)
- arXiv (paper metadata and search)

---

## Sponsor Technologies

### NVIDIA (Primary)
| Model | Usage |
|-------|-------|
| `nvidia/nemotron-parse` | OCR and structured extraction from PDF page images |
| `nvidia/nemotron-nano-12b-v2-vl` | Visual analysis of figures, charts, and diagrams |
| `nvidia/nvidia-nemotron-nano-9b-v2` | Chain-of-thought reasoning: summaries, knowledge graphs, quiz generation, explanations |
| `nvidia/nv-embedqa-e5-v5` | Text embeddings for RAG indexing and semantic search |
| `nvidia/llama-3.2-nv-rerankqa-1b-v2` | Reranking retrieved passages by relevance |

### Anthropic (Primary)
| Feature | Usage |
|---------|-------|
| `AgentDefinition` | 5 specialised subagents with distinct prompts and tool sets |
| `@tool` (MCP) | 8 custom MCP tools: parse, embed, rerank, vision, reason, vector store, Semantic Scholar, arXiv |
| `ClaudeSDKClient` | Multi-turn session management with persistent conversation history |
| `ClaudeAgentOptions` | Orchestrator routing user intent to the right subagent |
| `receive_response` | Streaming chunks over WebSocket to the frontend in real time |

---

## Project Structure

```
├── backend/
│   ├── main.py          # FastAPI app, WebSocket, parse pipeline, REST endpoints
│   ├── agent.py         # Claude Agent SDK orchestrator + 5 subagents
│   ├── persona.py       # Learner profile — tracks interactions, persists per user
│   ├── config.py        # API keys, NVIDIA endpoints, model IDs
│   └── tools/
│       ├── nemotron.py  # 6 NVIDIA MCP tools + in-memory vector/graph/summary stores
│       ├── external.py  # Semantic Scholar + arXiv MCP tools
│       └── paper.py     # PDF → images, text extraction, chunking
└── frontend/
    └── src/
        ├── app/
        │   ├── page.tsx         # Main layout: header + chat + 5-tab right panel
        │   └── globals.css      # "Midnight Scholar" design system
        ├── components/
        │   ├── AppContext.tsx    # Global state + WebSocket management
        │   ├── ChatInterface.tsx # Streaming chat, Feynman button, tool groups
        │   ├── PaperViewer.tsx  # Page viewer + highlight-to-chat
        │   ├── KnowledgeGraph.tsx # SVG concept graph with clickable nodes
        │   ├── SummaryPanel.tsx # Auto-generated 5-section summary
        │   ├── FigurePanel.tsx  # Figure cards + Nemotron vision analysis
        │   ├── QuizMode.tsx     # Quiz generation and scoring
        │   └── FileUpload.tsx   # Landing page with drag-and-drop upload
        └── lib/
            └── api.ts           # REST helpers + PaperMentorWS WebSocket client
```

---

## REST API

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/upload` | Upload PDF, returns `session_id`, `paper_id`, `num_pages` |
| WS | `/ws/{session_id}` | Streaming chat + parse pipeline |
| GET | `/api/pages/{session_id}` | List rendered page images |
| GET | `/api/graph/{session_id}` | Knowledge graph (nodes + edges) |
| GET | `/api/summary/{session_id}` | Structured paper summary |
| GET | `/api/text/{session_id}` | Per-page extracted text |
| GET | `/api/persona/{session_id}` | Learner profile |
| POST | `/api/export/{session_id}` | Download Markdown study guide |

---

## Running Locally

### Prerequisites
- Python 3.13+
- Node.js 18+
- An `ANTHROPIC_API_KEY` and `NVIDIA_API_KEY`

### Backend

```bash
cd backend
pip install -r requirements.txt
```

Create a `.env` file in the project root:

```
ANTHROPIC_API_KEY=sk-ant-...
NVIDIA_API_KEY=nvapi-...
BACKEND_PORT=8001
UPLOAD_DIR=./uploads
PARSED_DIR=./parsed
```

```bash
uvicorn main:app --reload --port 8001
```

### Frontend

```bash
cd frontend
npm install
NEXT_PUBLIC_BACKEND_URL=http://localhost:8001 npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

> No system-level dependencies required — PyMuPDF is pure Python, no Poppler/ImageMagick needed.

---

## Environment Variables

| Variable | Where | Description |
|----------|-------|-------------|
| `ANTHROPIC_API_KEY` | backend `.env` | Claude API key |
| `NVIDIA_API_KEY` | backend `.env` | NVIDIA NIM API key |
| `BACKEND_PORT` | backend `.env` | Port for FastAPI (default: 8001) |
| `UPLOAD_DIR` | backend `.env` | PDF storage directory |
| `PARSED_DIR` | backend `.env` | Page images + persona storage |
| `NEXT_PUBLIC_BACKEND_URL` | frontend env | Backend URL (default: `http://localhost:8001`) |

---

## Built at UCL AI Hack 2026

Targeting: **NVIDIA Nemotron** bounty + **Anthropic Agentic SDK** bounty
