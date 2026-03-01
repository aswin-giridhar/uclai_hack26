'use client'

import React from 'react'
import { getPageImageUrl } from '@/lib/api'
import { useApp } from './AppContext'

export function PaperViewer() {
  const { sessionId, pages, currentPage, setCurrentPage, paperTitle } = useApp()

  if (!sessionId || pages.length === 0) {
    return (
      <div style={{
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        height: '100%', gap: 12,
        color: 'var(--text-3)',
      }}>
        <div style={{ fontSize: 36, opacity: .4 }}>📑</div>
        <p style={{ fontSize: '13px' }}>Page images appear after upload</p>
      </div>
    )
  }

  const file = pages[currentPage]
  const total = pages.length

  return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      height: '100%', background: 'var(--bg)',
    }}>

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
          maxWidth: '65%',
        }} title={paperTitle}>
          {paperTitle}
        </span>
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

      {/* ── Image ──────────────────────────────────── */}
      <div style={{
        flex: 1, overflowY: 'auto',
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
              maxWidth: '100%',
              borderRadius: 10,
              border: '1px solid var(--border)',
              boxShadow: '0 4px 24px rgba(0,0,0,.5)',
            }}
          />
        )}
      </div>

      {/* ── Navigation ─────────────────────────────── */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '10px 14px',
        borderTop: '1px solid var(--border)',
        background: 'var(--surface)', flexShrink: 0,
      }}>
        <NavButton
          label="←"
          disabled={currentPage === 0}
          onClick={() => setCurrentPage(currentPage - 1)}
        />

        {/* Page pills */}
        <div style={{
          flex: 1, display: 'flex', gap: 4,
          overflowX: 'auto', padding: '2px 0',
          justifyContent: 'center',
        }}>
          {pages.slice(
            Math.max(0, currentPage - 3),
            Math.min(total, currentPage + 4),
          ).map((_, rel) => {
            const abs = Math.max(0, currentPage - 3) + rel
            const active = abs === currentPage
            return (
              <button key={abs} onClick={() => setCurrentPage(abs)} style={{
                flexShrink: 0,
                minWidth: 28, height: 24, borderRadius: 6,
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

        <NavButton
          label="→"
          disabled={currentPage === total - 1}
          onClick={() => setCurrentPage(currentPage + 1)}
        />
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
