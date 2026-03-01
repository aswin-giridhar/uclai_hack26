'use client'

import React, { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useApp, type ChatMessage } from './AppContext'

/* ── Tool name → label + icon ─────────────────────── */
const TOOL_META: Record<string, { label: string; icon: string }> = {
  nemotron_parse_page:       { label: 'Parsing page with Nemotron-Parse',   icon: '⬡' },
  nemotron_analyze_figure:   { label: 'Analyzing figure (Nemotron Vision)',  icon: '◈' },
  nemotron_reason:           { label: 'Chain-of-thought reasoning',          icon: '◎' },
  nemotron_embed:            { label: 'Generating embeddings',               icon: '⬡' },
  nemotron_rerank:           { label: 'Reranking results',                   icon: '≡' },
  store_and_search_paper:    { label: 'Searching knowledge base',            icon: '⊙' },
  search_semantic_scholar:   { label: 'Searching Semantic Scholar',          icon: '◻' },
  fetch_arxiv_metadata:      { label: 'Fetching arXiv metadata',             icon: '◻' },
  WebSearch:                 { label: 'Searching the web',                   icon: '⊕' },
  WebFetch:                  { label: 'Reading web page',                    icon: '⊕' },
  Bash:                      { label: 'Running command',                     icon: '▶' },
  Read:                      { label: 'Reading file',                        icon: '▷' },
}

/* ── Tool badge ───────────────────────────────────── */
function ToolBadge({ tool, content }: { tool?: string; content: string }) {
  const meta = tool ? TOOL_META[tool] : null
  const label = meta?.label ?? content
  const icon  = meta?.icon ?? '◈'

  return (
    <div className="animate-fade-up" style={{
      display: 'inline-flex', alignItems: 'center', gap: 8,
      padding: '5px 12px 5px 10px',
      margin: '3px 0',
      background: 'var(--surface-2)',
      border: '1px solid var(--border)',
      borderLeft: '2px solid var(--ai)',
      borderRadius: 8,
      fontSize: '12px',
      color: 'var(--text-3)',
    }}>
      {/* spinner */}
      <div style={{
        width: 12, height: 12,
        border: '1.5px solid var(--border-2)',
        borderTopColor: 'var(--ai)',
        borderRadius: '50%',
        flexShrink: 0,
        animation: 'spin-smooth 1.1s linear infinite',
      }} />
      <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: '11px', color: 'var(--ai)', marginRight: 2 }}>
        {icon}
      </span>
      <span>{label}</span>
    </div>
  )
}

/* ── User message ─────────────────────────────────── */
function UserBubble({ content }: { content: string }) {
  return (
    <div className="animate-fade-up" style={{ display: 'flex', justifyContent: 'flex-end', margin: '8px 0' }}>
      <div style={{
        maxWidth: '78%',
        padding: '10px 15px',
        background: 'var(--surface-3)',
        borderRadius: '14px 14px 3px 14px',
        border: '1px solid var(--border-2)',
        borderRight: '2px solid var(--accent)',
        color: 'var(--text)',
        fontSize: '14px',
        lineHeight: 1.55,
        whiteSpace: 'pre-wrap',
      }}>
        {content}
      </div>
    </div>
  )
}

/* ── AI message ───────────────────────────────────── */
function AiBubble({ content, streaming }: { content: string; streaming?: boolean }) {
  return (
    <div className="animate-fade-up" style={{ display: 'flex', gap: 10, margin: '8px 0', alignItems: 'flex-start' }}>
      {/* Avatar */}
      <div style={{
        width: 26, height: 26, borderRadius: 8, flexShrink: 0,
        background: 'linear-gradient(135deg, var(--ai) 0%, var(--ai-2) 100%)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: '11px', color: '#fff', fontWeight: 600,
        boxShadow: '0 2px 8px var(--ai-glow)',
        marginTop: 2,
      }}>
        PM
      </div>
      <div style={{
        maxWidth: '84%',
        padding: '11px 15px',
        background: 'var(--surface)',
        borderRadius: '3px 14px 14px 14px',
        border: '1px solid var(--border)',
        borderLeft: '2px solid var(--ai)',
        color: 'var(--text-2)',
        fontSize: '14px',
        lineHeight: 1.6,
      }}>
        <div className="prose prose-sm max-w-none">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
        </div>
        {streaming && <span className="cursor-blink" />}
      </div>
    </div>
  )
}

