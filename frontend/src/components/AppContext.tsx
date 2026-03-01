'use client'

import React, { createContext, useCallback, useContext, useRef, useState } from 'react'
import { ChatChunk, GraphData, KnowledgeLevel, PageText, PaperMentorWS, PersonaData, SummaryData, UploadResponse, addPaperToSession, getGraph, getPageTexts, getPersona, getSummary, listPageImages } from '@/lib/api'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  type: 'text' | 'thinking' | 'tool_use' | 'error'
  tool?: string
  timestamp: number
}

export interface Figure {
  id: string
  pageIndex: number
  imageUrl: string
  caption: string
  analysis?: string
}

export interface PaperEntry {
  id: string
  title: string
  numPages: number
  pdfPath?: string
}

interface AppState {
  // Session
  sessionId: string | null
  paperTitle: string
  numPages: number
  knowledgeLevel: KnowledgeLevel
  wsConnected: boolean
  isParsing: boolean
  parseMessage: string   // e.g. "Chunking page 3/16…"
  isThinking: boolean

  // Multi-paper
  papers: PaperEntry[]

  // Chat
  messages: ChatMessage[]
  currentStreamText: string

  // Paper viewer
  pages: string[]
  currentPage: number

  // Figures
  figures: Figure[]

  // Knowledge graph
  graphData: GraphData | null

  // Auto summary
  summaryData: SummaryData | null

  // Page texts for highlight-to-chat
  pageTexts: PageText[]

  // User persona
  persona: PersonaData | null

  // Actions
  setKnowledgeLevel: (level: KnowledgeLevel) => void
  setCurrentPage: (page: number) => void
  sendMessage: (content: string) => void
  cancelMessage: () => void
  initSession: (upload: UploadResponse) => void
  addPaper: (file: File) => Promise<void>
  addFigure: (fig: Figure) => void
  updateFigureAnalysis: (id: string, analysis: string) => void
}

