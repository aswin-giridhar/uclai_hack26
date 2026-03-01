'use client'

import React, { useEffect, useRef, useState } from 'react'
import { GraphNode, GraphEdge } from '@/lib/api'
import { useApp } from './AppContext'

const NODE_TYPE_COLOR: Record<string, string> = {
  concept: 'var(--ai)',
  method:  'var(--accent)',
  dataset: '#4ade80',
  result:  '#fbbf24',
}

const NODE_R = 28
const WIDTH  = 560
const HEIGHT = 420

function computeLayout(nodes: GraphNode[]): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>()
  const n = nodes.length
  if (n === 0) return positions

  const cx = WIDTH / 2
  const cy = HEIGHT / 2
  const radius = Math.min(cx, cy) - NODE_R - 12

  nodes.forEach((node, i) => {
    const angle = (2 * Math.PI * i) / n - Math.PI / 2
    positions.set(node.id, {
      x: cx + radius * Math.cos(angle),
      y: cy + radius * Math.sin(angle),
    })
  })
  return positions
}

interface TooltipState {
  x: number
  y: number
  label: string
  type: string
}

export function KnowledgeGraph() {
  const { graphData, sendMessage, sessionId } = useApp()
  const [tooltip, setTooltip] = useState<TooltipState | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)

  if (!sessionId) return null

  if (!graphData || graphData.nodes.length === 0) {
    return (
      <div style={{
        height: '100%', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', gap: 12,
        color: 'var(--text-3)', fontSize: '13px', padding: 24,
      }}>
        <div style={{ fontSize: '32px', opacity: .4 }}>🕸️</div>
        <p style={{ margin: 0 }}>Knowledge graph extracting…</p>
        <p style={{ margin: 0, fontSize: '11px', opacity: .6 }}>
          Available ~10s after parsing completes
        </p>
      </div>
    )
  }

  const { nodes, edges } = graphData
  const positions = computeLayout(nodes)

  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: '12px 8px', position: 'relative' }}>
      {/* Legend */}
      <div style={{
        display: 'flex', gap: 12, flexWrap: 'wrap',
        padding: '0 8px 10px', fontSize: '11px',
      }}>
        {Object.entries(NODE_TYPE_COLOR).map(([type, color]) => (
          <div key={type} style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--text-3)' }}>
            <div style={{ width: 8, height: 8, borderRadius: '50%', background: color, flexShrink: 0 }} />
            {type}
          </div>
        ))}
        <span style={{ marginLeft: 'auto', color: 'var(--text-3)', opacity: .6 }}>
          Click a node to ask about it
        </span>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        style={{ width: '100%', maxWidth: WIDTH, display: 'block', margin: '0 auto' }}
      >
        <defs>
          <marker id="arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
            <path d="M0,0 L0,6 L8,3 z" fill="var(--border-2)" />
          </marker>
        </defs>

        {/* Edges */}
        {edges.map((edge, i) => {
          const src = positions.get(edge.source)
          const tgt = positions.get(edge.target)
          if (!src || !tgt) return null

          // Shorten line so it doesn't overlap nodes
          const dx = tgt.x - src.x
          const dy = tgt.y - src.y
          const dist = Math.sqrt(dx * dx + dy * dy)
          const pad = NODE_R + 4
          const x1 = src.x + (dx / dist) * pad
          const y1 = src.y + (dy / dist) * pad
          const x2 = tgt.x - (dx / dist) * pad
          const y2 = tgt.y - (dy / dist) * pad
          const mx = (x1 + x2) / 2
          const my = (y1 + y2) / 2

          return (
            <g key={i}>
              <line
                x1={x1} y1={y1} x2={x2} y2={y2}
                stroke="var(--border-2)" strokeWidth={1.5}
                markerEnd="url(#arrow)"
              />
              {edge.label && (
                <text
                  x={mx} y={my - 4}
                  textAnchor="middle"
                  fontSize={9}
                  fill="var(--text-3)"
                  style={{ userSelect: 'none', pointerEvents: 'none' }}
                >
                  {edge.label}
                </text>
              )}
            </g>
          )
        })}

        {/* Nodes */}
        {nodes.map(node => {
          const pos = positions.get(node.id)
          if (!pos) return null
          const color = NODE_TYPE_COLOR[node.type] ?? 'var(--text-3)'

          return (
            <g
              key={node.id}
              style={{ cursor: 'pointer' }}
              onClick={() => sendMessage(`Explain "${node.label}" from the paper`)}
              onMouseEnter={(e) => {
                const rect = svgRef.current?.getBoundingClientRect()
                if (!rect) return
                setTooltip({ x: pos.x, y: pos.y - NODE_R - 8, label: node.label, type: node.type })
              }}
              onMouseLeave={() => setTooltip(null)}
            >
              <circle
                cx={pos.x} cy={pos.y} r={NODE_R}
                fill={`${color}18`}
                stroke={color}
                strokeWidth={2}
              />
              <text
                x={pos.x} y={pos.y}
                textAnchor="middle" dominantBaseline="middle"
                fontSize={9} fontWeight={500}
                fill={color}
                style={{ userSelect: 'none', pointerEvents: 'none' }}
              >
                {node.label.length > 12 ? node.label.slice(0, 11) + '…' : node.label}
              </text>
            </g>
          )
        })}

        {/* Tooltip */}
        {tooltip && (
          <g style={{ pointerEvents: 'none' }}>
            <rect
              x={tooltip.x - 60} y={tooltip.y - 20}
              width={120} height={22}
              rx={5}
              fill="var(--surface-3)"
              stroke="var(--border-2)"
              strokeWidth={1}
            />
            <text
              x={tooltip.x} y={tooltip.y - 6}
              textAnchor="middle"
              fontSize={10}
              fill="var(--text-2)"
            >
              {tooltip.label}
            </text>
          </g>
        )}
      </svg>
    </div>
  )
}
