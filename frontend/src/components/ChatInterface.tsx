'use client'

import React, { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useApp, type ChatMessage } from './AppContext'

/* ── Tool metadata ────────────────────────────────── */
const TOOL_META: Record<string, { label: string; icon: string; agent: string }> = {
  nemotron_parse_page:     { label: 'Parsing page',           icon: '⬡', agent: 'Parser'         },
  nemotron_analyze_figure: { label: 'Analyzing figure',       icon: '◈', agent: 'Figure Analyst'  },
  nemotron_reason:         { label: 'Reasoning',              icon: '◎', agent: 'Nemotron-9B'     },
  nemotron_embed:          { label: 'Embedding text',         icon: '⬡', agent: 'Embedder'        },
  nemotron_rerank:         { label: 'Reranking results',      icon: '≡', agent: 'Reranker'        },
  store_and_search_paper:  { label: 'Knowledge base',         icon: '⊙', agent: 'Vector Store'    },
  search_semantic_scholar: { label: 'Semantic Scholar',       icon: '◻', agent: 'Knowledge Linker'},
  fetch_arxiv_metadata:    { label: 'arXiv lookup',           icon: '◻', agent: 'Knowledge Linker'},
  WebSearch:               { label: 'Web search',             icon: '⊕', agent: 'Web'             },
  WebFetch:                { label: 'Reading URL',            icon: '⊕', agent: 'Web'             },
  Bash:                    { label: 'Running command',        icon: '▶', agent: 'Shell'           },
  Read:                    { label: 'Reading file',           icon: '▷', agent: 'Shell'           },
}

/* ── Group consecutive tool_use messages ─────────── */
type MsgItem = ChatMessage | { kind: 'tool_group'; tools: ChatMessage[]; id: string }

function groupMessages(messages: ChatMessage[]): MsgItem[] {
  const result: MsgItem[] = []
  let i = 0
  while (i < messages.length) {
    if (messages[i].type === 'tool_use') {
      const group: ChatMessage[] = []
      while (i < messages.length && messages[i].type === 'tool_use') {
        group.push(messages[i++])
      }
      result.push({ kind: 'tool_group', tools: group, id: group[0].id })
    } else {
      result.push(messages[i++])
    }
  }
  return result
}

