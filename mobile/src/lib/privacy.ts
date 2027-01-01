import { useSyncExternalStore } from 'react'
import * as v from 'valibot'
import { deleteSecureKey, readSecureJson, writeSecureJson } from './storage'

export const PRIVACY_KEY = 'portofoliu.privacy'

const PrivacyPrefsSchema = v.object({
  hideAmounts: v.boolean(),
  appSwitcherShield: v.boolean(),
})

export type PrivacyPrefs = v.InferOutput<typeof PrivacyPrefsSchema>

const DEFAULT_PREFS: PrivacyPrefs = {
  hideAmounts: false,
  appSwitcherShield: false,
}

let current: PrivacyPrefs = DEFAULT_PREFS
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export async function loadPrivacyPrefs(): Promise<void> {
  const stored = await readSecureJson(PRIVACY_KEY, PrivacyPrefsSchema)
  if (stored !== null) {
    current = stored
    emit()
  }
}

export function setHideAmounts(hideAmounts: boolean): void {
  current = { ...current, hideAmounts }
  emit()
  void writeSecureJson(PRIVACY_KEY, current)
}

export function toggleHideAmounts(): boolean {
  const next = !current.hideAmounts
  setHideAmounts(next)
  return next
}

export function setAppSwitcherShield(appSwitcherShield: boolean): void {
  current = { ...current, appSwitcherShield }
  emit()
  void writeSecureJson(PRIVACY_KEY, current)
}

export async function resetPrivacyPrefs(): Promise<void> {
  current = DEFAULT_PREFS
  emit()
  await deleteSecureKey(PRIVACY_KEY)
}

export function useHideAmounts(): boolean {
  return useSyncExternalStore(subscribe, () => current.hideAmounts)
}

export function useAppSwitcherShield(): boolean {
  return useSyncExternalStore(subscribe, () => current.appSwitcherShield)
}

export const MASK = '•••••'

/** For a screen reader, which would read the dots one by one. */
export function spokenMask(text: string, words: string): string {
  return text.replaceAll(MASK, words)
}

/**
 * Masks a formatted monetary figure while optionally keeping its currency code readable,
 * so percentage shares, deltas, and allocations remain usable in public spaces.
 */
export function maskMoney(formatted: string, hidden: boolean, currency?: string): string {
  if (!hidden) {
    return formatted
  }
  if (currency && currency.trim() !== '') {
    return `${MASK}\u00A0${currency}`
  }
  return MASK
}
