import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'PaperMentor',
  description: 'AI-powered research paper learning companion — powered by Claude + NVIDIA Nemotron.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      </head>
      <body style={{ fontFamily: "'DM Sans', ui-sans-serif, system-ui" }}>
        {children}
      </body>
    </html>
  )
}
