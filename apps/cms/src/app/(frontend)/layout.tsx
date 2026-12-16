import '@fontsource-variable/fraunces/full.css'
import '@fontsource-variable/spline-sans'
import type { Metadata } from 'next'
import type React from 'react'
import './styles.css'

export const metadata = {
  description: 'The record behind Portofoliu: user accounts and market data.',
  title: 'Portofoliu — the record behind the app',
  robots: 'noindex, nofollow',
  icons: [{ rel: 'icon', type: 'image/svg+xml', url: '/favicon.svg' }],
} satisfies Metadata

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <main>{children}</main>
      </body>
    </html>
  )
}
