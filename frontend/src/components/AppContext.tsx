'use client'

import React, { createContext, useCallback, useContext, useRef, useState } from 'react'
import { ChatChunk, KnowledgeLevel, PaperMentorWS, UploadResponse, listPageImages } from '@/lib/api'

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

  // Chat
  messages: ChatMessage[]
  currentStreamText: string

  // Paper viewer
  pages: string[]
  currentPage: number

  // Figures
  figures: Figure[]

  // Actions
  setKnowledgeLevel: (level: KnowledgeLevel) => void
  setCurrentPage: (page: number) => void
  sendMessage: (content: string) => void
  initSession: (upload: UploadResponse) => void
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

  const wsRef = useRef<PaperMentorWS | null>(null)
  const streamBufferRef = useRef('')
  const msgIdRef = useRef(0)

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
    const { session_id, filename, num_pages, knowledge_level } = upload
    setSessionId(session_id)
    setPaperTitle(filename.replace(/\.pdf$/i, ''))
    setNumPages(num_pages)
    setKnowledgeLevelState(knowledge_level as KnowledgeLevel)
    setMessages([])
    setFigures([])
    setCurrentPage(0)
    streamBufferRef.current = ''

    wsRef.current?.disconnect()

    const pageList = await listPageImages(session_id)
    setPages(pageList)

    const ws = new PaperMentorWS(session_id)
    wsRef.current = ws

    ws.onConnect = () => {
      setWsConnected(true)
      setIsParsing(true)
      setParseMessage('Extracting text from PDF…')
      ws.triggerParse()
    }

    ws.onDisconnect = () => setWsConnected(false)
    ws.onChunk = handleChunk
    ws.connect()
  }, [handleChunk, pushMessage])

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
      pages, currentPage, figures,
      setKnowledgeLevel, setCurrentPage, sendMessage, initSession,
      addFigure, updateFigureAnalysis,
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
