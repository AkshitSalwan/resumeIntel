import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import Script from 'next/script'
import './globals.css'

export const metadata: Metadata = {
  title: 'Resume Intel — Evidence-grounded career analysis',
  description: 'Understand how your resume aligns with a role, backed by transparent evidence and reproducible analysis.',
  generator: 'v0.app',
}

export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: '#f7f8fc',
  userScalable: true,
}

const themeBootstrap = `(()=>{const root=document.documentElement;let preference='system';try{const saved=localStorage.getItem('resumeintel-theme');if(saved==='light'||saved==='dark'||saved==='system')preference=saved}catch{}const resolved=preference==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):preference;root.dataset.theme=resolved;root.dataset.themePreference=preference})();`

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" suppressHydrationWarning><body className="antialiased">
    <Script id="resumeintel-theme-bootstrap" strategy="beforeInteractive" dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
    {children}{process.env.NODE_ENV === 'production' && <Analytics />}
  </body></html>
}