/* ── Error bubble ─────────────────────────────────── */
function ErrorBubble({ content }: { content: string }) {
  return (
    <div className="animate-fade-up" style={{
      padding: '8px 14px', margin: '4px 0',
      background: 'rgba(248,113,113,.06)',
      border: '1px solid rgba(248,113,113,.2)',
      borderRadius: 8, color: 'var(--red)', fontSize: '13px',
    }}>
      {content}
    </div>
  )
}

/* ── Thinking dots ────────────────────────────────── */
function ThinkingIndicator() {
  return (
    <div style={{ display: 'flex', gap: 10, margin: '8px 0', alignItems: 'flex-start' }}>
      <div style={{
        width: 26, height: 26, borderRadius: 8, flexShrink: 0,
        background: 'linear-gradient(135deg, var(--ai) 0%, var(--ai-2) 100%)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: '11px', color: '#fff', fontWeight: 600, marginTop: 2,
      }}>
        PM
      </div>
      <div style={{
        padding: '12px 15px',
        background: 'var(--surface)',
        borderRadius: '3px 14px 14px 14px',
        border: '1px solid var(--border)',
        borderLeft: '2px solid var(--ai)',
        display: 'flex', gap: 5, alignItems: 'center',
      }}>
        {[0, 1, 2].map(i => (
          <div key={i} style={{
            width: 5, height: 5, borderRadius: '50%',
            background: 'var(--ai)',
            animation: `dot-bounce 1.2s ease-in-out ${i * 0.16}s infinite`,
          }} />
        ))}
      </div>
    </div>
  )
}

/* ── Suggestion chip ──────────────────────────────── */
function Chip({ text, onClick }: { text: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: '7px 13px', borderRadius: 20,
        border: '1px solid var(--border-2)',
        background: 'var(--surface)',
        color: 'var(--text-3)', fontSize: '12px',
        cursor: 'pointer', transition: 'all .15s',
        fontFamily: 'inherit', textAlign: 'left',
        whiteSpace: 'nowrap',
      }}
      onMouseEnter={e => {
        (e.currentTarget as HTMLElement).style.borderColor = 'var(--accent)'
        ;(e.currentTarget as HTMLElement).style.color = 'var(--text-2)'
      }}
      onMouseLeave={e => {
        (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-2)'
        ;(e.currentTarget as HTMLElement).style.color = 'var(--text-3)'
      }}
    >
      {text}
    </button>
  )
}

