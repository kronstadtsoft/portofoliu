import { describe, expect, it } from 'vitest'
import { type PolicyVersion, versionLabels } from '../app/lib/policy-fields'

const version = (id: number, savedAt: string | null, title = 'Methodology'): PolicyVersion => ({
  id,
  savedAt,
  title,
  status: 'draft',
  body: null,
})

describe('versionLabels', () => {
  it('tells apart two versions saved in the same minute', () => {
    const labels = versionLabels(
      [
        version(9, '2026-12-16T18:56:40.000Z'),
        version(8, '2026-12-16T18:56:05.000Z'),
        version(7, null, 'First draft'),
      ],
      'UTC',
    )

    expect(labels.map((option) => option.value)).toEqual(['9', '8', '7'])
    expect(new Set(labels.map((option) => option.label)).size).toBe(3)
    expect(labels[0]?.label).toMatch(/^3\. .*18:56.* · Methodology$/)
    expect(labels[2]?.label).toBe('1. Undated · First draft')
  })
})
