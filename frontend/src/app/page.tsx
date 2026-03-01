'use client'

import React, { useRef, useState } from 'react'
import { AppProvider, useApp } from '@/components/AppContext'
import { ChatInterface } from '@/components/ChatInterface'
import { FigurePanel } from '@/components/FigurePanel'
import { FileUpload } from '@/components/FileUpload'
import { KnowledgeGraph } from '@/components/KnowledgeGraph'
import { LevelSelector } from '@/components/LevelSelector'
import { PaperViewer } from '@/components/PaperViewer'
import { QuizMode } from '@/components/QuizMode'
import { SummaryPanel } from '@/components/SummaryPanel'
import { exportStudyGuide } from '@/lib/api'

type Tab = 'paper' | 'figures' | 'quiz' | 'graph' | 'summary'

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'paper',   label: 'Paper',   icon: '📑' },
  { id: 'summary', label: 'Summary', icon: '✦'  },
  { id: 'figures', label: 'Figures', icon: '🖼️' },
  { id: 'quiz',    label: 'Quiz',    icon: '🧩' },
  { id: 'graph',   label: 'Graph',   icon: '🕸️' },
]

function PersonaModal({ onClose }: { onClose: () => void }) {
  const { persona, papers } = useApp()
  if (!persona) return null
  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 100,
        background: 'rgba(0,0,0,.6)', display: 'flex',
        alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: 360, borderRadius: 14,
          border: '1px solid var(--border)',
          background: 'var(--surface)',
          boxShadow: '0 24px 64px rgba(0,0,0,.6)',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div style={{
          padding: '14px 18px',
          borderBottom: '1px solid var(--border)',
          background: 'var(--surface-2)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{
              width: 28, height: 28, borderRadius: 8,
              background: 'linear-gradient(135deg, var(--ai) 0%, var(--ai-2) 100%)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '13px', color: '#fff', fontWeight: 700,
            }}>
              {persona.interaction_count}
            </div>
            <span style={{ color: 'var(--text)', fontSize: '14px', fontWeight: 500 }}>Learner Profile</span>
          </div>
          <button onClick={onClose} style={{
            background: 'none', border: 'none', color: 'var(--text-3)',
            cursor: 'pointer', fontSize: '16px', lineHeight: 1,
          }}>✕</button>
        </div>

        {/* Body */}
        <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Stats row */}
          <div style={{ display: 'flex', gap: 8 }}>
            {[
              { label: 'Interactions', value: persona.interaction_count },
              { label: 'Papers read', value: persona.papers_read.length },
              { label: 'Topics seen', value: persona.recent_topics.length },
            ].map(s => (
              <div key={s.label} style={{
                flex: 1, padding: '10px', borderRadius: 8,
                background: 'var(--surface-2)', border: '1px solid var(--border)',
                textAlign: 'center',
              }}>
                <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--ai)', fontFamily: 'JetBrains Mono, monospace' }}>
                  {s.value}
                </div>
                <div style={{ fontSize: '10px', color: 'var(--text-3)', marginTop: 2 }}>{s.label}</div>
              </div>
            ))}
          </div>

          {/* Level */}
          <div>
            <div style={{ fontSize: '11px', color: 'var(--text-3)', marginBottom: 5, textTransform: 'uppercase', letterSpacing: '.06em' }}>Knowledge Level</div>
            <div style={{
              display: 'inline-block', padding: '3px 10px', borderRadius: 6,
              background: 'rgba(232,148,90,.1)', border: '1px solid rgba(232,148,90,.3)',
              color: 'var(--accent)', fontSize: '12px', fontWeight: 500,
            }}>
              {persona.knowledge_level}
            </div>
          </div>

          {/* Papers read */}
          {persona.papers_read.length > 0 && (
            <div>
              <div style={{ fontSize: '11px', color: 'var(--text-3)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '.06em' }}>Papers in Session</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {persona.papers_read.map((p, i) => (
                  <span key={i} style={{
                    padding: '3px 8px', borderRadius: 6, fontSize: '11px',
                    background: 'var(--surface-2)', border: '1px solid var(--border)',
                    color: 'var(--text-2)',
                  }}>{p}</span>
                ))}
              </div>
            </div>
          )}

          {/* Recent topics */}
          {persona.recent_topics.length > 0 && (
            <div>
              <div style={{ fontSize: '11px', color: 'var(--text-3)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '.06em' }}>Topics Explored</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {persona.recent_topics.map((t, i) => (
                  <span key={i} style={{
                    padding: '3px 8px', borderRadius: 6, fontSize: '11px',
                    background: 'var(--ai-glow)', border: '1px solid rgba(139,126,248,.2)',
                    color: 'var(--ai)',
                  }}>{t}</span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function MainLayout() {
  const { sessionId, paperTitle, wsConnected, isParsing, parseMessage, papers, persona, messages, addPaper, knowledgeLevel } = useApp()
  const [tab, setTab] = useState<Tab>('paper')
  const [showPersona, setShowPersona] = useState(false)
  const [exporting, setExporting] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleAddPaper = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    await addPaper(file)
  }

  const handleExport = async () => {
    if (!sessionId || exporting) return
    setExporting(true)
    try {
      const exportMsgs = messages
        .filter(m => m.type === 'text')
        .map(m => ({ role: m.role, content: m.content }))
      await exportStudyGuide(sessionId, exportMsgs)
    } finally {
      setExporting(false)
    }
  }

  if (!sessionId) return <FileUpload />

  return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      height: '100vh', background: 'var(--bg)', overflow: 'hidden',
    }}>
      {showPersona && <PersonaModal onClose={() => setShowPersona(false)} />}

      {/* ── Top bar ────────────────────────────────── */}
      <header style={{
        display: 'flex', alignItems: 'center', gap: 12,
        padding: '0 16px',
        height: 48, flexShrink: 0,
        borderBottom: '1px solid var(--border)',
        background: 'var(--surface)',
      }}>
        {/* Logo */}
        <span style={{
          fontFamily: "'Cormorant Garamond', Georgia, serif",
          fontSize: '17px', fontWeight: 400, color: 'var(--text)',
          letterSpacing: '.01em', flexShrink: 0,
        }}>
          Paper<span style={{ color: 'var(--accent)' }}>Mentor</span>
        </span>

        {/* Divider */}
        <div style={{ width: 1, height: 18, background: 'var(--border)', flexShrink: 0 }} />

        {/* Multi-paper chips */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: 5,
          flex: '1 1 0', minWidth: 0, overflowX: 'auto',
        }}>
          {papers.length > 0 ? papers.map(p => (
            <span key={p.id} title={p.title} style={{
              padding: '2px 8px', borderRadius: 6,
              border: '1px solid var(--border-2)',
              background: 'var(--surface-2)',
              color: 'var(--text-2)', fontSize: '12px',
              whiteSpace: 'nowrap', flexShrink: 0,
            }}>
              {p.title.length > 22 ? p.title.slice(0, 21) + '…' : p.title}
            </span>
          )) : (
            <span style={{ color: 'var(--text-2)', fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {paperTitle}
            </span>
          )}

          {/* + Add paper */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf"
            style={{ display: 'none' }}
            onChange={handleAddPaper}
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={isParsing}
            title="Add another paper to this session"
            style={{
              padding: '2px 8px', borderRadius: 6, flexShrink: 0,
              border: '1px dashed var(--border-2)',
              background: 'transparent',
              color: isParsing ? 'var(--text-3)' : 'var(--accent)',
              fontSize: '11px', cursor: isParsing ? 'default' : 'pointer',
              fontFamily: 'inherit', transition: 'all .14s',
            }}
            onMouseEnter={e => { if (!isParsing) (e.currentTarget as HTMLElement).style.borderColor = 'var(--accent)' }}
            onMouseLeave={e => { (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-2)' }}
          >
            + Add paper
          </button>
        </div>

        {/* Persona avatar button */}
        {persona && persona.interaction_count > 0 && (
          <button
            onClick={() => setShowPersona(true)}
            title="View your learner profile"
            style={{
              display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0,
              padding: '3px 9px', borderRadius: 8,
              border: '1px solid rgba(139,126,248,.25)',
              background: 'var(--ai-glow)',
              color: 'var(--ai)', fontSize: '11px',
              cursor: 'pointer', fontFamily: 'inherit', transition: 'all .14s',
            }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = 'rgba(139,126,248,.15)'}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'var(--ai-glow)'}
          >
            <span style={{ fontWeight: 700, fontFamily: 'JetBrains Mono, monospace' }}>
              #{persona.interaction_count}
            </span>
            <span style={{ opacity: .7 }}>Profile</span>
          </button>
        )}

        {/* Export study guide */}
        <button
          onClick={handleExport}
          disabled={exporting || !sessionId}
          title="Export session as study guide"
          style={{
            padding: '5px 11px', borderRadius: 8, flexShrink: 0,
            border: '1px solid var(--border)',
            background: 'transparent',
            color: exporting ? 'var(--text-3)' : 'var(--text-3)',
            fontSize: '12px', cursor: exporting ? 'default' : 'pointer',
            fontFamily: 'inherit', transition: 'all .14s',
          }}
          onMouseEnter={e => { if (!exporting) { (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-2)'; (e.currentTarget as HTMLElement).style.color = 'var(--text-2)' } }}
          onMouseLeave={e => { (e.currentTarget as HTMLElement).style.borderColor = 'var(--border)'; (e.currentTarget as HTMLElement).style.color = 'var(--text-3)' }}
        >
          {exporting ? '⏳ Generating…' : '↓ Export'}
        </button>

        {/* Status */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <div style={{
            width: 6, height: 6, borderRadius: '50%',
            background: wsConnected ? 'var(--green)' : 'var(--red)',
            boxShadow: wsConnected ? '0 0 5px rgba(74,222,128,.5)' : 'none',
            flexShrink: 0,
          }} />
          {isParsing && (
            <span style={{
              color: 'var(--amber)', fontSize: '11px',
              display: 'flex', alignItems: 'center', gap: 4,
              maxWidth: 220, overflow: 'hidden',
            }}>
              <span style={{
                width: 10, height: 10, borderRadius: '50%',
                border: '1.5px solid rgba(251,191,36,.3)',
                borderTopColor: 'var(--amber)',
                display: 'inline-block', flexShrink: 0,
                animation: 'spin-smooth 1.1s linear infinite',
              }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {parseMessage || 'Parsing…'}
              </span>
            </span>
          )}
        </div>

        {/* Level selector */}
        <LevelSelector />

        {/* New paper */}
        <button
          onClick={() => window.location.reload()}
          title="Upload a new paper"
          style={{
            padding: '5px 11px', borderRadius: 8,
            border: '1px solid var(--border)',
            background: 'transparent', color: 'var(--text-3)',
            fontSize: '12px', cursor: 'pointer', fontFamily: 'inherit',
            transition: 'all .14s', flexShrink: 0,
          }}
          onMouseEnter={e => { (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-2)'; (e.currentTarget as HTMLElement).style.color = 'var(--text-2)' }}
          onMouseLeave={e => { (e.currentTarget as HTMLElement).style.borderColor = 'var(--border)'; (e.currentTarget as HTMLElement).style.color = 'var(--text-3)' }}
        >
          + New
        </button>
      </header>

      {/* ── Body ────────────────────────────────────── */}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>

        {/* Chat panel — 55% */}
        <div style={{
          width: '55%', minWidth: 320,
          borderRight: '1px solid var(--border)',
          display: 'flex', flexDirection: 'column',
          overflow: 'hidden',
        }}>
          <ChatInterface />
        </div>

        {/* Right panel — 45% */}
        <div style={{
          flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden',
        }}>
          {/* Tabs */}
          <div style={{
            display: 'flex',
            borderBottom: '1px solid var(--border)',
            background: 'var(--surface)',
            flexShrink: 0, height: 40,
          }}>
            {TABS.map(({ id, label, icon }) => {
              const active = tab === id
              return (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  style={{
                    flex: 1, display: 'flex', alignItems: 'center',
                    justifyContent: 'center', gap: 6,
                    border: 'none', borderBottom: `2px solid ${active ? 'var(--accent)' : 'transparent'}`,
                    background: active ? 'rgba(232,148,90,.04)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--text-3)',
                    fontSize: '12px', fontWeight: active ? 500 : 400,
                    cursor: 'pointer', fontFamily: 'inherit',
                    transition: 'all .15s',
                  }}
                  onMouseEnter={e => { if (!active) (e.currentTarget as HTMLElement).style.color = 'var(--text-2)' }}
                  onMouseLeave={e => { if (!active) (e.currentTarget as HTMLElement).style.color = 'var(--text-3)' }}
                >
                  <span style={{ fontSize: '13px' }}>{icon}</span>
                  {label}
                </button>
              )
            })}
          </div>

          {/* Tab content */}
          <div style={{ flex: 1, height: 0, overflow: 'hidden', position: 'relative' }}>
            {tab === 'paper'   && <PaperViewer />}
            {tab === 'summary' && <SummaryPanel />}
            {tab === 'figures' && <FigurePanel />}
            {tab === 'quiz'    && <QuizMode />}
            {tab === 'graph'   && <KnowledgeGraph />}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function Home() {
  return (
    <AppProvider>
      <MainLayout />
    </AppProvider>
  )
}
