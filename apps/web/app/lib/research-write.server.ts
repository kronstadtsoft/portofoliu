import { ARTIFACT_TYPES, type ArtifactType } from '@portfolio/shared'
import { type ResearchTag, UPLOAD_CAP } from '../components/research-ui'
import { type ChecklistItemRow, checklistItemsFor, checklistRowsOf } from './checklist-items'
import { templateItems } from './checklist-templates.server'
import { asRecord, asText } from './cms-json'
import type { CmsReader } from './cms-read.server'
import { dayToIso, numberOf, textOf } from './ledger-fields'
import { writeDoc } from './ledger-write.server'
import { type FormFailure, isRefusal, REFUSAL_FALLBACK, readFailure } from './payload-errors'
import { chosenTemplateId, existingUpdates, newTagNames, tagIdsOf } from './research-fields'
import { readScenarios, SEED_SCENARIOS } from './research-scenarios'
import { requireRow } from './row.server'

const TAG_FALLBACK = 'That tag could not be created.'

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024

const MULTIPART_ALLOWANCE = 64 * 1024

export const OVERSIZE = `That file is too large. ${UPLOAD_CAP}`

const BAD_REQUEST = 400

const TOO_LARGE = 413

const BAD_GATEWAY = 502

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
      const created = await writeDoc(cms, '/api/tags', 'POST', { name }, TAG_FALLBACK)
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

export async function logUpdate(
  cms: CmsReader,
  id: string,
  form: FormData,
): Promise<string | null> {
  const note = textOf(form, 'note')
  if (note === '') {
    return 'Write the update before adding it.'
  }
  const date = dayToIso(textOf(form, 'date'))
  if (date === null) {
    return 'Pick the day this update belongs to.'
  }
  const doc = requireRow(await cms.readMaybe(`/api/research/${id}?depth=0`))
  const updates = [
    ...existingUpdates(doc),
    { date, note, priceAtUpdate: numberOf(form, 'priceAtUpdate') },
  ]
  const saved = await writeDoc(cms, `/api/research/${id}`, 'PATCH', { updates })
  return saved.ok ? null : (saved.failure.message ?? 'That update was not saved.')
}

export async function seedScenarios(cms: CmsReader, id: string): Promise<string | null> {
  const doc = requireRow(await cms.readMaybe(`/api/research/${id}?depth=0`))
  if (readScenarios(doc['scenarios']).length > 0) {
    return null
  }
  const saved = await writeDoc(cms, `/api/research/${id}`, 'PATCH', {
    scenarios: [...SEED_SCENARIOS],
  })
  return saved.ok ? null : (saved.failure.message ?? 'Those scenarios were not saved.')
}

export function oversizeRequest(request: Request): boolean {
  const header = request.headers.get('Content-Length')
  if (header === null) {
    return false
  }
  const length = Number(header)
  return Number.isInteger(length) && length > MAX_UPLOAD_BYTES + MULTIPART_ALLOWANCE
}

function firstError(value: unknown): Record<string, unknown> | null {
  const errors = asRecord(value)?.['errors']
  return Array.isArray(errors) ? asRecord(errors[0]) : null
}

async function cmsErrorMessage(response: Response): Promise<string> {
  const fallback = 'That upload was not saved.'
  try {
    const outer = firstError(await response.json())
    if (outer === null) {
      return fallback
    }
    const inner = firstError(outer['data'])
    return asText(inner?.['message']) ?? asText(outer['message']) ?? fallback
  } catch {
    return fallback
  }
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

export async function attachArtifact(
  cms: CmsReader,
  id: string,
  form: FormData,
): Promise<UploadRefusal | null> {
  const file = form.get('file')
  if (!(file instanceof File) || file.size === 0) {
    return { message: 'Choose a file to attach.', status: BAD_REQUEST }
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return { message: OVERSIZE, status: TOO_LARGE }
  }
  const type = textOf(form, 'type')
  if (!ARTIFACT_TYPES.includes(type as ArtifactType)) {
    return { message: 'Pick a document type.', status: BAD_REQUEST }
  }
  const year = checkedYear(form)
  if (year === 'bad') {
    return { message: 'The year must sit between 1900 and 2200.', status: BAD_REQUEST }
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
    return { message: failure.message ?? REFUSAL_FALLBACK, status: FORBIDDEN }
  }
  return { message: await cmsErrorMessage(response), status: BAD_GATEWAY }
}
