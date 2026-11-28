'use client'

import { useRef, useState } from 'react'
import { LogOut } from 'lucide-react'

export function SignOutButton({ compact = false }: { compact?: boolean }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)

  async function signOut() {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError('')
    try {
      const response = await fetch('/api/auth/signout', { method: 'POST' })
      if (!response.ok) throw new Error('Sign-out failed')
      window.location.replace('/auth/signin')
    } catch {
      setError('Could not sign out. Please try again.')
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return <>
    {error && <span className="auth-message error" role="alert">{error}</span>}
    <button className={compact ? 'sign-out-compact' : 'nav-item sign-out-button'} type="button" onClick={signOut} disabled={pending} aria-busy={pending}>
      <LogOut size={17} />
      <span>{pending ? 'Signing out…' : 'Sign out'}</span>
    </button>
  </>
}
