const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL ?? 'http://localhost:8001'
const WS_URL = BACKEND_URL.replace(/^http/, 'ws')

/** Returns a stable user ID stored in localStorage — same browser = same user. */
export function getUserId(): string {
  if (typeof window === 'undefined') return ''
  let uid = localStorage.getItem('papermentor_user_id')
  if (!uid) {
    uid = crypto.randomUUID()
    localStorage.setItem('papermentor_user_id', uid)
  }
  return uid
}

export type KnowledgeLevel = 'beginner' | 'intermediate' | 'expert'

export interface UploadResponse {
  session_id: string
  paper_id: string
  filename: string
  num_pages: number
  knowledge_level: KnowledgeLevel
  status: string
}

export interface GraphNode {
  id: string
  label: string
  type: 'concept' | 'method' | 'dataset' | 'result'
}

export interface GraphEdge {
  source: string
  target: string
  label: string
}

export interface GraphData {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

export interface PersonaData {
  interaction_count: number
  papers_read: string[]
  recent_topics: string[]
  knowledge_level: string
}

export interface SummaryData {
  tldr: string
  contributions: string[]
  methodology: string
  results: string
  limitations: string
}

export interface PageText {
  page: number
  text: string
}

export interface ChatChunk {
  type: 'text' | 'thinking' | 'tool_use' | 'result' | 'done' | 'error' | 'level_set' | 'pong' | 'server_restart'
  content?: string
  tool?: string
  session_id?: string
  level?: string
}

// ---------------------------------------------------------------------------
// REST
// ---------------------------------------------------------------------------

export async function uploadPaper(
  file: File,
  knowledgeLevel: KnowledgeLevel = 'intermediate',
): Promise<UploadResponse> {
  const form = new FormData()
  form.append('file', file)
  form.append('knowledge_level', knowledgeLevel)
  form.append('user_id', getUserId())

  const res = await fetch(`${BACKEND_URL}/api/upload`, {
    method: 'POST',
    body: form,
  })

  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Upload failed: ${err}`)
  }
  return res.json()
}

export async function addPaperToSession(
  file: File,
  knowledgeLevel: KnowledgeLevel = 'intermediate',
  existingSessionId: string,
): Promise<UploadResponse> {
  const form = new FormData()
  form.append('file', file)
  form.append('knowledge_level', knowledgeLevel)
  form.append('existing_session_id', existingSessionId)
  form.append('user_id', getUserId())

  const res = await fetch(`${BACKEND_URL}/api/upload`, {
    method: 'POST',
    body: form,
  })

  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Upload failed: ${err}`)
  }
  return res.json()
}

export async function getGraph(sessionId: string): Promise<GraphData | null> {
  const res = await fetch(`${BACKEND_URL}/api/graph/${sessionId}`)
  if (!res.ok) return null
  return res.json()
}

export async function getPersona(sessionId: string): Promise<PersonaData | null> {
  const res = await fetch(`${BACKEND_URL}/api/persona/${sessionId}`)
  if (!res.ok) return null
  return res.json()
}

export async function getSummary(sessionId: string): Promise<SummaryData | null> {
  const res = await fetch(`${BACKEND_URL}/api/summary/${sessionId}`)
  if (!res.ok) return null
  return res.json()
}

export async function getPageTexts(sessionId: string): Promise<PageText[]> {
  const res = await fetch(`${BACKEND_URL}/api/text/${sessionId}`)
  if (!res.ok) return []
  const data = await res.json()
  return data.pages ?? []
}

export async function exportStudyGuide(
  sessionId: string,
  messages: { role: string; content: string }[],
): Promise<void> {
  const res = await fetch(`${BACKEND_URL}/api/export/${sessionId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages }),
  })
  if (!res.ok) throw new Error('Export failed')
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `study_guide.md`
  a.click()
  URL.revokeObjectURL(url)
}

export function getPageImageUrl(sessionId: string, pageFilename: string): string {
  return `${BACKEND_URL}/api/pages/${sessionId}/${pageFilename}`
}

export async function listPageImages(sessionId: string): Promise<string[]> {
  const res = await fetch(`${BACKEND_URL}/api/pages/${sessionId}`)
  if (!res.ok) return []
  const data = await res.json()
  return data.pages ?? []
}

// ---------------------------------------------------------------------------
// WebSocket client
// ---------------------------------------------------------------------------

export class PaperMentorWS {
  private ws: WebSocket | null = null
  private sessionId: string
  private reconnectAttempts = 0
  private maxReconnects = 5
  private reconnectDelay = 1500

  onChunk: ((chunk: ChatChunk) => void) | null = null
  onConnect: (() => void) | null = null
  onDisconnect: (() => void) | null = null

  constructor(sessionId: string) {
    this.sessionId = sessionId
  }

  connect(): void {
    if (this.ws?.readyState === WebSocket.OPEN) return

    const url = `${WS_URL}/ws/${this.sessionId}`
    this.ws = new WebSocket(url)

    this.ws.onopen = () => {
      this.reconnectAttempts = 0
      this.onConnect?.()
    }

    this.ws.onmessage = (event) => {
      try {
        const chunk: ChatChunk = JSON.parse(event.data)
        this.onChunk?.(chunk)
      } catch {
        // ignore malformed messages
      }
    }

    this.ws.onclose = () => {
      this.onDisconnect?.()
      if (this.reconnectAttempts < this.maxReconnects) {
        this.reconnectAttempts++
        setTimeout(() => this.connect(), this.reconnectDelay * this.reconnectAttempts)
      }
    }

    this.ws.onerror = (err) => {
      console.error('WebSocket error', err)
    }
  }

  disconnect(): void {
    this.maxReconnects = 0 // prevent auto-reconnect
    this.ws?.close()
    this.ws = null
  }

  send(data: object): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(data))
    }
  }

  sendMessage(content: string): void {
    this.send({ type: 'message', content })
  }

  sendLevel(level: KnowledgeLevel): void {
    this.send({ type: 'set_level', level })
  }

  triggerParse(): void {
    this.send({ type: 'parse_paper' })
  }

  ping(): void {
    this.send({ type: 'ping' })
  }

  get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN
  }
}
