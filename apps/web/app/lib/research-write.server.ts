import { ARTIFACT_TYPES, type ArtifactType } from '@portfolio/shared'
import type { ResearchTag } from '../components/research-ui'
import { phrase, said, t } from '../i18n/text'
import { type ChecklistItemRow, checklistItemsFor, checklistRowsOf } from './checklist-items'
import { templateItems } from './checklist-templates.server'
import { firstError } from './cms.server'
import { asArray, asRecord, asText } from './cms-json'
import type { CmsReader } from './cms-read.server'
import { dayToIso, decimalOf, textOf } from './ledger-fields'
import { writeDoc } from './ledger-write.server'
import {
  type FormFailure,
  failureText,
  isRefusal,
  REFUSAL_FALLBACK,
  readFailure,
} from './payload-errors'
import { chosenTemplateId, existingUpdates, newTagNames, tagIdsOf } from './research-fields'
import { readScenarios, SEED_SCENARIOS } from './research-scenarios'
import { requireRow, requireRowId } from './row.server'

const TAG_FALLBACK = phrase('That tag could not be created.')

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024

const MULTIPART_ALLOWANCE = 64 * 1024

export const OVERSIZE = phrase('That file is too large. Files up to 25 MB.')

const BAD_REQUEST = 400

const TOO_LARGE = 413

const BAD_GATEWAY = 502

const INTERNAL_ERROR = 500

const FORBIDDEN = 403

const MIN_YEAR = 1900

const MAX_YEAR = 2200

export interface TagResolution {
  readonly ids: readonly number[]
  readonly failure: FormFailure | null
}

export async function resolveTags(
  cms: CmsReader,
  form: FormData,
  known: readonly ResearchTag[],
): Promise<TagResolution> {
  const ids = [...tagIdsOf(form)]
  const byName = new Map(known.map((tag) => [tag.name.toLowerCase(), tag.id]))

  for (const name of newTagNames(form)) {
    const existing = byName.get(name.toLowerCase())
    if (existing === undefined) {
      const created = await writeDoc(cms, '/api/tags', 'POST', { name }, { fallback: TAG_FALLBACK })
      if (!created.ok) {
        const detail = created.failure.fields['name']
        return {
          ids,
          failure: {
            message: created.failure.message,
            fields: detail === undefined ? {} : { newTag: detail },
          },
        }
      }
      if (created.id !== null) {
        ids.push(created.id)
        byName.set(name.toLowerCase(), created.id)
      }
    } else if (!ids.includes(existing)) {
      ids.push(existing)
    }
  }

  return { ids, failure: null }
}

export interface ChecklistResolution {
  readonly template: number | null
  readonly items: readonly ChecklistItemRow[]
}

export async function resolveChecklist(
  cms: CmsReader,
  form: FormData,
  attached: number | null,
): Promise<ChecklistResolution> {
  const template = chosenTemplateId(form)
  const copying =
    template === null || template === attached ? null : await templateItems(cms, template)
  return { template, items: checklistItemsFor(checklistRowsOf(form), copying) }
}

export const LOG_ATTEMPTS = 3

const LOG_REFUSED = phrase('That update was not saved.')

const LOG_CONTESTED = phrase(
  'That update was not saved, because the note kept changing at the same time. Add it again.',
)

// The list is written back whole, so it only goes over the version it was read from. An entry
// added in another tab meanwhile is picked up by reading again.
async function appendUpdate(
  cms: CmsReader,
  id: string,
  update: Record<string, unknown>,
  attempts: number,
): Promise<string | null> {
  const path = `/api/research/${id}`
  const doc = requireRow(await cms.readMaybe(`${path}?depth=0`))
  const updates = [...existingUpdates(doc), update]
  const stamp = asText(doc['updatedAt']) ?? ''
  const saved = await writeDoc(
    cms,
    path,
    'PATCH',
    { updates },
    {
      fallback: LOG_REFUSED,
      editedFrom: stamp,
    },
  )
  if (saved.ok) {
    return null
  }
  if (saved.current === null) {
    return failureText(saved.failure, LOG_REFUSED)
  }
  return attempts > 1 ? appendUpdate(cms, id, update, attempts - 1) : LOG_CONTESTED
}

