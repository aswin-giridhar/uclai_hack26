'use client'

import React, { useCallback, useRef, useState } from 'react'
import { KnowledgeLevel, uploadPaper } from '@/lib/api'
import { useApp } from './AppContext'

const LEVELS: { value: KnowledgeLevel; label: string; sub: string }[] = [
  { value: 'beginner',     label: 'Beginner',      sub: 'Plain English, analogies' },
  { value: 'intermediate', label: 'Intermediate',   sub: 'Technical but accessible' },
  { value: 'expert',       label: 'Expert',         sub: 'Full depth & notation' },
]

export function FileUpload() {
  const { knowledgeLevel, setKnowledgeLevel, initSession } = useApp()
  const [dragging, setDragging]   = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError]         = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const handleFile = useCallback(async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setError('Only PDF files are accepted.')
      return
    }
    setError(null)
    setUploading(true)
    try {
      const result = await uploadPaper(file, knowledgeLevel)
      await initSession(result)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed. Is the backend running?')
    } finally {
      setUploading(false)
    }
  }, [knowledgeLevel, initSession])

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files[0]
    if (file) handleFile(file)
  }, [handleFile])

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center dot-grid"
      style={{ background: 'var(--bg)' }}
    >
      {/* Ambient glow behind hero */}
      <div
        aria-hidden
        style={{
          position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 0,
          background: 'radial-gradient(ellipse 60% 40% at 50% 40%, rgba(139,126,248,.07) 0%, transparent 70%)',
        }}
      />

      <div className="relative z-10 flex flex-col items-center gap-12 w-full max-w-lg px-6">

        {/* ── Logo ─────────────────────────────────────── */}
        <div className="text-center">
          <div
            className="text-6xl font-light tracking-tight mb-2"
            style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", color: 'var(--text)' }}
          >
            Paper<span style={{ color: 'var(--accent)' }}>Mentor</span>
          </div>
          <p style={{ color: 'var(--text-3)', fontSize: '13px', letterSpacing: '.04em' }}>
            AI research companion · Claude + NVIDIA Nemotron
          </p>
        </div>

        {/* ── Drop zone ─────────────────────────────────── */}
        <div
          onClick={() => !uploading && inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          style={{
            width: '100%',
            borderRadius: '16px',
            border: `1.5px dashed ${dragging ? 'var(--accent)' : 'var(--border-2)'}`,
            background: dragging
              ? 'var(--accent-glow)'
              : uploading
                ? 'var(--surface)'
                : 'var(--surface)',
            padding: '48px 32px',
            cursor: uploading ? 'default' : 'pointer',
            transition: 'all .2s ease',
            textAlign: 'center',
            boxShadow: dragging ? '0 0 0 4px var(--accent-glow)' : 'none',
          }}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".pdf"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f) }}
          />

          {uploading ? (
            <div className="flex flex-col items-center gap-4">
              <div style={{
                width: 36, height: 36, borderRadius: '50%',
                border: '2px solid var(--border-2)',
                borderTopColor: 'var(--accent)',
                animation: 'spin-smooth 1.1s linear infinite',
              }} />
              <span style={{ color: 'var(--text-3)', fontSize: '13px' }}>
                Uploading &amp; converting pages…
              </span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3">
              <div style={{
                width: 52, height: 52, borderRadius: '12px',
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '22px',
                transition: 'transform .15s',
              }}>
                📄
              </div>
              <div>
                <p style={{ color: 'var(--text)', fontWeight: 500, fontSize: '15px' }}>
                  {dragging ? 'Drop to upload' : 'Drop your PDF here'}
                </p>
                <p style={{ color: 'var(--text-3)', fontSize: '12px', marginTop: 4 }}>
                  or click to browse
                </p>
              </div>
            </div>
          )}
        </div>

        {/* ── Error ─────────────────────────────────────── */}
        {error && (
          <div style={{
            width: '100%', padding: '10px 14px',
            background: 'rgba(248,113,113,.08)',
            border: '1px solid rgba(248,113,113,.25)',
            borderRadius: 10, color: 'var(--red)',
            fontSize: '13px',
          }}>
            {error}
          </div>
        )}

        {/* ── Level selector ────────────────────────────── */}
        <div className="flex flex-col items-center gap-3 w-full">
          <p style={{
            color: 'var(--text-3)', fontSize: '11px',
            letterSpacing: '.08em', textTransform: 'uppercase',
          }}>
            Your knowledge level
          </p>
          <div style={{
            display: 'flex', gap: 6, padding: '4px',
            background: 'var(--surface)',
            borderRadius: 12,
            border: '1px solid var(--border)',
          }}>
            {LEVELS.map(({ value, label, sub }) => (
              <button
                key={value}
                title={sub}
                onClick={() => setKnowledgeLevel(value)}
                style={{
                  padding: '8px 18px',
                  borderRadius: 9,
                  border: 'none',
                  fontSize: '13px',
                  fontWeight: knowledgeLevel === value ? 500 : 400,
                  cursor: 'pointer',
                  transition: 'all .17s ease',
                  background: knowledgeLevel === value ? 'var(--accent)' : 'transparent',
                  color: knowledgeLevel === value ? '#0a0008' : 'var(--text-3)',
                  boxShadow: knowledgeLevel === value ? '0 2px 8px var(--accent-glow)' : 'none',
                  fontFamily: 'inherit',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
