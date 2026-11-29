'use client'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useRef, useState, type FormEvent } from 'react'
import { CheckCircle2, Eye, EyeOff } from 'lucide-react'
import { ThemeSwitcher } from '@/components/theme-switcher'
import { createSupabaseBrowserClient } from '@/lib/supabase/browser'
import { authErrorMessage, getPasswordLengthStrength, isExistingAccountError, safeReturnPath, validateCredentials, validateEmail, validatePassword, validatePasswordConfirmation } from '@/lib/auth-validation'

type AuthMode = 'signin' | 'signup'

export function AuthForm({ mode }: { mode: AuthMode }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [existingAccountError, setExistingAccountError] = useState(false)
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(false)
  const [emailTouched, setEmailTouched] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmation, setShowConfirmation] = useState(false)
  const inFlight = useRef(false)
  const isSignUp = mode === 'signup'
  const returnPath = safeReturnPath(searchParams.get('next'))
  const emailError = emailTouched ? validateEmail(email) : null
  const passwordStrength = getPasswordLengthStrength(password)
  const confirmationMismatch = confirmation.length > 0 && password !== confirmation

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (inFlight.current) return
    setError('')
    setExistingAccountError(false)
    setNotice('')
    const validationError = validateCredentials(email, password) ?? (isSignUp ? validatePasswordConfirmation(password, confirmation) : null)
    if (validationError) {
      setError(validationError)
      return
    }
    inFlight.current = true
    setPending(true)
    try {
      const supabase = createSupabaseBrowserClient()
      const result = isSignUp
        ? await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: `${window.location.origin}/auth/signin` } })
        : await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (result.error) {
        const existingAccount = isSignUp && isExistingAccountError(result.error)
        setExistingAccountError(existingAccount)
        setError(authErrorMessage(result.error, mode))
        return
      }
      if (isSignUp && result.data.user?.identities?.length === 0) {
        setExistingAccountError(true)
        setError(authErrorMessage({ code: 'user_already_exists' }, mode))
        return
      }
      if (isSignUp && !result.data.session) {
        if (!result.data.user) {
          setError('We could not confirm your account was created. Please try again.')
          return
        }
        setNotice('Account created. Check your email to confirm your address before signing in.')
        return
      }
      router.replace(returnPath)
      router.refresh()
    } catch {
      setError('Authentication is temporarily unavailable. Please try again.')
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return (
    <main className="auth-shell">
      <ThemeSwitcher />
      <div className="auth-layout">
        <section className="auth-story" aria-labelledby="auth-story-title">
          <div className="brand"><div className="brand-mark" aria-hidden="true"><CheckCircle2 size={16} /></div><span>resume<span className="brand-accent">intel</span></span></div>
          <p className="auth-story-kicker">EVIDENCE-GROUNDED CAREER INTELLIGENCE</p>
          <h2 id="auth-story-title">{isSignUp ? 'Make your next move with clarity.' : 'Your career workspace, ready when you are.'}</h2>
          <p className="auth-story-copy">Compare your resume with real role requirements, understand the evidence behind every result, and keep your career research in one private workspace.</p>
          <ul className="auth-story-points">
            <li><CheckCircle2 size={16} />Transparent, reproducible resume analysis</li>
            <li><CheckCircle2 size={16} />Private resume files and saved comparisons</li>
            <li><CheckCircle2 size={16} />Historical skills data clearly separated from recommendations</li>
          </ul>
          <p className="auth-story-foot"><CheckCircle2 size={14} /> Your account keeps your work private and in one place.</p>
        </section>
        <section className="auth-card" aria-labelledby="auth-title">
        <div className="brand auth-brand"><div className="brand-mark" aria-hidden="true">✦</div><span>resume<span className="brand-accent">intel</span></span></div>
        <p className="eyebrow">{isSignUp ? 'CREATE YOUR WORKSPACE' : 'WELCOME BACK'}</p>
        <h1 id="auth-title">{isSignUp ? 'Build your evidence-grounded workspace.' : 'Sign in to your workspace.'}</h1>
        <p className="auth-subtitle">{isSignUp ? 'Save private resume analyses and return to them anytime.' : 'Review your saved resume-to-role comparisons securely.'}</p>
        <form method="POST" onSubmit={submit} noValidate>
          <label className="field-label" htmlFor="email">
            Email address
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              onBlur={() => setEmailTouched(true)}
              aria-invalid={Boolean(emailError)}
              aria-describedby={emailError ? 'email-feedback' : undefined}
            />
            {emailError && <span id="email-feedback" className="auth-field-error">{emailError}</span>}
          </label>
          <label className="field-label" htmlFor="password">
            Password
            <span className="auth-password-field">
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={isSignUp ? 'new-password' : 'current-password'}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                aria-invalid={isSignUp && Boolean(password && validatePassword(password))}
                aria-describedby={isSignUp ? 'password-requirement password-strength' : undefined}
              />
              <button
                className="auth-visibility-toggle"
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((visible) => !visible)}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </span>
            {isSignUp && <>
              <span className="auth-password-requirement" id="password-requirement">Use at least 8 characters. ResumeIntel does not enforce additional complexity rules in this form.</span>
              <span className={`auth-password-strength level-${passwordStrength.level}`} id="password-strength" aria-live="polite">
                <span className="auth-strength-track" aria-hidden="true"><i /><i /><i /></span>
                Password length: {password ? passwordStrength.label : 'Not entered'}
              </span>
            </>}
          </label>
          {isSignUp && <label className="field-label" htmlFor="confirm-password">
            Confirm password
            <span className="auth-password-field">
              <input
                id="confirm-password"
                name="confirm-password"
                type={showConfirmation ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                aria-invalid={confirmationMismatch}
                aria-describedby="confirmation-feedback"
              />
              <button
                className="auth-visibility-toggle"
                type="button"
                aria-label={showConfirmation ? 'Hide confirmation password' : 'Show confirmation password'}
                aria-pressed={showConfirmation}
                onClick={() => setShowConfirmation((visible) => !visible)}
              >
                {showConfirmation ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </span>
            <span
              className={`auth-confirmation-feedback ${confirmationMismatch ? 'mismatch' : confirmation ? 'match' : ''}`}
              id="confirmation-feedback"
              aria-live="polite"
            >
              {confirmationMismatch
                ? 'Passwords do not match.'
                : confirmation
                  ? <><CheckCircle2 size={14} /> Passwords match.</>
                  : 'Re-enter your password to confirm.'}
            </span>
          </label>}
          {error && <p className="auth-message error" role="alert">
            {error}
            {existingAccountError && <> <Link href="/auth/signin">Sign in</Link></>}
          </p>}
          {notice && <p className="auth-message notice" role="status">{notice}</p>}
          <button className="primary-button full" type="submit" disabled={pending} aria-busy={pending}>
            {pending ? 'Please wait…' : isSignUp ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <p className="auth-switch">
          {isSignUp ? 'Already have an account?' : 'New to resumeintel?'}{' '}
          <Link href={isSignUp ? `/auth/signin${returnPath !== '/' ? `?next=${encodeURIComponent(returnPath)}` : ''}` : `/auth/signup${returnPath !== '/' ? `?next=${encodeURIComponent(returnPath)}` : ''}`}>
            {isSignUp ? 'Sign in' : 'Create an account'}
          </Link>
        </p>
        </section>
      </div>
    </main>
  )
}