export async function logUpdate(
  cms: CmsReader,
  id: string,
  form: FormData,
): Promise<string | null> {
  const note = textOf(form, 'note')
  if (note === '') {
    return t('Write the update before adding it.')
  }
  const date = dayToIso(textOf(form, 'date'))
  if (date === null) {
    return t('Pick the day this update belongs to.')
  }
  const price = decimalOf(form, 'priceAtUpdate')
  if (price.kind === 'invalid') {
    return t('Price at the time: {reason}', { reason: said(price.reason) })
  }
  const update = { date, note, priceAtUpdate: price.kind === 'number' ? price.value : null }
  return await appendUpdate(cms, id, update, LOG_ATTEMPTS)
}

export async function seedScenarios(cms: CmsReader, id: string): Promise<string | null> {
  const doc = requireRow(await cms.readMaybe(`/api/research/${id}?depth=0`))
  if (readScenarios(doc['scenarios']).length > 0) {
    return null
  }
  const saved = await writeDoc(cms, `/api/research/${id}`, 'PATCH', {
    scenarios: SEED_SCENARIOS.map((row) => ({ ...row, name: said(row.name) })),
  })
  return saved.ok ? null : failureText(saved.failure, t('Those scenarios were not saved.'))
}

export function oversizeRequest(request: Request): boolean {
  const header = request.headers.get('Content-Length')
  if (header === null) {
    return false
  }
  const length = Number(header)
  return Number.isInteger(length) && length > MAX_UPLOAD_BYTES + MULTIPART_ALLOWANCE
}

async function cmsErrorMessage(response: Response): Promise<string> {
  const fallback = t('That upload was not saved.')
  const outer = await firstError(response)
  if (!outer.parsed) {
    return fallback
  }
  const inner = asRecord(asArray(outer.data?.['errors'])[0])
  return asText(inner?.['message']) ?? asText(outer.message) ?? fallback
}

export interface UploadRefusal {
  readonly message: string
  readonly status: number
}

function checkedYear(form: FormData): number | null | 'bad' {
  const raw = textOf(form, 'year')
  if (raw === '') {
    return null
  }
  const year = Number(raw)
  return Number.isInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR ? year : 'bad'
}

const ARTIFACT_KEPT = phrase('The document could not be deleted just now. Nothing was changed.')

export async function removeArtifact(cms: CmsReader, form: FormData): Promise<string | null> {
  const id = requireRowId(textOf(form, 'artifactId'))
  const removed = await writeDoc(cms, `/api/artifacts/${id}`, 'DELETE', undefined, {
    fallback: ARTIFACT_KEPT,
  })
  return removed.ok ? null : failureText(removed.failure, ARTIFACT_KEPT)
}

export async function attachArtifact(
  cms: CmsReader,
  id: string,
  form: FormData,
): Promise<UploadRefusal | null> {
  const file = form.get('file')
  if (!(file instanceof File) || file.size === 0) {
    return { message: t('Choose a file to attach.'), status: BAD_REQUEST }
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return { message: OVERSIZE, status: TOO_LARGE }
  }
  const type = textOf(form, 'type')
  if (!ARTIFACT_TYPES.includes(type as ArtifactType)) {
    return { message: t('Pick a document type.'), status: BAD_REQUEST }
  }
  const year = checkedYear(form)
  if (year === 'bad') {
    return { message: t('The year must sit between 1900 and 2200.'), status: BAD_REQUEST }
  }

  const fields: Record<string, unknown> = { type, research: Number(id) }
  if (year !== null) {
    fields['year'] = year
  }
  const notes = textOf(form, 'notes')
  if (notes !== '') {
    fields['notes'] = notes
  }
  const upload = new FormData()
  upload.append('file', file, file.name)
  upload.append('_payload', JSON.stringify(fields))

  const response = await cms.fetch('/api/artifacts', { method: 'POST', body: upload })
  if (response.ok) {
    return null
  }
  if (isRefusal(response)) {
    const failure = await readFailure(response, REFUSAL_FALLBACK)
    return { message: failureText(failure, REFUSAL_FALLBACK), status: FORBIDDEN }
  }
  const status = response.status < INTERNAL_ERROR ? response.status : BAD_GATEWAY
  return { message: await cmsErrorMessage(response), status }
}
