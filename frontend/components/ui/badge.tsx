import * as React from 'react'

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'secondary' | 'outline' | 'success'
}

const variantClasses: Record<NonNullable<BadgeProps['variant']>, string> = {
  default: 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30',
  secondary: 'bg-[#2a2a3e] text-slate-400 border border-[#383854]',
  outline: 'border border-[#383854] text-slate-400',
  success: 'bg-green-500/15 text-green-300 border border-green-500/30',
}

export function Badge({ variant = 'default', className = '', children, ...props }: BadgeProps) {
  return (
    <span
      className={['inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium', variantClasses[variant], className].join(' ')}
      {...props}
    >
      {children}
    </span>
  )
}
