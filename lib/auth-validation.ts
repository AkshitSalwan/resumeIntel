export const MIN_PASSWORD_LENGTH = 8

export function getPasswordLengthStrength(value: string) {
  if (value.length < MIN_PASSWORD_LENGTH) return { level: 0, label: 'Below minimum' }
  if (value.length < 12) return { level: 1, label: 'Minimum met' }
  return { level: 2, label: 'Long passphrase' }
}

export function validateEmail(value: string) {
  const email = value.trim()
  if (!email) return 'Email address is required.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a valid email address.'
  return null
}

export function validatePassword(value: string) {
  if (!value) return 'Password is required.'
  if (value.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
  return null
}

export function validateCredentials(email: string, password: string) {
  return validateEmail(email) ?? validatePassword(password)
}

export function validatePasswordConfirmation(password: string, confirmation: string) {
  return password === confirmation ? null : 'Passwords do not match.'
}

type AuthErrorDetails = { status?: number; code?: string; name?: string } | null

export function isExistingAccountError(error: AuthErrorDetails) {
  return error?.code === 'user_already_exists'
    || error?.code === 'email_exists'
    || error?.code === 'email_already_exists'
}

export function authErrorMessage(error: AuthErrorDetails, mode: 'signin' | 'signup') {
  if (mode === 'signup' && isExistingAccountError(error)) {
    return 'An account with this email already exists. Please sign in instead.'
  }
  if (error?.status === 429 || ['over_email_send_rate_limit', 'over_request_rate_limit', 'too_many_requests'].includes(error?.code ?? '')) {
    return 'Too many authentication attempts were made. Please wait a few minutes before trying again.'
  }
  if (error?.name === 'AuthRetryableFetchError' || error?.code === 'network_error') {
    return 'Could not reach the authentication service. Check your connection and try again.'
  }
  if (mode === 'signup') {
    if (['email_address_invalid', 'invalid_email'].includes(error?.code ?? '')) {
      return 'Enter a valid email address.'
    }
    if (error?.code === 'weak_password') {
      return 'Choose a stronger password and try again.'
    }
    if (['signup_disabled', 'email_provider_disabled'].includes(error?.code ?? '')) {
      return 'Account creation is currently unavailable. Please try again later or sign in.'
    }
  }
  if (mode === 'signin' && error?.code === 'email_not_confirmed') {
    return 'Please verify your email address before signing in.'
  }
  return mode === 'signup'
    ? 'We could not create your account. Check your details and try again.'
    : 'Sign-in failed. Check your email and password and try again.'
}

export function safeReturnPath(value: string | null | undefined, fallback = '/') {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\') || value.includes('\n') || value.includes('\r')) return fallback
  return value
}