/* ── Main component ───────────────────────────────── */
export function ChatInterface() {
  const { messages, currentStreamText, isThinking, isParsing, sendMessage, sessionId } = useApp()
  const [input, setInput] = useState('')
  const bottomRef   = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, currentStreamText])

  const isBusy = isThinking || isParsing

  const submit = () => {
    const text = input.trim()
    if (!text || !sessionId || isBusy) return
    sendMessage(text)
    setInput('')
    if (textareaRef.current) textareaRef.current.style.height = 'auto'
  }

  const adjustHeight = (el: HTMLTextAreaElement) => {
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`
  }

  const suggestions = [
    'Explain the main contribution',
    'What methods are used?',
    'Find related papers',
    'Quiz me on this paper',
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg)' }}>

      {/* ── Status bar ─────────────────────────────── */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '9px 16px',
        borderBottom: '1px solid var(--border)',
        background: 'var(--surface)',
        flexShrink: 0,
      }}>
        <div style={{
          width: 6, height: 6, borderRadius: '50%',
          background: isBusy ? 'var(--amber)' : 'var(--green)',
          boxShadow: isBusy ? '0 0 6px var(--amber)' : '0 0 6px rgba(74,222,128,.5)',
          animation: isBusy ? 'pulse-glow 1.5s ease-in-out infinite' : 'none',
        }} />
        <span style={{ color: 'var(--text-3)', fontSize: '12px' }}>
          {isParsing ? 'Parsing paper…' : isThinking ? 'Thinking…' : 'Ready'}
        </span>
      </div>

      {/* ── Messages ───────────────────────────────── */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '16px' }}>

        {messages.length === 0 && !isParsing && (
          <div style={{
            display: 'flex', flexDirection: 'column',
            alignItems: 'center', justifyContent: 'center',
            height: '100%', gap: 20, textAlign: 'center',
          }}>
            {sessionId ? (
              <>
                <p style={{ color: 'var(--text-3)', fontSize: '13px' }}>
                  Paper is ready — ask me anything
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, justifyContent: 'center', maxWidth: 360 }}>
                  {suggestions.map(s => <Chip key={s} text={s} onClick={() => sendMessage(s)} />)}
                </div>
              </>
            ) : (
              <p style={{ color: 'var(--text-3)', fontSize: '13px' }}>
                Upload a PDF to get started
              </p>
            )}
          </div>
        )}

        {messages.map(msg => {
          if (msg.role === 'user')      return <UserBubble key={msg.id} content={msg.content} />
          if (msg.type === 'tool_use')  return <ToolBadge  key={msg.id} tool={msg.tool} content={msg.content} />
          if (msg.type === 'error')     return <ErrorBubble key={msg.id} content={msg.content} />
          return <AiBubble key={msg.id} content={msg.content} />
        })}

        {currentStreamText && <AiBubble content={currentStreamText} streaming />}
        {isThinking && !currentStreamText && <ThinkingIndicator />}

        <div ref={bottomRef} />
      </div>

      {/* ── Input ──────────────────────────────────── */}
      <div style={{
        padding: '12px 16px',
        borderTop: '1px solid var(--border)',
        background: 'var(--surface)',
        flexShrink: 0,
      }}>
        <div style={{
          display: 'flex', gap: 10, alignItems: 'flex-end',
          background: 'var(--surface-2)',
          border: '1px solid var(--border-2)',
          borderRadius: 14,
          padding: '10px 14px',
          transition: 'border-color .15s',
        }}
          onFocusCapture={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--border)'}
          onBlurCapture={e  => (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-2)'}
        >
          <textarea
            ref={textareaRef}
            value={input}
            disabled={!sessionId || isBusy}
            placeholder={sessionId ? 'Ask anything about this paper…' : 'Upload a PDF to begin'}
            rows={1}
            onChange={e => { setInput(e.target.value); adjustHeight(e.target) }}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }}
            style={{
              flex: 1, background: 'transparent',
              border: 'none', outline: 'none', resize: 'none',
              color: 'var(--text)', fontSize: '14px',
              fontFamily: 'inherit', lineHeight: 1.5,
              maxHeight: 128,
              caretColor: 'var(--accent)',
            }}
          />
          <button
            onClick={submit}
            disabled={!input.trim() || !sessionId || isBusy}
            style={{
              width: 32, height: 32, borderRadius: 9, flexShrink: 0,
              border: 'none', cursor: 'pointer',
              background: input.trim() && sessionId && !isBusy ? 'var(--accent)' : 'var(--surface-3)',
              color: input.trim() && sessionId && !isBusy ? '#0a0008' : 'var(--text-3)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              transition: 'all .15s',
              fontSize: '14px', fontFamily: 'inherit',
            }}
          >
            ↑
          </button>
        </div>
        <p style={{ color: 'var(--text-3)', fontSize: '11px', marginTop: 6, textAlign: 'center' }}>
          Enter to send · Shift+Enter for new line
        </p>
      </div>
    </div>
  )
}
