'use client'

import React, { useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { useApp } from './AppContext'

export function FigurePanel() {
  const { figures, sendMessage, sessionId, isParsing } = useApp()
  const [expanded, setExpanded] = useState<string | null>(null)

  const analyze = (figId: string) => {
    const fig = figures.find(f => f.id === figId)
    if (!fig) return
    sendMessage(
      `Please analyze the figure on page ${fig.pageIndex + 1}` +
      (fig.caption ? `: "${fig.caption}"` : '')
    )
  }

  if (!sessionId) {
    return (
      <Empty icon="🖼️" text="Figures extracted from the paper appear here" />
    )
  }

  if (isParsing && figures.length === 0) {
    return (
      <div style={{
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', height: '100%', gap: 12,
      }}>
        <div style={{
          width: 28, height: 28, borderRadius: '50%',
          border: '2px solid var(--border-2)',
          borderTopColor: 'var(--accent)',
          animation: 'spin-smooth 1.1s linear infinite',
        }} />
        <p style={{ color: 'var(--text-3)', fontSize: '12px' }}>Extracting figures…</p>
      </div>
    )
  }

  if (figures.length === 0) {
    return (
      <div style={{
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        height: '100%', gap: 14, padding: '0 24px', textAlign: 'center',
      }}>
        <div style={{ fontSize: 32, opacity: .4 }}>🖼️</div>
        <p style={{ color: 'var(--text-3)', fontSize: '13px', lineHeight: 1.55 }}>
          No figures detected yet. Ask PaperMentor to find them.
        </p>
        <button
          onClick={() => sendMessage('List and briefly describe all figures in this paper')}
          style={{
            padding: '7px 16px', borderRadius: 9,
            border: '1px solid var(--border-2)',
            background: 'transparent',
            color: 'var(--accent)', fontSize: '12px',
            cursor: 'pointer', fontFamily: 'inherit', transition: 'all .15s',
          }}
          onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = 'var(--accent-glow)'}
          onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
        >
          Find figures
        </button>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Count bar */}
      <div style={{
        padding: '8px 14px', borderBottom: '1px solid var(--border)',
        background: 'var(--surface)', flexShrink: 0,
      }}>
        <span style={{ color: 'var(--text-3)', fontSize: '12px' }}>
          {figures.length} figure{figures.length !== 1 ? 's' : ''} detected
        </span>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {figures.map(fig => (
          <div
            key={fig.id}
            className="animate-card-in"
            style={{
              borderRadius: 12,
              border: '1px solid var(--border)',
              background: 'var(--surface)',
              overflow: 'hidden',
              transition: 'border-color .15s',
            }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-2)'}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--border)'}
          >
            {/* Image */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={fig.imageUrl}
              alt={fig.caption || `Figure page ${fig.pageIndex + 1}`}
              style={{
                width: '100%', maxHeight: 160,
                objectFit: 'contain',
                background: 'var(--surface-2)',
                display: 'block',
              }}
            />

            <div style={{ padding: '10px 12px' }}>
              {/* Caption */}
              {fig.caption && (
                <p style={{
                  color: 'var(--text-3)', fontSize: '11px',
                  marginBottom: 8, lineHeight: 1.5,
                  display: '-webkit-box', WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical', overflow: 'hidden',
                }}>
                  {fig.caption}
                </p>
              )}

              {/* Analysis or button */}
              {fig.analysis ? (
                <div>
                  <button
                    onClick={() => setExpanded(expanded === fig.id ? null : fig.id)}
                    style={{
                      background: 'none', border: 'none',
                      color: 'var(--ai)', fontSize: '11px',
                      cursor: 'pointer', padding: 0, marginBottom: 6,
                      fontFamily: 'inherit',
                    }}
                  >
                    {expanded === fig.id ? '▲ hide' : '▼ analysis'}
                  </button>
                  {expanded === fig.id && (
                    <div className="prose" style={{ fontSize: '12px', color: 'var(--text-3)' }}>
                      <ReactMarkdown>{fig.analysis}</ReactMarkdown>
                    </div>
                  )}
                </div>
              ) : (
                <button
                  onClick={() => analyze(fig.id)}
                  style={{
                    padding: '5px 11px', borderRadius: 7,
                    border: '1px solid rgba(139,126,248,.3)',
                    background: 'var(--ai-glow)',
                    color: 'var(--ai)', fontSize: '11px',
                    cursor: 'pointer', fontFamily: 'inherit', transition: 'all .15s',
                  }}
                  onMouseEnter={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--ai)'}
                  onMouseLeave={e => (e.currentTarget as HTMLElement).style.borderColor = 'rgba(139,126,248,.3)'}
                >
                  Analyze →
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Empty({ icon, text }: { icon: string; text: string }) {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      height: '100%', gap: 10, color: 'var(--text-3)',
    }}>
      <div style={{ fontSize: 30, opacity: .35 }}>{icon}</div>
      <p style={{ fontSize: '13px', textAlign: 'center', maxWidth: 200 }}>{text}</p>
    </div>
  )
}
