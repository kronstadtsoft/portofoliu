import { STARTER_CHECKLIST_TEMPLATES } from '@portfolio/shared'
import { phrase, t } from '../i18n/text'
import type { TemplateItem } from './checklist-items'
import { readTemplate, type TemplateDoc } from './checklist-templates'
import { asRecord, docsOf, query } from './cms-json'
import type { CmsReader } from './cms-read.server'
import { writeDoc } from './ledger-write.server'
import type { FormFailure } from './payload-errors'
import { requireRow } from './row.server'

const TEMPLATES_LIMIT = 50

const STARTER_FALLBACK = phrase('The starter templates could not be added.')

export async function listTemplates(cms: CmsReader): Promise<readonly TemplateDoc[]> {
  const body = await cms.read(
    `/api/checklist-templates?${query({
      depth: '0',
      limit: String(TEMPLATES_LIMIT),
      sort: 'name',
    })}`,
  )
  return docsOf(body).flatMap((doc) => {
    const template = readTemplate(doc)
    return template === null ? [] : [template]
  })
}

export async function getTemplate(cms: CmsReader, id: string): Promise<TemplateDoc> {
  const doc = requireRow(await cms.readMaybe(`/api/checklist-templates/${id}?depth=0`))
  const template = readTemplate(doc)
  if (template === null) {
    throw new Response(t('Not found'), { status: 404 })
  }
  return template
}

export async function templateItems(
  cms: CmsReader,
  id: number | null,
): Promise<readonly TemplateItem[] | null> {
  if (id === null) {
    return null
  }
  const doc = asRecord(await cms.readMaybe(`/api/checklist-templates/${id}?depth=0`))
  return doc === null ? null : (readTemplate(doc)?.items ?? null)
}

export async function addStarterTemplates(cms: CmsReader): Promise<FormFailure | null> {
  for (const template of STARTER_CHECKLIST_TEMPLATES) {
    const written = await writeDoc(
      cms,
      '/api/checklist-templates',
      'POST',
      { ...template, items: [...template.items] },
      { fallback: STARTER_FALLBACK },
    )
    if (!written.ok) {
      return written.failure
    }
  }
  return null
}
