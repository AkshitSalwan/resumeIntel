'use client'

import { useSyncExternalStore } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'

export type ThemePreference = 'system' | 'light' | 'dark'

const STORAGE_KEY = 'resumeintel-theme'
const listeners = new Set<() => void>()
let preferenceSnapshot: ThemePreference | undefined

function isThemePreference(value: string | null): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark'
}

function getPreference(): ThemePreference {
  if (preferenceSnapshot) return preferenceSnapshot
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    preferenceSnapshot = isThemePreference(saved) ? saved : 'system'
  } catch {
    preferenceSnapshot = 'system'
  }
  return preferenceSnapshot
}

function emitChange() {
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return
    preferenceSnapshot = isThemePreference(event.newValue) ? event.newValue : 'system'
    applyTheme(preferenceSnapshot)
    emitChange()
  }
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  const onSystemThemeChange = () => {
    if (getPreference() === 'system') applyTheme('system')
  }
  window.addEventListener('storage', onStorage)
  media.addEventListener('change', onSystemThemeChange)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
    media.removeEventListener('change', onSystemThemeChange)
  }
}

function applyTheme(preference: ThemePreference) {
  const resolvedTheme = preference === 'system'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    : preference
  document.documentElement.dataset.theme = resolvedTheme
  document.documentElement.dataset.themePreference = preference
}

export function ThemeSwitcher({ className = '' }: { className?: string }) {
  const preference = useSyncExternalStore(subscribe, getPreference, () => 'system')

  function changePreference(value: string) {
    if (!isThemePreference(value)) return
    preferenceSnapshot = value
    applyTheme(value)
    try {
      window.localStorage.setItem(STORAGE_KEY, value)
    } catch {}
    emitChange()
  }

  const Icon = preference === 'dark' ? Moon : preference === 'light' ? Sun : Monitor
  return <label className={`theme-switcher ${className}`.trim()}>
    <Icon size={16} aria-hidden="true" />
    <span className="theme-switcher-label">Theme</span>
    <select aria-label="Color theme" value={preference} onChange={(event) => changePreference(event.target.value)}>
      <option value="system">System</option>
      <option value="light">Light</option>
      <option value="dark">Dark</option>
    </select>
  </label>
}
