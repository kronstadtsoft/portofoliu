import type { McpServer } from '@modelcontextprotocol/server'
import { MAX_RESEARCH_CHECKLIST_ITEMS, MAX_RESEARCH_UPDATES } from '@portfolio/shared'
import { z } from 'zod'
import type { KeyedCms } from '../cms'
import { asRecord, asText, dayOf, rowsOf, startOfDay } from '../json'
import { answering, BadInput, WRITING } from '../shape'
import { writeTool } from './metadata'
import { writeOutput } from './outputs'
import { MAX_AMOUNT, MAX_NAME_LENGTH, MAX_NOTE_LENGTH, recordId } from './values'
import { updated } from './writing'

type Row = Record<string, unknown>

const storedNote = async (cms: KeyedCms, id: number): Promise<Row> => {
  const note = asRecord(await cms.read(`/api/research/${id}?depth=0`))

  if (note === null) {
    throw new BadInput(`No research note ${id} exists in this ledger. Read list_research.`)
  }

  return note
}

// Both lists are stored and written back whole, so a save only goes over the version it was read
// from; otherwise an entry added on the website in between would be lost.
const saveOver = (cms: KeyedCms, note: Row, id: number, fields: Row): Promise<Row | null> => {
  const stamp = asText(note['updatedAt'])

  if (stamp === null) {
    throw new BadInput(`Nothing was saved: research note ${id} could not be read back to check it.`)
  }

  return updated(cms, `/api/research/${id}`, fields, stamp)
}

const saved = (id: number, note: Row, operation: 'already-created' | 'updated', extra: Row) => ({
  saved: true,
  operation,
  collection: 'research',
  doc: { id, company: asText(note['company']), ...extra },
})

interface LogEntry {
  readonly id: number
  readonly note: string
  readonly date: string
  readonly priceAtUpdate?: number | undefined
}

const logUpdate = async (cms: KeyedCms, { id, note, date, priceAtUpdate }: LogEntry) => {
  const stored = await storedNote(cms, id)
  const updates = rowsOf(stored['updates'])
  const same = updates.find(
    (entry) => dayOf(entry['date']) === date && asText(entry['note']) === note,
  )

  if (
    same !== undefined &&
    (priceAtUpdate === undefined || priceAtUpdate === same['priceAtUpdate'])
  ) {
    return saved(id, stored, 'already-created', { updateCount: updates.length })
  }

  if (same === undefined && updates.length >= MAX_RESEARCH_UPDATES) {
    throw new BadInput(
      `Nothing was saved: this note already holds ${MAX_RESEARCH_UPDATES} updates, the most ` +
        'one note keeps.',
    )
  }

  const next =
    same === undefined
      ? [...updates, { date: startOfDay(date), note, priceAtUpdate: priceAtUpdate ?? null }]
      : updates.map((entry) => (entry === same ? { ...entry, priceAtUpdate } : entry))

  await saveOver(cms, stored, id, { updates: next })

  return saved(id, stored, 'updated', { updateCount: next.length })
}

interface ChecklistChange {
  readonly key: string
  readonly checked?: boolean | undefined
  readonly note?: string | undefined
}

const answerChecklist = async (cms: KeyedCms, id: number, changes: readonly ChecklistChange[]) => {
  const stored = await storedNote(cms, id)
  const items = rowsOf(stored['checklistItems'])
  const byKey = new Map(changes.map((change) => [change.key, change]))
  const known = new Set(items.map((item) => item['key']))
  const unknown = [...byKey.keys()].filter((key) => !known.has(key))

  if (byKey.size !== changes.length) {
    throw new BadInput('Nothing was saved: the same checklist key was given more than once.')
  }

  if (unknown.length > 0) {
    throw new BadInput(
      `Nothing was saved: this note has no checklist item ${unknown.join(', ')}. Read the keys ` +
        'with get_research_note. A checklist is attached on the website.',
    )
  }

  const next = items.map((item) => {
    const change = byKey.get(asText(item['key']) ?? '')

    return {
      ...item,
      checked: change?.checked ?? item['checked'],
      note: change?.note ?? item['note'],
    }
  })
  const answered = {
    checkedCount: next.filter(({ checked }) => checked === true).length,
    itemCount: next.length,
  }

  // A save that changes nothing would still push an older version out of the note's history.
  const changed = items.some((item) => {
    const { checked = item['checked'], note = item['note'] } =
      byKey.get(asText(item['key']) ?? '') ?? {}

    return checked !== item['checked'] || note !== item['note']
  })

  if (changed) {
    await saveOver(cms, stored, id, { checklistItems: next })
  }

  return saved(id, stored, 'updated', answered)
}

const registerResearchLogTools = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'log_research_update',
    {
      ...writeTool('Add a dated update to a research note', false),
      description:
        'Add one dated entry to the running log of a research note, such as what a results day ' +
        'changed or why the member decided to buy, hold or sell. It adds to the log and ' +
        'replaces nothing. Record what the member said, not your own view. Sending the same ' +
        'text for the same day again adds nothing and only sets the price if you give a ' +
        'different one, so a retry is safe. No trade occurs.',
      outputSchema: writeOutput,
      inputSchema: z.strictObject({
        id: recordId.describe('Research note id from list_research.'),
        note: z.string().trim().min(1).max(MAX_NOTE_LENGTH).describe('What happened, and why.'),
        date: z.iso.date().describe('Day it belongs to for the member, YYYY-MM-DD.'),
        priceAtUpdate: z
          .number()
          .min(0)
          .max(MAX_AMOUNT)
          .optional()
          .describe('Price of one share that day, in the quote currency, if the member gave one.'),
      }),
    },
    async (entry) => answering(() => logUpdate(cms, entry), WRITING),
  )

  server.registerTool(
    'answer_checklist',
    {
      ...writeTool('Answer a research checklist', false),
      description:
        'Tick or clear items on the checklist attached to a research note, with the evidence. ' +
        'Read the item keys with get_research_note. Items you leave out keep their answers. ' +
        'Tick an item only on what the member tells you or evidence they accept.',
      outputSchema: writeOutput,
      inputSchema: z.strictObject({
        id: recordId.describe('Research note id from list_research.'),
        items: z
          .array(
            z.strictObject({
              key: z
                .string()
                .min(1)
                .max(MAX_NAME_LENGTH)
                .describe('Checklist item key from get_research_note.'),
              checked: z.boolean().optional().describe('True ticks it. Omit to leave it as it is.'),
              note: z
                .string()
                .max(MAX_NOTE_LENGTH)
                .optional()
                .describe('The evidence. Replaces the stored text; an empty string clears it.'),
            }),
          )
          .min(1)
          .max(MAX_RESEARCH_CHECKLIST_ITEMS)
          .describe('The items to change.'),
      }),
    },
    async ({ id, items }) => answering(() => answerChecklist(cms, id, items), WRITING),
  )
}

export { registerResearchLogTools }