const AppContext = createContext<AppState | null>(null)

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [paperTitle, setPaperTitle] = useState('')
  const [numPages, setNumPages] = useState(0)
  const [knowledgeLevel, setKnowledgeLevelState] = useState<KnowledgeLevel>('intermediate')
  const [wsConnected, setWsConnected] = useState(false)
  const [isParsing, setIsParsing] = useState(false)
  const [parseMessage, setParseMessage] = useState('')
  const [isThinking, setIsThinking] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [currentStreamText, setCurrentStreamText] = useState('')
  const [pages, setPages] = useState<string[]>([])
  const [currentPage, setCurrentPage] = useState(0)
  const [figures, setFigures] = useState<Figure[]>([])
  const [papers, setPapers] = useState<PaperEntry[]>([])
  const [graphData, setGraphData] = useState<GraphData | null>(null)
  const [summaryData, setSummaryData] = useState<SummaryData | null>(null)
  const [pageTexts, setPageTexts] = useState<PageText[]>([])
  const [persona, setPersona] = useState<PersonaData | null>(null)

  const wsRef = useRef<PaperMentorWS | null>(null)
  const streamBufferRef = useRef('')
  const msgIdRef = useRef(0)
  const sessionIdRef = useRef<string | null>(null)

  const nextId = () => `msg-${++msgIdRef.current}`

  const pushMessage = useCallback((msg: ChatMessage) => {
    setMessages(prev => [...prev, msg])
  }, [])

  const handleChunk = useCallback((chunk: ChatChunk) => {
    switch (chunk.type) {
      case 'text':
        streamBufferRef.current += chunk.content ?? ''
        setCurrentStreamText(streamBufferRef.current)
        setIsThinking(false)
        break

      case 'thinking':
        setIsThinking(true)
        break

      case 'tool_use':
        pushMessage({
          id: nextId(),
          role: 'assistant',
          content: chunk.content ?? '',
          type: 'tool_use',
          tool: chunk.tool,
          timestamp: Date.now(),
        })
        break

      case 'parse_progress':
        setIsParsing(true)
        setParseMessage((chunk as any).message ?? 'Parsing…')
        break

      case 'parse_done':
        setIsParsing(false)
        setParseMessage('')
        pushMessage({
          id: nextId(),
          role: 'assistant',
          content: (chunk as any).message ?? 'Paper indexed and ready!',
          type: 'text',
          timestamp: Date.now(),
        })
        // Fetch page texts immediately (available right after parse)
        getPageTexts(sessionIdRef.current!).then(texts => { if (texts.length) setPageTexts(texts) })

        // Poll for graph + summary — retry every 4s up to 5 times (covers 4–20s NVIDIA latency)
        let attempts = 0
        let graphDone = false
        let summaryDone = false
        const poll = setInterval(async () => {
          const sid = sessionIdRef.current
          if (!sid || (graphDone && summaryDone) || ++attempts > 5) {
            clearInterval(poll)
            return
          }
          const [graph, summary] = await Promise.all([
            graphDone ? null : getGraph(sid),
            summaryDone ? null : getSummary(sid),
          ])
          if (graph) { setGraphData(graph); graphDone = true }
          if (summary) { setSummaryData(summary); summaryDone = true }
        }, 4000)
        break

      case 'result':
      case 'done':
        if (streamBufferRef.current.trim()) {
          pushMessage({
            id: nextId(),
            role: 'assistant',
            content: streamBufferRef.current,
            type: 'text',
            timestamp: Date.now(),
          })
          streamBufferRef.current = ''
          setCurrentStreamText('')
        }
        setIsParsing(false)
        setParseMessage('')
        setIsThinking(false)
        // Refresh persona only after actual user interactions (not after parse)
        setTimeout(async () => {
          const sid = sessionIdRef.current
          if (sid) {
            const p = await getPersona(sid)
            if (p && p.interaction_count > 0) setPersona(p)
          }
        }, 500)
        break

      case 'server_restart':
        // Server restarted — in-memory session lost, prompt re-upload
        pushMessage({
          id: nextId(),
          role: 'assistant',
          content: chunk.content ?? 'Server restarted. Please upload your PDF again.',
          type: 'error',
          timestamp: Date.now(),
        })
        setIsParsing(false)
        setIsThinking(false)
        break

      case 'error':
        pushMessage({
          id: nextId(),
          role: 'assistant',
          content: `Error: ${chunk.content}`,
          type: 'error',
          timestamp: Date.now(),
        })
        setIsParsing(false)
        setParseMessage('')
        setIsThinking(false)
        break
    }
  }, [pushMessage])

  const initSession = useCallback(async (upload: UploadResponse) => {
    const { session_id, paper_id, filename, num_pages, knowledge_level } = upload
    const title = filename.replace(/\.pdf$/i, '')
    setSessionId(session_id)
    sessionIdRef.current = session_id
    setPaperTitle(title)
    setNumPages(num_pages)
    setKnowledgeLevelState(knowledge_level as KnowledgeLevel)
    setMessages([])
    setFigures([])
    setCurrentPage(0)
    setGraphData(null)
    setSummaryData(null)
    setPageTexts([])
    setPersona(null)
    setPapers([{ id: paper_id, title, numPages: num_pages }])
    streamBufferRef.current = ''

    wsRef.current?.disconnect()

    // Poll /api/pages until all pages are rendered (background task in server)
    const pollPages = async () => {
      let attempts = 0
      const interval = setInterval(async () => {
        const list = await listPageImages(session_id)
        if (list.length > 0) setPages(list)
        if (list.length >= num_pages || ++attempts > 30) clearInterval(interval)
      }, 500)
    }
    pollPages()

    const ws = new PaperMentorWS(session_id)
    wsRef.current = ws

    ws.onConnect = () => {
      setWsConnected(true)
      setIsParsing(true)
      setParseMessage('Extracting text from PDF…')
      ws.send({ type: 'parse_paper', paper_id, paper_title: title })
    }

    ws.onDisconnect = () => setWsConnected(false)
    ws.onChunk = handleChunk
    ws.connect()
  }, [handleChunk, pushMessage])

  const addPaper = useCallback(async (file: File) => {
    const sid = sessionIdRef.current
    if (!sid) return
    const upload = await addPaperToSession(file, knowledgeLevel, sid)
    const title = upload.filename.replace(/\.pdf$/i, '')
    setPapers(prev => [...prev, { id: upload.paper_id, title, numPages: upload.num_pages }])
    // Trigger parse for the new paper via WebSocket
    setIsParsing(true)
    setParseMessage(`Parsing ${title}…`)
    wsRef.current?.send({
      type: 'parse_paper',
      pdf_path: null,  // backend resolves from paper registry
      paper_id: upload.paper_id,
      paper_title: title,
    })
  }, [knowledgeLevel])

  const setKnowledgeLevel = useCallback((level: KnowledgeLevel) => {
    setKnowledgeLevelState(level)
    wsRef.current?.sendLevel(level)
  }, [])

  const sendMessage = useCallback((content: string) => {
    if (!wsRef.current?.isConnected) return
    pushMessage({
      id: nextId(),
      role: 'user',
      content,
      type: 'text',
      timestamp: Date.now(),
    })
    streamBufferRef.current = ''
    setCurrentStreamText('')
    setIsThinking(true)
    wsRef.current.sendMessage(content)
  }, [pushMessage])

  const cancelMessage = useCallback(() => {
    // Tell backend to stop streaming
    wsRef.current?.send({ type: 'cancel' })
    // Immediately commit any partial stream text and reset UI
    if (streamBufferRef.current.trim()) {
      setMessages(prev => [...prev, {
        id: `msg-${++msgIdRef.current}`,
        role: 'assistant',
        content: streamBufferRef.current,
        type: 'text',
        timestamp: Date.now(),
      }])
      streamBufferRef.current = ''
      setCurrentStreamText('')
    }
    setIsThinking(false)
    setIsParsing(false)
    setParseMessage('')
  }, [])

  const addFigure = useCallback((fig: Figure) => {
    setFigures(prev => [...prev, fig])
  }, [])

  const updateFigureAnalysis = useCallback((id: string, analysis: string) => {
    setFigures(prev => prev.map(f => f.id === id ? { ...f, analysis } : f))
  }, [])

  return (
    <AppContext.Provider value={{
      sessionId, paperTitle, numPages, knowledgeLevel, wsConnected,
      isParsing, parseMessage, isThinking, messages, currentStreamText,
      pages, currentPage, figures, papers, graphData, summaryData, pageTexts, persona,
      setKnowledgeLevel, setCurrentPage, sendMessage, cancelMessage, initSession,
      addPaper, addFigure, updateFigureAnalysis,
    }}>
      {children}
    </AppContext.Provider>
  )
}

export function useApp(): AppState {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used within AppProvider')
  return ctx
}
