import { useSyncExternalStore } from 'react'
import { Appearance } from 'react-native'
import * as v from 'valibot'
import { readSecureJson, writeSecureJson } from './storage'

const KEY = 'portofoliu.theme'
const ThemeChoiceSchema = v.picklist(['system', 'light', 'dark'])

export type ThemeChoice = v.InferOutput<typeof ThemeChoiceSchema>

let current: ThemeChoice = 'system'
let loaded = false
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

function apply(choice: ThemeChoice) {
  current = choice
  Appearance.setColorScheme(choice === 'system' ? 'unspecified' : choice)
  emit()
}

export async function loadThemeChoice(): Promise<void> {
  const stored = await readSecureJson(KEY, ThemeChoiceSchema)
  loaded = true
  if (stored !== null && stored !== current) {
    apply(stored)
  } else {
    emit()
  }
}

export function setThemeChoice(choice: ThemeChoice): void {
  apply(choice)
  void writeSecureJson(KEY, choice)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(subscribe, () => current)
}

export function useThemeLoaded(): boolean {
  return useSyncExternalStore(subscribe, () => loaded)
}
