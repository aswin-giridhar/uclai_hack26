'use client'

import React from 'react'
import { useApp } from './AppContext'

function Card({ title, color, children }: { title: string; color: string; children: React.ReactNode }) {
  return (
    <div style={{
      borderRadius: 10,
      border: '1px solid var(--border)',
      borderLeft: `3px solid ${color}`,
      background: 'var(--surface)',
      overflow: 'hidden',
    }}>
      <div style={{
        padding: '8px 14px',
        borderBottom: '1px solid var(--border)',
        background: 'var(--surface-2)',
        display: 'flex', alignItems: 'center', gap: 8,
      }}>
        <div style={{ width: 6, height: 6, borderRadius: '50%', background: color, flexShrink: 0 }} />
        <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
          {title}
        </span>
      </div>
      <div style={{ padding: '12px 14px', fontSize: '13px', lineHeight: 1.65, color: 'var(--text-2)' }}>
        {children}
      </div>
    </div>
  )
}

export function SummaryPanel() {
  const { summaryData, sessionId, isParsing } = useApp()

  if (!sessionId) return null

  if (isParsing || !summaryData) {
    return (
      <div style={{
        position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', gap: 12,
        color: 'var(--text-3)', fontSize: '13px', padding: 24,
      }}>
        <div style={{ fontSize: '32px', opacity: .4 }}>✦</div>
        <p style={{ margin: 0 }}>{isParsing ? 'Generating summary…' : 'Summary extracting…'}</p>
        <p style={{ margin: 0, fontSize: '11px', opacity: .6 }}>Available ~5s after parsing completes</p>
      </div>
    )
  }

  const { tldr, contributions, methodology, results, limitations } = summaryData

  return (
    <div style={{ position: 'absolute', inset: 0, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: 12 }}>

      {/* TL;DR */}
      <Card title="TL;DR" color="var(--accent)">
        <p style={{ margin: 0 }}>{tldr}</p>
      </Card>

      {/* Contributions */}
      <Card title="Key Contributions" color="var(--ai)">
        <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 5 }}>
          {contributions.map((c, i) => (
            <li key={i}>{c}</li>
          ))}
        </ul>
      </Card>

      {/* Methodology */}
      <Card title="Methodology" color="#4ade80">
        <p style={{ margin: 0 }}>{methodology}</p>
      </Card>

      {/* Results */}
      <Card title="Results" color="#fbbf24">
        <p style={{ margin: 0 }}>{results}</p>
      </Card>

      {/* Limitations */}
      <Card title="Limitations & Future Work" color="var(--red)">
        <p style={{ margin: 0 }}>{limitations}</p>
      </Card>

    </div>
  )
}
