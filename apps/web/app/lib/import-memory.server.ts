import {
  type ImportMemory,
  type LearntImport,
  learnImport,
  readImportMemory,
} from '@portfolio/shared'
import { asNumber, asRecord } from './cms-json'
import type { CmsReader } from './cms-read.server'
import { writeDoc } from './ledger-write.server'
import { log } from './log.server'

export interface KeptMemory {
  /** The settings row it is kept in. */
  readonly id: number | null
  readonly memory: ImportMemory
}

export async function readKeptMemory(cms: CmsReader): Promise<KeptMemory> {
  const settings = asRecord(await cms.read('/api/user-settings/mine'))
  return {
    id: asNumber(settings?.['id']),
    memory: readImportMemory(settings?.['importMemory']),
  }
}

/** Runs after a save. The rows are in the ledger by then, so a failure here only costs the help. */
export async function keepLearnt(
  cms: CmsReader,
  { id, memory }: KeptMemory,
  learnt: LearntImport,
): Promise<void> {
  const next = learnImport(memory, learnt)
  if (id === null || next === null) {
    return
  }
  try {
    const { ok } = await writeDoc(cms, `/api/user-settings/${id}`, 'PATCH', { importMemory: next })
    if (!ok) {
      log('warn', 'what an import taught was refused', {})
    }
  } catch (error) {
    log('warn', 'what an import taught could not be kept', { error: String(error) })
  }
}
