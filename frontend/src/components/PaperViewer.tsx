'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { getPageImageUrl } from '@/lib/api'
import { useApp } from './AppContext'

export function PaperViewer() {
  const { sessionId, pages, currentPage, setCurrentPage, paperTitle, pageTexts, sendMessage } = useApp()
  const [viewMode, setViewMode] = useState<'image' | 'text'>('image')
  const [floatPos, setFloatPos] = useState<{ x: number; y: number } | null>(null)
  const [selection, setSelection] = useState('')
  const textDivRef = useRef<HTMLDivElement>(null)

  // Current page text (1-indexed on backend)
  const currentPageText = pageTexts.find(p => p.page === currentPage + 1)?.text ?? ''

  const handleMouseUp = useCallback(() => {
    const sel = window.getSelection()
    const text = sel?.toString().trim() ?? ''
    if (text.length > 10 && sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0)
      const rect = range.getBoundingClientRect()
      const containerRect = textDivRef.current?.getBoundingClientRect()
      if (containerRect) {
        setFloatPos({
          x: rect.left - containerRect.left + rect.width / 2,
          y: rect.top - containerRect.top - 8,
        })
        setSelection(text)
      }
    } else {
      setFloatPos(null)
      setSelection('')
    }
  }, [])

  const handleAskSelection = useCallback(() => {
    if (!selection) return
    const trimmed = selection.length > 300 ? selection.slice(0, 300) + '…' : selection
    sendMessage(`Explain this passage from the paper:\n\n"${trimmed}"`)
    setFloatPos(null)
    setSelection('')
    window.getSelection()?.removeAllRanges()
  }, [selection, sendMessage])

  // Hide float button when clicking away
  useEffect(() => {
    const hide = (e: MouseEvent) => {
      if (floatPos && !(e.target as Element)?.closest?.('[data-ask-btn]')) {
        setFloatPos(null)
        setSelection('')
      }
    }
    document.addEventListener('mousedown', hide)
    return () => document.removeEventListener('mousedown', hide)
  }, [floatPos])

  if (!sessionId || pages.length === 0) {
    return (
      <div style={{
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        height: '100%', gap: 12, color: 'var(--text-3)',
      }}>
        <div style={{ fontSize: 36, opacity: .4 }}>📑</div>
        <p style={{ fontSize: '13px' }}>Page images appear after upload</p>
      </div>
    )
  }

  const file = pages[currentPage]
  const total = pages.length

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg)' }}>

      {/* ── Header ─────────────────────────────────── */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '8px 14px',
        borderBottom: '1px solid var(--border)',
        background: 'var(--surface)', flexShrink: 0,
      }}>
        <span style={{
          color: 'var(--text-3)', fontSize: '12px',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          maxWidth: '55%',
        }} title={paperTitle}>
          {paperTitle}
        </span>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {/* Image / Text toggle */}
          {currentPageText && (
            <div style={{
              display: 'flex', borderRadius: 6, overflow: 'hidden',
              border: '1px solid var(--border)',
            }}>
              {(['image', 'text'] as const).map(mode => (
                <button
                  key={mode}
                  onClick={() => setViewMode(mode)}
                  style={{
                    padding: '3px 10px', fontSize: '11px',
                    border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                    background: viewMode === mode ? 'var(--accent)' : 'var(--surface-2)',
                    color: viewMode === mode ? '#0a0008' : 'var(--text-3)',
                    transition: 'all .12s',
                  }}
                >
                  {mode === 'image' ? '🖼 Image' : '📝 Text'}
                </button>
              ))}
            </div>
          )}

          <span style={{
            color: 'var(--text-3)', fontSize: '11px',
            fontFamily: 'JetBrains Mono, monospace',
            background: 'var(--surface-2)',
            padding: '2px 8px', borderRadius: 5,
            border: '1px solid var(--border)',
          }}>
            {currentPage + 1} / {total}
          </span>
        </div>
      </div>

      {/* ── Content ────────────────────────────────── */}
      <div style={{ flex: 1, overflowY: 'auto', position: 'relative' }}>
        {viewMode === 'image' ? (
          <div style={{
            display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
            padding: '16px',
          }}>
            {file && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={file}
                src={getPageImageUrl(sessionId, file)}
                alt={`Page ${currentPage + 1}`}
                className="animate-fade-in"
                style={{
                  maxWidth: '100%', borderRadius: 10,
                  border: '1px solid var(--border)',
                  boxShadow: '0 4px 24px rgba(0,0,0,.5)',
                }}
              />
            )}
          </div>
        ) : (
          <div
            ref={textDivRef}
            onMouseUp={handleMouseUp}
            style={{
              padding: '20px 22px', position: 'relative',
              fontSize: '13px', lineHeight: 1.75,
              color: 'var(--text-2)',
              whiteSpace: 'pre-wrap', wordBreak: 'break-word',
              userSelect: 'text', cursor: 'text',
              minHeight: '100%',
            }}
          >
            {currentPageText || (
              <span style={{ color: 'var(--text-3)', fontStyle: 'italic' }}>
                No extracted text for this page.
              </span>
            )}

            {/* Floating "Ask about this" button */}
            {floatPos && (
              <button
                data-ask-btn
                onClick={handleAskSelection}
                style={{
                  position: 'absolute',
                  left: Math.max(0, floatPos.x - 60),
                  top: Math.max(0, floatPos.y - 36),
                  padding: '5px 12px', borderRadius: 8,
                  border: '1px solid var(--accent)',
                  background: 'var(--accent)',
                  color: '#0a0008', fontSize: '12px', fontWeight: 600,
                  cursor: 'pointer', fontFamily: 'inherit',
                  boxShadow: '0 4px 12px rgba(0,0,0,.4)',
                  zIndex: 10, whiteSpace: 'nowrap',
                  animation: 'fadeIn .1s ease',
                }}
              >
                ✦ Ask about this
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── Navigation ─────────────────────────────── */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '10px 14px',
        borderTop: '1px solid var(--border)',
        background: 'var(--surface)', flexShrink: 0,
      }}>
        <NavButton label="←" disabled={currentPage === 0} onClick={() => setCurrentPage(currentPage - 1)} />

        <div style={{
          flex: 1, display: 'flex', gap: 4,
          overflowX: 'auto', padding: '2px 0', justifyContent: 'center',
        }}>
          {pages.slice(
            Math.max(0, currentPage - 3),
            Math.min(total, currentPage + 4),
          ).map((_, rel) => {
            const abs = Math.max(0, currentPage - 3) + rel
            const active = abs === currentPage
            return (
              <button key={abs} onClick={() => setCurrentPage(abs)} style={{
                flexShrink: 0, minWidth: 28, height: 24, borderRadius: 6,
                border: active ? 'none' : '1px solid var(--border)',
                background: active ? 'var(--accent)' : 'var(--surface-2)',
                color: active ? '#0a0008' : 'var(--text-3)',
                fontSize: '11px', fontWeight: active ? 600 : 400,
                cursor: 'pointer', transition: 'all .12s',
                fontFamily: 'JetBrains Mono, monospace',
              }}>
                {abs + 1}
              </button>
            )
          })}
        </div>

        <NavButton label="→" disabled={currentPage === total - 1} onClick={() => setCurrentPage(currentPage + 1)} />
      </div>
    </div>
  )
}

function NavButton({ label, disabled, onClick }: { label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        width: 32, height: 28, borderRadius: 7,
        border: '1px solid var(--border)',
        background: 'var(--surface-2)',
        color: disabled ? 'var(--text-3)' : 'var(--text-2)',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? .35 : 1,
        fontSize: '14px', fontFamily: 'inherit',
        transition: 'all .12s', flexShrink: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      {label}
    </button>
  )
}
