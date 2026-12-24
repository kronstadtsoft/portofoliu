import { asArray, asRecord, asText } from './cms-json'

const GENERIC_MESSAGE = /^the following field/i

const FORBIDDEN = 403

export const PAYLOAD_NOT_ALLOWED = 'You are not allowed to perform this action.'

export const WRITE_FALLBACK = 'That change was not saved. Try again in a moment.'

export const REFUSAL_FALLBACK =
  'That change was refused. You are not allowed to make it, so trying again will not help.'

export function isRefusal(response: Response): boolean {
  return response.status === FORBIDDEN
}

export type FieldErrors = Readonly<Partial<Record<string, string>>>

export interface FormFailure {
  /** The first refusal by name, for a reader that has its own words for it. */
  readonly code?: string
  readonly message: string | null
  readonly fields: FieldErrors
}

export const NO_FAILURE: FormFailure = { message: null, fields: {} }

function pathOf(entry: Record<string, unknown>): string | null {
  return asText(entry['path']) ?? asText(entry['field'])
}

function collectFields(data: unknown): Record<string, string> {
  const fields: Record<string, string> = {}
  for (const entry of asArray(asRecord(data)?.['errors'])) {
    const record = asRecord(entry)
    const path = record === null ? null : pathOf(record)
    const message = record === null ? null : asText(record['message'])
    if (path !== null && message !== null && fields[path] === undefined) {
      fields[path] = message
    }
  }
  return fields
}

export function payloadErrors(body: unknown, fallback: string): FormFailure {
  const first = asRecord(asArray(asRecord(body)?.['errors'])[0])
  if (first === null) {
    return { message: fallback, fields: {} }
  }
  const fields = collectFields(first['data'])
  const message = asText(first['message'])
  if (Object.keys(fields).length > 0) {
    const code = asText(asRecord(asArray(asRecord(first['data'])?.['errors'])[0])?.['code'])
    return { ...(code === null ? {} : { code }), message: null, fields }
  }
  const generic =
    message === null || GENERIC_MESSAGE.test(message) || message === PAYLOAD_NOT_ALLOWED
  return { message: generic ? fallback : message, fields: {} }
}

export async function readFailure(response: Response, fallback: string): Promise<FormFailure> {
  const resolvedFallback =
    isRefusal(response) && fallback === WRITE_FALLBACK ? REFUSAL_FALLBACK : fallback
  try {
    return payloadErrors(await response.json(), resolvedFallback)
  } catch {
    return { message: resolvedFallback, fields: {} }
  }
}

/**
 * Every message a refused save carries: the general one first, then one per field. A form shows
 * all of them above its fields, so a refusal about a field the form does not render, or renders
 * out of sight, is never silent.
 */
export function failureLines(failure: FormFailure): readonly string[] {
  const lines = failure.message === null ? [] : [failure.message]
  for (const message of Object.values(failure.fields)) {
    if (message !== undefined && !lines.includes(message)) {
      lines.push(message)
    }
  }
  return lines
}

/** The same, as one sentence for the places that have room for only one line. */
export function failureText(failure: FormFailure, fallback: string): string {
  const lines = failureLines(failure)
  return lines.length === 0 ? fallback : lines.join(' ')
}

export function draftOf(form: FormData): Readonly<Record<string, string>> {
  const draft: Record<string, string> = {}
  for (const [key, value] of form.entries()) {
    if (typeof value === 'string') {
      draft[key] = value
    }
  }
  return draft
}
