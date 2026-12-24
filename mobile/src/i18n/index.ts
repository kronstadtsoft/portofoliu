import { getLocales } from 'expo-localization'
import { useSyncExternalStore } from 'react'
import * as v from 'valibot'
import type { LocaleCode } from '@/lib/format'
import { readSecureJson, writeSecureJson } from '@/lib/storage'
import { type CountMessage, en, type Messages, ro } from './messages'

const KEY = 'portofoliu.lang'
const LangChoiceSchema = v.picklist(['system', 'en', 'ro'])
export type LangChoice = v.InferOutput<typeof LangChoiceSchema>

const DICT: Record<LocaleCode, Messages> = { en, ro }

function deviceLocale(): LocaleCode {
  try {
    const code = getLocales()[0]?.languageCode?.toLowerCase()
    return code === 'ro' ? 'ro' : 'en'
  } catch {
    return 'en'
  }
}

let choice: LangChoice = 'system'
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

export async function loadLangChoice(): Promise<void> {
  const stored = await readSecureJson(KEY, LangChoiceSchema)
  if (stored !== null && stored !== choice) {
    choice = stored
    emit()
  }
}

export function setLangChoice(next: LangChoice): void {
  choice = next
  emit()
  void writeSecureJson(KEY, next)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useLangChoice(): LangChoice {
  return useSyncExternalStore(subscribe, () => choice)
}

export function useI18n(): { readonly locale: LocaleCode; readonly t: Messages } {
  const selected = useLangChoice()
  const locale: LocaleCode = selected === 'system' ? deviceLocale() : selected
  return { locale, t: DICT[locale] }
}

/** Puts values into a message's `{name}` places. */
export function fill(message: string, values: Readonly<Record<string, string>>): string {
  return message.replace(/\{(\w+)\}/gu, (place, name: string) => values[name] ?? place)
}

/** A count with its word, which agrees with the number in Romanian. */
export function counted(message: CountMessage, count: number): string {
  const takesDe = count % 100 >= 20 || (count > 0 && count % 100 === 0)
  const text = count === 1 ? message.one : takesDe ? (message.many ?? message.other) : message.other
  return fill(text, { n: String(count) })
}
