import * as React from 'react'

export function Separator({ className = '', orientation = 'horizontal', ...props }: React.HTMLAttributes<HTMLDivElement> & { orientation?: 'horizontal' | 'vertical' }) {
  return (
    <div
      className={[
        orientation === 'horizontal' ? 'h-px w-full' : 'w-px h-full',
        'bg-[#383854]',
        className,
      ].join(' ')}
      {...props}
    />
  )
}
