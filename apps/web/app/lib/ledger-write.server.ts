import { CURRENT_UPDATED_AT, EXPECTED_UPDATED_AT_HEADER } from '@portfolio/shared'
import { firstError } from './cms.server'
import { asRelationId } from './cms-docs.server'
import { asNumber, asRecord, asText } from './cms-json'
import type { CmsReader } from './cms-read.server'
import { EDITED_FROM, textOf } from './ledger-fields'
import {
  draftOf,
  type FormFailure,
  NO_FAILURE,
  readFailure,
  WRITE_FALLBACK,
} from './payload-errors'

const CONFLICT = 409

export interface WriteResult {
  readonly ok: boolean
  readonly id: number | null
  readonly owner?: number | null
  readonly failure: FormFailure
  /** Set when the save was refused because the row changed after the form was opened. */
  readonly current: string | null
}

async function writtenIdsOf(
  response: Response,
): Promise<{ readonly id: number | null; readonly owner: number | null }> {
  try {
    const body = asRecord(await response.json())
    const doc = asRecord(body?.['doc'])
    return {
      id: asNumber(doc?.['id']) ?? asNumber(body?.['id']),
      owner: asRelationId(doc?.['owner']) ?? asRelationId(body?.['owner']),
    }
  } catch {
    return { id: null, owner: null }
  }
}

async function currentOf(response: Response): Promise<string | null> {
  return asText((await firstError(response)).data?.[CURRENT_UPDATED_AT])
}

/** What an editor tells the member when the row changed in another tab after they opened it. */
const STALE_DRAFT =
  'This was saved somewhere else, perhaps in another tab, after you opened it, so your ' +
  'changes were not saved. They are still in the form below. Save again to replace the ' +
  'newer version with them, or cancel to keep the newer version.'

export interface WriteOptions {
  /** The message for a refusal the CMS gave no reason for. */
  readonly fallback?: string
  /** The `updatedAt` the form was opened on; a save over a newer row is refused. */
  readonly editedFrom?: string
}

export async function writeDoc(
  cms: CmsReader,
  path: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  body?: Record<string, unknown>,
  { fallback = WRITE_FALLBACK, editedFrom = '' }: WriteOptions = {},
): Promise<WriteResult> {
  const headers = new Headers()
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json')
  }
  if (editedFrom !== '') {
    headers.set(EXPECTED_UPDATED_AT_HEADER, editedFrom)
  }
  const init: RequestInit = {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }
  const response = await cms.fetch(path, init)
  if (response.status === CONFLICT) {
    const current = await currentOf(response.clone())
    if (current !== null) {
      return { ok: false, id: null, failure: { message: STALE_DRAFT, fields: {} }, current }
    }
  }
  if (!response.ok) {
    const failure = await readFailure(response, fallback)
    return { ok: false, id: null, failure, current: null }
  }
  const { id, owner } = await writtenIdsOf(response)
  return { ok: true, id, owner, failure: NO_FAILURE, current: null }
}

/** An editor's save: refused by the CMS if the row was saved again after the form was opened. */
export function saveEdited(
  cms: CmsReader,
  path: string,
  body: Record<string, unknown>,
  form: FormData,
): Promise<WriteResult> {
  return writeDoc(cms, path, 'PATCH', body, { editedFrom: textOf(form, EDITED_FROM) })
}

/**
 * The draft an editor shows after a refused save. After a stale refusal it carries the row's
 * current stamp, so saving again replaces the newer version on purpose rather than by accident.
 */
export function draftAfter(
  form: FormData,
  result: { readonly ok: boolean; readonly current?: string | null },
): Record<string, string> {
  const draft = draftOf(form)
  return result.current === undefined || result.current === null
    ? draft
    : { ...draft, [EDITED_FROM]: result.current }
}
