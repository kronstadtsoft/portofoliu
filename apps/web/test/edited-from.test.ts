import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { EditedFrom } from '../app/components/form'
import { type Draft, EDITED_FROM } from '../app/lib/ledger-fields'

const OPENED = '2026-12-01T10:00:00.000Z'

const NEWER = '2026-12-01T10:05:00.000Z'

const stampOf = (refused: Draft | null): string | undefined =>
  /value="([^"]*)"/.exec(
    renderToStaticMarkup(createElement(EditedFrom, { opened: OPENED, refused })),
  )?.[1]

describe('EditedFrom', () => {
  it('carries the stamp the form opened with', () => {
    expect(stampOf(null)).toBe(OPENED)
    expect(stampOf({ name: 'Gold' })).toBe(OPENED)
  })

  it('takes the row’s current stamp from a refused save', () => {
    expect(stampOf({ [EDITED_FROM]: NEWER })).toBe(NEWER)
  })
})
