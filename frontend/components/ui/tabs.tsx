'use client'

import * as React from 'react'

interface TabsContextValue {
  value: string
  onValueChange: (v: string) => void
}

const TabsContext = React.createContext<TabsContextValue>({ value: '', onValueChange: () => {} })

export function Tabs({
  value,
  defaultValue = '',
  onValueChange,
  children,
  className = '',
  ...props
}: {
  value?: string
  defaultValue?: string
  onValueChange?: (v: string) => void
  children: React.ReactNode
  className?: string
} & React.HTMLAttributes<HTMLDivElement>) {
  const [internal, setInternal] = React.useState(defaultValue)
  const controlled = value !== undefined
  const current = controlled ? value : internal
  const handleChange = (v: string) => {
    if (!controlled) setInternal(v)
    onValueChange?.(v)
  }

  return (
    <TabsContext.Provider value={{ value: current, onValueChange: handleChange }}>
      <div className={className} {...props}>{children}</div>
    </TabsContext.Provider>
  )
}

export function TabsList({ children, className = '', ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={['flex border-b border-[#383854]', className].join(' ')} {...props}>
      {children}
    </div>
  )
}

export function TabsTrigger({ value, children, className = '', ...props }: { value: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const ctx = React.useContext(TabsContext)
  const active = ctx.value === value
  return (
    <button
      onClick={() => ctx.onValueChange(value)}
      className={[
        'flex-1 py-2.5 text-xs font-medium transition-colors border-b-2',
        active ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-slate-500 hover:text-slate-300',
        className,
      ].join(' ')}
      {...props}
    >
      {children}
    </button>
  )
}

export function TabsContent({ value, children, className = '', ...props }: { value: string } & React.HTMLAttributes<HTMLDivElement>) {
  const { value: current } = React.useContext(TabsContext)
  if (current !== value) return null
  return (
    <div className={className} {...props}>{children}</div>
  )
}
