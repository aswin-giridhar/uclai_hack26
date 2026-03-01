'use client'

import React from 'react'
import { KnowledgeLevel } from '@/lib/api'
import { useApp } from './AppContext'

const LEVELS: { value: KnowledgeLevel; label: string }[] = [
  { value: 'beginner',     label: 'Beginner'      },
  { value: 'intermediate', label: 'Intermediate'  },
  { value: 'expert',       label: 'Expert'        },
]

export function LevelSelector() {
  const { knowledgeLevel, setKnowledgeLevel } = useApp()

  return (
    <div style={{
      display: 'flex',
      gap: 3,
      padding: '3px',
      background: 'var(--surface)',
      border: '1px solid var(--border)',
      borderRadius: 10,
    }}>
      {LEVELS.map(({ value, label }) => {
        const active = knowledgeLevel === value
        return (
          <button
            key={value}
            onClick={() => setKnowledgeLevel(value)}
            style={{
              padding: '5px 13px',
              borderRadius: 8,
              border: 'none',
              fontSize: '12px',
              fontWeight: active ? 500 : 400,
              cursor: 'pointer',
              transition: 'all .15s ease',
              background: active ? 'var(--accent)' : 'transparent',
              color: active ? '#0a0008' : 'var(--text-3)',
              boxShadow: active ? '0 1px 6px var(--accent-glow)' : 'none',
              fontFamily: 'inherit',
              letterSpacing: active ? '.01em' : 0,
            }}
          >
            {label}
          </button>
        )
      })}
    </div>
  )
}