/* ── Tool group (collapsible) ─────────────────────── */
function ToolGroup({ tools }: { tools: ChatMessage[] }) {
  const [open, setOpen] = useState(false)

  // Pick a label for the collapsed header: last tool's friendly name
  const last = tools[tools.length - 1]
  const lastMeta = last.tool ? TOOL_META[last.tool] : null
  const summary = tools.length === 1
    ? (lastMeta?.label ?? last.content)
    : `${tools.length} steps · last: ${lastMeta?.label ?? last.tool ?? 'tool'}`

  // Detect primary agent from tool names
  const agents = [...new Set(tools.map(t => (t.tool ? TOOL_META[t.tool]?.agent : null)).filter(Boolean))]
  const agentLabel = agents.length === 1 ? agents[0] : 'Agent'

  return (
    <div className="animate-fade-up" style={{ margin: '6px 0' }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          display: 'flex', alignItems: 'center', gap: 8,
          padding: '6px 12px 6px 10px',
          background: 'var(--surface-2)',
          border: '1px solid var(--border)',
          borderLeft: `2px solid var(--ai)`,
          borderRadius: open ? '8px 8px 0 0' : 8,
          fontSize: '12px', color: 'var(--text-3)',
          cursor: 'pointer', width: '100%', textAlign: 'left',
          fontFamily: 'inherit', transition: 'background .15s',
        }}
        onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = 'var(--surface-3)'}
        onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'var(--surface-2)'}
      >
        {/* Spinner or done icon */}
        <div style={{
          width: 12, height: 12, flexShrink: 0,
          border: '1.5px solid var(--border-2)',
          borderTopColor: 'var(--ai)',
          borderRadius: '50%',
          animation: 'spin-smooth 1.1s linear infinite',
        }} />

        {/* Agent chip */}
        <span style={{
          padding: '1px 7px', borderRadius: 4,
          background: 'var(--ai-glow)',
          border: '1px solid rgba(139,126,248,.25)',
          color: 'var(--ai)', fontSize: '10px',
          fontFamily: 'JetBrains Mono, monospace',
          flexShrink: 0,
        }}>
          {agentLabel}
        </span>

        {/* Summary */}
        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {summary}
        </span>

        {/* Toggle */}
        <span style={{
          color: 'var(--text-3)', fontSize: '10px',
          transform: open ? 'rotate(180deg)' : 'none',
          transition: 'transform .2s',
          flexShrink: 0,
        }}>▾</span>
      </button>

      {/* Expanded list */}
      {open && (
        <div style={{
          borderLeft: '2px solid var(--ai)',
          borderRight: '1px solid var(--border)',
          borderBottom: '1px solid var(--border)',
          borderRadius: '0 0 8px 8px',
          background: 'var(--surface)',
          overflow: 'hidden',
        }}>
          {tools.map((t, idx) => {
            const meta = t.tool ? TOOL_META[t.tool] : null
            return (
              <div key={t.id} style={{
                display: 'flex', alignItems: 'center', gap: 8,
                padding: '5px 12px',
                borderTop: idx > 0 ? '1px solid var(--border)' : 'none',
                fontSize: '12px',
              }}>
                <span style={{
                  color: 'var(--ai)', fontFamily: 'JetBrains Mono, monospace', fontSize: '11px',
                  width: 16, textAlign: 'center', flexShrink: 0,
                }}>
                  {meta?.icon ?? '◈'}
                </span>
                <span style={{ color: 'var(--text-2)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {t.content}
                </span>
                <span style={{
                  color: 'var(--text-3)', fontSize: '10px', opacity: .5,
                  fontFamily: 'JetBrains Mono, monospace',
                }}>
                  #{idx + 1}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* ── User message ─────────────────────────────────── */
function UserBubble({ content }: { content: string }) {
  return (
    <div className="animate-fade-up" style={{ display: 'flex', justifyContent: 'flex-end', margin: '8px 0' }}>
      <div style={{
        maxWidth: '78%', padding: '10px 15px',
        background: 'var(--surface-3)',
        borderRadius: '14px 14px 3px 14px',
        border: '1px solid var(--border-2)',
        borderRight: '2px solid var(--accent)',
        color: 'var(--text)', fontSize: '14px',
        lineHeight: 1.55, whiteSpace: 'pre-wrap',
      }}>
        {content}
      </div>
    </div>
  )
}

/* ── AI message ───────────────────────────────────── */
const EVAL_PHRASES = ['you got right', 'you missed', 'misconception', 'well done', 'incorrect', 'correct', 'your understanding', 'you explained']

function isEvalResponse(content: string): boolean {
  const lower = content.toLowerCase()
  return EVAL_PHRASES.some(p => lower.includes(p))
}

function AiBubble({ content, streaming }: { content: string; streaming?: boolean }) {
  const evalStyle = !streaming && isEvalResponse(content)
  return (
    <div className="animate-fade-up" style={{
      display: 'flex', gap: 10, margin: '8px 0', alignItems: 'flex-start',
    }}>
      <div style={{
        width: 26, height: 26, borderRadius: 8, flexShrink: 0,
        background: 'linear-gradient(135deg, var(--ai) 0%, var(--ai-2) 100%)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: '11px', color: '#fff', fontWeight: 600,
        boxShadow: '0 2px 8px var(--ai-glow)', marginTop: 2,
      }}>
        PM
      </div>
      <div style={{
        maxWidth: '84%', padding: '11px 15px',
        background: evalStyle ? 'rgba(251,191,36,.04)' : 'var(--surface)',
        borderRadius: '3px 14px 14px 14px',
        border: `1px solid ${evalStyle ? 'rgba(251,191,36,.25)' : 'var(--border)'}`,
        borderLeft: `2px solid ${evalStyle ? 'var(--amber)' : 'var(--ai)'}`,
        color: 'var(--text-2)', fontSize: '14px', lineHeight: 1.6,
      }}>
        {evalStyle && (
          <div style={{ fontSize: '11px', color: 'var(--amber)', marginBottom: 6, fontWeight: 500 }}>
            Feynman Evaluation
          </div>
        )}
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
        cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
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

const FEYNMAN_PROMPT =
  "Use the Feynman technique: Ask me to explain one key concept from this paper in my own words. " +
  "After I respond, evaluate my understanding — identify what I got right, what I missed, and any misconceptions. " +
  "Then ask a follow-up to deepen my understanding."

/* ── Main ─────────────────────────────────────────── */
export function ChatInterface() {
  const { messages, currentStreamText, isThinking, isParsing, parseMessage, sendMessage, cancelMessage, sessionId } = useApp()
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

  const triggerExplainBack = () => {
    if (!sessionId || isBusy) return
    sendMessage(FEYNMAN_PROMPT)
  }

  const adjustHeight = (el: HTMLTextAreaElement) => {
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`
  }

  const grouped = groupMessages(messages)

  const suggestions = [
    'Explain the main contribution',
    'What methods are used?',
    'Find related papers',
    'Quiz me on this paper',
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg)' }}>

      {/* Status bar */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '9px 16px',
        borderBottom: '1px solid var(--border)',
        background: 'var(--surface)', flexShrink: 0,
      }}>
        <div style={{
          width: 6, height: 6, borderRadius: '50%',
          background: isBusy ? 'var(--amber)' : 'var(--green)',
          boxShadow: isBusy ? '0 0 6px var(--amber)' : '0 0 6px rgba(74,222,128,.5)',
        }} />
        <span style={{ color: 'var(--text-3)', fontSize: '12px' }}>
          {isParsing ? (parseMessage || 'Parsing…') : isThinking ? 'Thinking… (■ to stop)' : 'Ready'}
        </span>
      </div>

      {/* Messages */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '16px' }}>
        {grouped.length === 0 && !isParsing && (
          <div style={{
            display: 'flex', flexDirection: 'column',
            alignItems: 'center', justifyContent: 'center',
            height: '100%', gap: 20, textAlign: 'center',
          }}>
            {sessionId ? (
              <>
                <p style={{ color: 'var(--text-3)', fontSize: '13px' }}>Paper is ready — ask me anything</p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, justifyContent: 'center', maxWidth: 360 }}>
                  {suggestions.map(s => <Chip key={s} text={s} onClick={() => sendMessage(s)} />)}
                </div>
              </>
            ) : (
              <p style={{ color: 'var(--text-3)', fontSize: '13px' }}>Upload a PDF to get started</p>
            )}
          </div>
        )}

        {grouped.map(item => {
          if ('kind' in item && item.kind === 'tool_group') {
            return <ToolGroup key={item.id} tools={item.tools} />
          }
          const msg = item as ChatMessage
          if (msg.role === 'user')    return <UserBubble key={msg.id} content={msg.content} />
          if (msg.type === 'error')   return <ErrorBubble key={msg.id} content={msg.content} />
          return <AiBubble key={msg.id} content={msg.content} />
        })}

        {currentStreamText && <AiBubble content={currentStreamText} streaming />}
        {isThinking && !currentStreamText && <ThinkingIndicator />}

        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div style={{
        padding: '12px 16px',
        borderTop: '1px solid var(--border)',
        background: 'var(--surface)', flexShrink: 0,
      }}>
        {/* Test me button row */}
        {sessionId && (
          <div style={{ marginBottom: 8, display: 'flex', gap: 6 }}>
            <button
              onClick={triggerExplainBack}
              disabled={isBusy}
              title="Feynman technique: test your understanding"
              style={{
                padding: '5px 11px', borderRadius: 8,
                border: '1px solid rgba(251,191,36,.3)',
                background: 'rgba(251,191,36,.06)',
                color: isBusy ? 'var(--text-3)' : 'var(--amber)',
                fontSize: '12px', cursor: isBusy ? 'default' : 'pointer',
                fontFamily: 'inherit', transition: 'all .14s',
              }}
              onMouseEnter={e => { if (!isBusy) (e.currentTarget as HTMLElement).style.background = 'rgba(251,191,36,.12)' }}
              onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'rgba(251,191,36,.06)' }}
            >
              🧠 Test me
            </button>
          </div>
        )}
        <div style={{
          display: 'flex', gap: 10, alignItems: 'flex-end',
          background: 'var(--surface-2)',
          border: '1px solid var(--border-2)',
          borderRadius: 14, padding: '10px 14px',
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
              flex: 1, background: 'transparent', border: 'none', outline: 'none',
              resize: 'none', color: 'var(--text)', fontSize: '14px',
              fontFamily: 'inherit', lineHeight: 1.5, maxHeight: 128,
              caretColor: 'var(--accent)',
            }}
          />
          {isBusy ? (
            <button
              onClick={cancelMessage}
              title="Stop generating"
              style={{
                width: 32, height: 32, borderRadius: 9, flexShrink: 0,
                border: 'none', cursor: 'pointer',
                background: 'rgba(248,113,113,.15)',
                color: 'var(--red)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'all .15s', fontSize: '13px', fontFamily: 'inherit',
              }}
              onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = 'rgba(248,113,113,.28)'}
              onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'rgba(248,113,113,.15)'}
            >
              ■
            </button>
          ) : (
            <button
              onClick={submit}
              disabled={!input.trim() || !sessionId}
              style={{
                width: 32, height: 32, borderRadius: 9, flexShrink: 0,
                border: 'none', cursor: 'pointer',
                background: input.trim() && sessionId ? 'var(--accent)' : 'var(--surface-3)',
                color: input.trim() && sessionId ? '#0a0008' : 'var(--text-3)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'all .15s', fontSize: '14px', fontFamily: 'inherit',
              }}
            >
              ↑
            </button>
          )}
        </div>
        <p style={{ color: 'var(--text-3)', fontSize: '11px', marginTop: 6, textAlign: 'center' }}>
          Enter to send · Shift+Enter for new line
        </p>
      </div>
    </div>
  )
}
