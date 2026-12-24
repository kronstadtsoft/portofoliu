import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { KeyedCms } from '../cms'
import { asArray, asIsoDate, asRecord, asText } from '../json'
import { checklistOf } from '../notes'
import { answering, BadInput, WRITING } from '../shape'
import { writeTool } from './metadata'
import { writeOutput } from './outputs'
import { MAX_AMOUNT, MAX_NAME_LENGTH, MAX_NOTE_LENGTH, recordId } from './values'
import { updated } from './writing'

// As the CMS caps the list, so a full log is refused in words that say what to do.
const MAX_UPDATES = 100

const MAX_CHECKLIST_CHANGES = 30

type Row = Record<string, unknown>

const rowsOf = (value: unknown): readonly Row[] =>
  asArray(value).flatMap((entry) => {
    const row = asRecord(entry)

    return row === null ? [] : [row]
  })

const dayOf = (value: unknown): string | null => asIsoDate(value)?.slice(0, 10) ?? null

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

const logUpdate = async (
  cms: KeyedCms,
  { id, note: written, date, price }: { id: number; note: string; date: string; price?: number },
) => {
  const stored = await storedNote(cms, id)
  const updates = rowsOf(stored['updates'])
  const text = written.trim()

  const same = updates.find(
    (entry) => dayOf(entry['date']) === date && asText(entry['note']) === text,
  )

  if (same !== undefined) {
    if (price === undefined || price === same['priceAtUpdate']) {
      return saved(id, stored, 'already-created', { updateCount: updates.length })
    }

    await saveOver(cms, stored, id, {
      updates: updates.map((entry) =>
        entry === same ? { ...entry, priceAtUpdate: price } : entry,
      ),
    })

    return saved(id, stored, 'updated', { updateCount: updates.length })
  }

  if (updates.length >= MAX_UPDATES) {
    throw new BadInput(
      `Nothing was saved: this note already holds ${MAX_UPDATES} updates, the most one note ` +
        'keeps. The member can remove old ones on the website.',
    )
  }

  await saveOver(cms, stored, id, {
    updates: [
      ...updates,
      { date: `${date}T00:00:00.000Z`, note: text, priceAtUpdate: price ?? null },
    ],
  })

  return saved(id, stored, 'updated', { updateCount: updates.length + 1 })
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
      ...(change?.checked === undefined ? {} : { checked: change.checked }),
      ...(change?.note === undefined ? {} : { note: change.note }),
    }
  })

  await saveOver(cms, stored, id, { checklistItems: next })

  return saved(id, stored, 'updated', { checklist: checklistOf(next) })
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
    async ({ id, note, date, priceAtUpdate }) =>
      answering(
        () =>
          logUpdate(cms, {
            id,
            note,
            date,
            ...(priceAtUpdate === undefined ? {} : { price: priceAtUpdate }),
          }),
        WRITING,
      ),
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
          .max(MAX_CHECKLIST_CHANGES)
          .describe('The items to change.'),
      }),
    },
    async ({ id, items }) => answering(() => answerChecklist(cms, id, items), WRITING),
  )
}

export { registerResearchLogTools }
