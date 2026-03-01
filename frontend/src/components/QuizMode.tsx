'use client'

import React, { useEffect, useState } from 'react'
import { useApp } from './AppContext'

interface Q { question: string; options: string[]; answer: string; explanation: string }
type State = 'idle' | 'loading' | 'active' | 'done'

export function QuizMode() {
  const { sendMessage, messages, sessionId } = useApp()
  const [state, setState]     = useState<State>('idle')
  const [qs, setQs]           = useState<Q[]>([])
  const [cur, setCur]         = useState(0)
  const [picked, setPicked]   = useState<string | null>(null)
  const [score, setScore]     = useState(0)
  const [revealed, setRevealed] = useState(false)

  useEffect(() => {
    if (state !== 'loading') return
    const last = [...messages].reverse().find(m => m.role === 'assistant' && m.type === 'text')
    if (!last) return
    const parsed = parseQuiz(last.content)
    if (parsed.length) {
      setQs(parsed); setCur(0); setPicked(null); setScore(0); setRevealed(false)
      setState('active')
    }
  }, [messages, state])

  const start = () => {
    setState('loading')
    sendMessage(
      'Generate a 5-question multiple-choice quiz about this paper. ' +
      'Return ONLY a JSON array. Each item: { "question": string, "options": ["A) …","B) …","C) …","D) …"], "answer": "A", "explanation": string }'
    )
  }

  const pick = (opt: string) => {
    if (picked) return
    const letter = opt[0]
    setPicked(letter)
    if (letter === qs[cur].answer) setScore(s => s + 1)
    setRevealed(true)
  }

  const next = () => {
    if (cur + 1 >= qs.length) { setState('done'); return }
    setCur(c => c + 1); setPicked(null); setRevealed(false)
  }

  /* ── IDLE ────────────────────────────────────── */
  if (!sessionId) return <Placeholder icon="🧩" text="Upload a paper to take a quiz" />

  if (state === 'idle') return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      height: '100%', gap: 20, padding: '0 28px', textAlign: 'center',
    }}>
      <div style={{
        width: 56, height: 56, borderRadius: 16,
        background: 'var(--surface-2)',
        border: '1px solid var(--border)',
        display: 'flex', alignItems: 'center',
        justifyContent: 'center', fontSize: '24px',
      }}>
        🧩
      </div>
      <div>
        <h3 style={{
          fontFamily: "'Cormorant Garamond', Georgia, serif",
          fontWeight: 400, fontSize: '22px',
          color: 'var(--text)', marginBottom: 6,
        }}>
          Knowledge check
        </h3>
        <p style={{ color: 'var(--text-3)', fontSize: '13px', lineHeight: 1.6 }}>
          5 multiple-choice questions generated from the paper.
        </p>
      </div>
      <PrimaryBtn onClick={start}>Start quiz</PrimaryBtn>
    </div>
  )

  /* ── LOADING ─────────────────────────────────── */
  if (state === 'loading') return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', height: '100%', gap: 14,
    }}>
      <div style={{
        width: 32, height: 32, borderRadius: '50%',
        border: '2px solid var(--border-2)',
        borderTopColor: 'var(--accent)',
        animation: 'spin-smooth 1.1s linear infinite',
      }} />
      <p style={{ color: 'var(--text-3)', fontSize: '13px' }}>Generating questions…</p>
    </div>
  )

  /* ── DONE ────────────────────────────────────── */
  if (state === 'done') {
    const pct = Math.round((score / qs.length) * 100)
    const emoji = pct >= 80 ? '🎉' : pct >= 60 ? '👍' : '📚'
    return (
      <div style={{
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        height: '100%', gap: 22, padding: '0 28px', textAlign: 'center',
      }}>
        <div style={{ fontSize: '48px' }}>{emoji}</div>
        <div>
          <div style={{
            fontFamily: "'Cormorant Garamond', Georgia, serif",
            fontSize: '48px', fontWeight: 300,
            color: pct >= 80 ? 'var(--accent)' : 'var(--text)',
            lineHeight: 1,
          }}>
            {score}/{qs.length}
          </div>
          <p style={{ color: 'var(--text-3)', fontSize: '13px', marginTop: 6 }}>
            {pct}% correct
          </p>
        </div>
        {pct < 80 && (
          <p style={{ color: 'var(--text-3)', fontSize: '12px', maxWidth: 240, lineHeight: 1.6 }}>
            Ask PaperMentor to explain the concepts you missed.
          </p>
        )}
        <GhostBtn onClick={() => { setState('idle'); setQs([]) }}>Try again</GhostBtn>
      </div>
    )
  }

  /* ── ACTIVE ──────────────────────────────────── */
  const q = qs[cur]
  const correct = q.answer

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: 16 }}>

      {/* Progress */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18, flexShrink: 0 }}>
        <div style={{
          flex: 1, height: 3, background: 'var(--surface-2)', borderRadius: 2,
        }}>
          <div style={{
            height: '100%', background: 'var(--accent)', borderRadius: 2,
            width: `${(cur / qs.length) * 100}%`,
            transition: 'width .3s ease',
          }} />
        </div>
        <span style={{
          color: 'var(--text-3)', fontSize: '11px',
          fontFamily: 'JetBrains Mono, monospace',
          flexShrink: 0,
        }}>
          {cur + 1} / {qs.length}
        </span>
      </div>

      {/* Question */}
      <p style={{
        color: 'var(--text)', fontSize: '14px',
        fontWeight: 500, lineHeight: 1.6,
        marginBottom: 16, flexShrink: 0,
      }}>
        {q.question}
      </p>

      {/* Options */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7, flex: 1, overflowY: 'auto' }}>
        {q.options.map(opt => {
          const letter = opt[0]
          const isCorrect = letter === correct
          const isPicked  = letter === picked

          let borderColor = 'var(--border)'
          let bg          = 'var(--surface)'
          let color       = 'var(--text-2)'
          let opacity     = 1

          if (picked) {
            if (isCorrect)          { borderColor = 'var(--green)'; bg = 'rgba(74,222,128,.08)'; color = 'var(--green)' }
            else if (isPicked)      { borderColor = 'var(--red)';   bg = 'rgba(248,113,113,.08)'; color = 'var(--red)' }
            else                    { opacity = .45 }
          }

          return (
            <button
              key={letter}
              onClick={() => pick(opt)}
              disabled={!!picked}
              style={{
                width: '100%', textAlign: 'left',
                padding: '11px 14px', borderRadius: 10,
                border: `1px solid ${borderColor}`,
                background: bg, color,
                fontSize: '13px', lineHeight: 1.5,
                cursor: picked ? 'default' : 'pointer',
                opacity, transition: 'all .17s ease',
                fontFamily: 'inherit', display: 'flex',
                alignItems: 'center', gap: 8,
              }}
              onMouseEnter={e => {
                if (!picked) (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-2)'
              }}
              onMouseLeave={e => {
                if (!picked) (e.currentTarget as HTMLElement).style.borderColor = 'var(--border)'
              }}
            >
              <span style={{
                width: 22, height: 22, borderRadius: 6, flexShrink: 0,
                background: isCorrect && picked ? 'var(--green)' : isPicked && picked ? 'var(--red)' : 'var(--surface-2)',
                border: `1px solid ${picked && isCorrect ? 'var(--green)' : picked && isPicked ? 'var(--red)' : 'var(--border)'}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '10px', color: (isCorrect || isPicked) && picked ? '#fff' : 'var(--text-3)',
                fontWeight: 600, fontFamily: 'JetBrains Mono, monospace',
                transition: 'all .17s',
              }}>
                {picked && isCorrect ? '✓' : picked && isPicked ? '✗' : letter}
              </span>
              <span style={{ flex: 1 }}>{opt.slice(3)}</span>
            </button>
          )
        })}
      </div>

      {/* Explanation + Next */}
      {revealed && (
        <div className="animate-fade-up" style={{ marginTop: 14, flexShrink: 0 }}>
          <div style={{
            padding: '10px 13px', borderRadius: 10,
            background: 'var(--surface-2)',
            border: '1px solid var(--border)',
            marginBottom: 12,
          }}>
            <span style={{ color: 'var(--text-3)', fontSize: '12px', lineHeight: 1.6 }}>
              <strong style={{ color: 'var(--text-2)' }}>Explanation: </strong>
              {q.explanation}
            </span>
          </div>
          <PrimaryBtn onClick={next} style={{ width: '100%' }}>
            {cur + 1 < qs.length ? 'Next question →' : 'See results'}
          </PrimaryBtn>
        </div>
      )}
    </div>
  )
}

/* ── Buttons ─────────────────────────────────────── */
function PrimaryBtn({ children, onClick, style }: { children: React.ReactNode; onClick: () => void; style?: React.CSSProperties }) {
  return (
    <button onClick={onClick} style={{
      padding: '10px 24px', borderRadius: 10, border: 'none',
      background: 'var(--accent)', color: '#0a0008',
      fontSize: '13px', fontWeight: 600, cursor: 'pointer',
      fontFamily: 'inherit', transition: 'opacity .15s',
      boxShadow: '0 2px 12px var(--accent-glow)',
      ...style,
    }}
    onMouseEnter={e => (e.currentTarget as HTMLElement).style.opacity = '.85'}
    onMouseLeave={e => (e.currentTarget as HTMLElement).style.opacity = '1'}
    >
      {children}
    </button>
  )
}

function GhostBtn({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} style={{
      padding: '9px 22px', borderRadius: 10,
      border: '1px solid var(--border-2)',
      background: 'transparent', color: 'var(--text-3)',
      fontSize: '13px', cursor: 'pointer', fontFamily: 'inherit', transition: 'all .15s',
    }}
    onMouseEnter={e => { (e.currentTarget as HTMLElement).style.borderColor = 'var(--border)'; (e.currentTarget as HTMLElement).style.color = 'var(--text-2)' }}
    onMouseLeave={e => { (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-2)'; (e.currentTarget as HTMLElement).style.color = 'var(--text-3)' }}
    >
      {children}
    </button>
  )
}

function Placeholder({ icon, text }: { icon: string; text: string }) {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', height: '100%', gap: 10, color: 'var(--text-3)',
    }}>
      <div style={{ fontSize: 28, opacity: .35 }}>{icon}</div>
      <p style={{ fontSize: '13px', textAlign: 'center' }}>{text}</p>
    </div>
  )
}

/* ── JSON parser ─────────────────────────────────── */
function parseQuiz(text: string): Q[] {
  for (const pat of [/```json\s*(\[[\s\S]*?\])\s*```/, /```\s*(\[[\s\S]*?\])\s*```/, /(\[[\s\S]*\])/]) {
    const m = text.match(pat)
    if (m) {
      try {
        const p = JSON.parse(m[1])
        if (Array.isArray(p) && p[0]?.question) return p
      } catch { /* try next */ }
    }
  }
  return []
}
