import { expect, test } from 'bun:test'
import { STARTER_CHECKLIST_TEMPLATES } from '@portfolio/shared'
import { LABELS, labelOf } from './labels'

test('every line of the starter checklists has its Romanian text', () => {
  const missing = STARTER_CHECKLIST_TEMPLATES.flatMap((template) => template.items)
    .map((item) => item.label)
    .filter((label) => !Object.hasOwn(LABELS.ro.checklistItem, label))
  expect(missing).toEqual([])
})

test("a member's own line is shown as they wrote it", () => {
  expect(labelOf(LABELS.ro.checklistItem, 'Low debt')).toBe('Low debt')
  expect(labelOf(LABELS.en.checklistItem, 'constructor')).toBe('constructor')
})
