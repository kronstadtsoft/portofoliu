import { asNumber, asRecord } from './cms-json'
import type { CmsReader } from './cms-read.server'
import { type FormFailure, NO_FAILURE, readFailure, WRITE_FALLBACK } from './payload-errors'

export interface WriteResult {
  readonly ok: boolean
  readonly id: number | null
  readonly failure: FormFailure
}

async function idOf(response: Response): Promise<number | null> {
  try {
    const body = asRecord(await response.json())
    return asNumber(asRecord(body?.['doc'])?.['id']) ?? asNumber(body?.['id'])
  } catch {
    return null
  }
}

export async function writeDoc(
  cms: CmsReader,
  path: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  body?: Record<string, unknown>,
  fallback: string = WRITE_FALLBACK,
): Promise<WriteResult> {
  const init: RequestInit =
    body === undefined
      ? { method }
      : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  const response = await cms.fetch(path, init)
  if (!response.ok) {
    return { ok: false, id: null, failure: await readFailure(response, fallback) }
  }
  return { ok: true, id: await idOf(response), failure: NO_FAILURE }
}
