import { describe, expect, test } from 'bun:test'
import { lexicalFromText } from '@portfolio/shared'
import {
  BLANK_SETTINGS_DRAFT,
  dividendDraft,
  formattedProse,
  holdingDraftOf,
  holdingSave,
  holdsSent,
  isCalendarDay,
  newHoldingDraft,
  newResearchDraft,
  newTransactionDraft,
  numberText,
  type OpenedDraft,
  rebased,
  researchDraftOf,
  researchSave,
  type SettingsDraft,
  settingsSave,
  shouldFollow,
  transactionDraftOf,
  transactionSave,
} from './drafts'
import type { RawHoldingDoc, ResearchDetailData } from './types'

const NOW = new Date('2026-12-24T10:00:00.000Z')
const TODAY = NOW.toISOString()

const APARTMENT: RawHoldingDoc = {
  id: 7,
  name: 'Apartment',
  accountId: 3,
  kind: 'real-estate',
  valuation: 'manual',
  lifecycle: 'active',
  symbol: null,
  unitMultiplier: 1,
  quantity: 4,
  costBasis: { amount: 90_000, currency: 'RON' },
  manualValue: { amount: 120_000.5, currency: 'EUR' },
  manualValueAsOf: '2025-01-01T00:00:00.000Z',
  closedAt: null,
  notes: null,
  updatedAt: 'v1',
}

const SHARES: RawHoldingDoc = {
  ...APARTMENT,
  name: 'Fund',
  kind: 'etf',
  valuation: 'price-feed',
  symbol: 'VWRA.L',
  quantity: 1234.567,
  manualValue: null,
}

const bodyOf = (save: ReturnType<typeof holdingSave>) => {
  if (!save.ok) {
    throw new Error(`refused: ${JSON.stringify(save.problems)}`)
  }
  return save.body
}

const editHolding = (holding: RawHoldingDoc, patch: object, mark: ',' | '.' = '.') => {
  const opened = holdingDraftOf(holding, 'EUR', mark)
  return holdingSave({ ...opened, ...patch }, opened, mark, NOW)
}

describe('editing a holding', () => {
  test('sends nothing when nothing was changed, on either keypad', () => {
    for (const mark of [',', '.'] as const) {
      expect(bodyOf(editHolding(APARTMENT, {}, mark))).toEqual({})
      expect(bodyOf(editHolding(SHARES, {}, mark))).toEqual({})
    }
  })

  test('renaming one valued by hand leaves its value date, quantity and cost alone', () => {
    expect(bodyOf(editHolding(APARTMENT, { name: 'Flat ' }))).toEqual({ name: 'Flat' })
  })

  test('refuses a price multiplier of zero, and reads an empty one as one', () => {
    expect(editHolding(SHARES, { unitMultiplier: '0' })).toMatchObject({
      ok: false,
      problems: { unitMultiplier: 'not-positive' },
    })
    expect(
      bodyOf(editHolding({ ...SHARES, unitMultiplier: 0.01 }, { unitMultiplier: '' })),
    ).toEqual({
      unitMultiplier: 1,
    })
  })

  test('dates a new value today', () => {
    expect(bodyOf(editHolding(APARTMENT, { manualAmount: '130,000' }))).toEqual({
      manualValue: { amount: 130_000, currency: 'EUR', asOf: TODAY },
    })
  })

  test('reads a grouped cost in full rather than as its first digits', () => {
    for (const [typed, amount] of [
      ['24,000', 24_000],
      ['1,234.56', 1234.56],
      ['1.234,56', 1234.56],
    ] as const) {
      expect(bodyOf(editHolding(APARTMENT, { costAmount: typed }))).toEqual({
        costBasis: { amount, currency: 'RON' },
      })
    }
  })

  test('clears a cost only when the field was emptied, and refuses one it cannot read', () => {
    expect(bodyOf(editHolding(APARTMENT, { costAmount: ' ' }))).toEqual({
      costBasis: { amount: null, currency: null, asOf: null },
    })
    expect(editHolding(APARTMENT, { costAmount: '12a' })).toEqual({
      ok: false,
      problems: { costAmount: 'number' },
    })
    expect(editHolding(APARTMENT, { costAmount: '-5' })).toEqual({
      ok: false,
      problems: { costAmount: 'negative' },
    })
  })

  test('a debt is not held up by the cost its editor hides', () => {
    const draft = { ...newHoldingDraft('EUR'), name: 'Loan', kind: 'liability' as const }
    const save = holdingSave({ ...draft, costAmount: '5.', manualAmount: '10' }, null, '.', NOW)
    expect(bodyOf(save)).toMatchObject({ kind: 'liability', manualValue: { amount: 10 } })
  })

  test('turning a holding into a debt keeps the cost on record', () => {
    expect(bodyOf(editHolding(APARTMENT, { kind: 'liability' }))).toEqual({ kind: 'liability' })
  })

  test('moving to a hand value drops the symbol and keeps the quantity', () => {
    const body = bodyOf(editHolding(SHARES, { valuation: 'manual', manualAmount: '500' }))
    expect(body).toEqual({
      valuation: 'manual',
      symbol: null,
      manualValue: { amount: 500, currency: 'EUR', asOf: TODAY },
    })
  })

  test('a currency that this version does not know stays with its amount', () => {
    const held = { ...SHARES, valuation: 'manual', manualValue: { amount: 10, currency: 'XTS' } }
    const body = bodyOf(
      editHolding(held as unknown as typeof SHARES, { manualAmount: '12', valuation: 'manual' }),
    )
    expect(body).toMatchObject({ manualValue: { amount: 12, currency: 'XTS' } })
  })

  test('names every field that stops a new holding', () => {
    expect(holdingSave(newHoldingDraft('EUR'), null, '.', NOW)).toEqual({
      ok: false,
      problems: { name: 'required', symbol: 'required', quantity: 'required' },
    })
  })

  test('sends a new holding whole', () => {
    const draft = { ...newHoldingDraft('RON'), name: 'Cash', valuation: 'manual' as const }
    expect(bodyOf(holdingSave({ ...draft, manualAmount: '10' }, null, '.', NOW))).toMatchObject({
      name: 'Cash',
      quantity: 1,
      symbol: null,
      manualValue: { amount: 10, currency: 'RON', asOf: TODAY },
    })
  })
})

const code = {
  root: {
    type: 'root',
    children: [{ type: 'paragraph', children: [{ type: 'text', text: 'Code', format: 16 }] }],
  },
}

const NOTE = {
  id: '3',
  company: 'Banca',
  ticker: null,
  quoteSymbol: 'tlv.ro',
  status: 'watchlist',
  description: null,
  thesis: code,
  bullCase: lexicalFromText('Grows.'),
  bearCase: null,
  updatedAt: 'v1',
  valuation: { valuePerShare: null, currency: null },
  buyZone: { low: 20, high: 24.125, currency: 'RON' },
  scenarios: {
    rows: [
      { id: 'a', name: 'Bear', valuePerShare: 15, probabilityPct: 30, note: 'Rates fall' },
      { id: 'b', name: 'Bull', valuePerShare: null, probabilityPct: null, note: 'Not valued yet' },
    ],
  },
} as unknown as ResearchDetailData

const editNote = (patch: object, note = NOTE) => {
  const opened = researchDraftOf(note, ',')
  return bodyOf(researchSave({ ...opened, ...patch }, opened, ',', NOW))
}

describe('editing a research note', () => {
  test('renaming it sends the name and nothing else', () => {
    expect(editNote({ company: 'Banca Noua' })).toEqual({ company: 'Banca Noua' })
  })

  test('changing one scenario keeps the notes and the unvalued rows', () => {
    const [bear, bull] = researchDraftOf(NOTE, ',').scenarios
    expect(editNote({ scenarios: [{ ...bear, value: '16,5' }, bull] })).toEqual({
      scenarios: [
        { name: 'Bear', valuePerShare: 16.5, probabilityPct: 30, note: 'Rates fall' },
        { name: 'Bull', valuePerShare: null, probabilityPct: null, note: 'Not valued yet' },
      ],
      revisionReason: null,
    })
  })

  test('a scenario beside a point value is no revision, so the last reason stays', () => {
    const valued = { ...NOTE, valuation: { ...NOTE.valuation, valuePerShare: 30, currency: 'RON' } }
    const [bear, bull] = researchDraftOf(valued, ',').scenarios
    const body = editNote({ scenarios: [{ ...bear, prob: '25' }, bull] }, valued)
    expect(Object.keys(body)).toEqual(['scenarios'])
  })

  test('moving a buy zone keeps its currency', () => {
    expect(editNote({ buyZoneLow: '19' })).toEqual({
      buyZone: { low: 19, high: 24.125, currency: 'RON' },
    })
  })

  test('dates a new valuation today, and a revision without a reason clears the last one', () => {
    expect(editNote({ valuePerShare: '30' })).toEqual({
      intrinsicValue: { valuePerShare: 30, currency: 'RON', asOf: TODAY },
      revisionReason: null,
    })
  })

  test('edits plain prose and marks formatted prose as not editable', () => {
    expect(formattedProse(NOTE)).toEqual(['thesis'])
    expect(editNote({ bullCase: 'Grows fast.' })).toEqual({
      bullCase: lexicalFromText('Grows fast.'),
    })
    expect(editNote({ bullCase: '' })).toEqual({ bullCase: null })
  })

  test('a new note leaves out the suggested scenarios nobody valued', () => {
    const draft = { ...newResearchDraft('EUR'), company: 'New' }
    expect(bodyOf(researchSave(draft, null, '.', NOW))).toMatchObject({
      company: 'New',
      scenarios: [],
      intrinsicValue: { valuePerShare: null, currency: null, asOf: null },
    })
  })
})

describe('a record that refreshes behind its editor', () => {
  const v1 = { draft: { name: 'A' }, updatedAt: 'v1' }
  const v2 = { draft: { name: 'B' }, updatedAt: 'v2' }

  test('reaches an untouched editor and leaves a started one on its own version', () => {
    expect(shouldFollow(v1, null, { name: '' })).toBe(true)
    expect(shouldFollow(v2, v1, { name: 'A' })).toBe(true)
    expect(shouldFollow(v2, v1, { name: 'Mine' })).toBe(false)
    expect(shouldFollow(v1, v1, { name: 'A' })).toBe(false)
  })
})

describe('a draft moved onto a newer version', () => {
  test('keeps what the member changed and follows the rest', () => {
    const opened = { title: 'Old', status: 'draft', text: 'One' }
    const draft = { ...opened, text: 'Mine' }
    const newer = { title: 'New', status: 'current', text: 'Theirs' }
    expect(rebased(draft, opened, newer)).toEqual({ ...newer, text: 'Mine' })
  })

  test('keeps the currency an amount was typed in', () => {
    const opened = {
      manualAmount: '100',
      manualCurrency: 'EUR',
      costAmount: '5',
      costCurrency: 'EUR',
    }
    const newer = {
      manualAmount: '500',
      manualCurrency: 'RON',
      costAmount: '25',
      costCurrency: 'RON',
    }
    expect(rebased({ ...opened, manualAmount: '110' }, opened, newer)).toEqual({
      ...newer,
      manualAmount: '110',
      manualCurrency: 'EUR',
    })
  })
})

test('keeps the tax withheld in the currency it was typed in', () => {
  const opened = { amount: '90', taxWithheld: '10', currency: 'USD' }
  const newer = { amount: '80', taxWithheld: '9', currency: 'EUR' }
  const mine = { ...opened, taxWithheld: '12' }
  expect(rebased(mine, opened, newer)).toEqual(mine)
})

describe('amounts in one currency', () => {
  test('follow the newer version one by one', () => {
    const opened = {
      valuePerShare: '100',
      buyZoneLow: '50',
      buyZoneHigh: '60',
      zoneCurrency: 'EUR',
    }
    const newer = { ...opened, valuePerShare: '120', buyZoneHigh: '70' }
    expect(rebased({ ...opened, buyZoneLow: '55' }, opened, newer)).toEqual({
      ...newer,
      buyZoneLow: '55',
    })
  })
})

describe('the valuation settings', () => {
  const opened: SettingsDraft = {
    baseCurrency: 'EUR',
    upsideBasis: 'point',
    priceStale: '120',
    fxStale: '36',
    manualStale: '180',
  }

  test('send only what changed, so a change made on the web meanwhile stays', () => {
    expect(settingsSave({ ...opened, fxStale: '48' }, opened)).toEqual({
      ok: true,
      body: { fxStaleAfterHours: 48 },
    })
    expect(settingsSave(opened, opened)).toEqual({ ok: true, body: {} })
  })

  test('follow the server again once saved, with a change from the web beside its own', () => {
    const sent = { ...opened, fxStale: '48' }
    const onServer: OpenedDraft<SettingsDraft> = {
      draft: { ...sent, baseCurrency: 'RON' },
      updatedAt: 'v3',
    }

    expect(shouldFollow(onServer, { draft: opened, updatedAt: 'v1' }, sent)).toBe(false)
    expect(shouldFollow(onServer, { draft: sent, updatedAt: 'v1' }, sent)).toBe(true)
    // Until it arrives, the version from before the save must not put the old values back.
    const before = { draft: opened, updatedAt: 'v1' }
    expect(shouldFollow(before, { draft: sent, updatedAt: 'v1' }, sent, 'v1')).toBe(false)
    expect(shouldFollow(onServer, { draft: sent, updatedAt: 'v1' }, sent, 'v1')).toBe(true)
  })

  test('refuse anything but a whole number, one or more', () => {
    for (const priceStale of ['', '0', '1.5', '12h', '-3']) {
      expect(settingsSave({ ...opened, priceStale }, opened)).toEqual({
        ok: false,
        problems: { priceStale: 'number' },
      })
    }
    expect(settingsSave(BLANK_SETTINGS_DRAFT, null).ok).toBe(false)
  })
})

test('writes a stored number the way the keypad types it', () => {
  expect(numberText(1.234, ',')).toBe('1,234')
  expect(numberText(0.000_000_5, '.')).toBe('0.0000005')
  expect(numberText(null, '.')).toBe('')
})

test('a day has to be on the calendar', () => {
  expect(['2028-02-29', '2026-12-31'].every(isCalendarDay)).toBe(true)
  expect(['2027-02-31', '2027-02-29', '2026-13-01', '2026-1-2', ''].some(isCalendarDay)).toBe(false)
})

describe('an amount of money', () => {
  const typed = (manualAmount: string, mark: '.' | ',') =>
    holdingSave(
      {
        ...newHoldingDraft('RON'),
        name: 'Flat',
        kind: 'real-estate',
        valuation: 'manual' as const,
        manualAmount,
      },
      null,
      mark,
      NOW,
    )

  test('keeps its thousands on a phone with a comma keypad', () => {
    for (const mark of ['.', ','] as const) {
      expect(typed('24,000', mark)).toMatchObject({ body: { manualValue: { amount: 24_000 } } })
      expect(typed('24.000', mark)).toMatchObject({ body: { manualValue: { amount: 24_000 } } })
    }
    expect(typed('-5', '.')).toMatchObject({ ok: false })
  })

  test('with three stored decimals is not multiplied by an edit', () => {
    const stored = { ...APARTMENT, manualValue: { amount: 24.125, currency: 'EUR' as const } }
    const opened = holdingDraftOf(stored, 'EUR', ',')
    const read = holdingSave({ ...opened, name: 'Renamed' }, opened, ',', NOW)
    expect(read).toEqual({ ok: true, body: { name: 'Renamed' } })
    expect(holdingSave(opened, null, ',', NOW)).toMatchObject({
      body: { manualValue: { amount: 24.125 } },
    })
  })
})

test('a record is known to hold a draft whose answer was lost, however it was typed', () => {
  const opened = holdingDraftOf(APARTMENT, 'EUR', '.')
  const sent = { ...opened, name: ' Flat ', manualAmount: '130,000' }
  const kept = (name: string) =>
    holdingDraftOf(
      { ...APARTMENT, name, manualValue: { amount: 130_000, currency: 'EUR' } },
      'EUR',
      '.',
    )
  expect(holdsSent(holdingSave(sent, kept('Flat'), '.', NOW))).toBe(true)
  expect(holdsSent(holdingSave(sent, kept('Renamed elsewhere'), '.', NOW))).toBe(false)
  expect(holdsSent(holdingSave(sent, opened, '.', NOW))).toBe(false)
})

test('a reason for the revision does not hide that a note was saved', () => {
  const opened = researchDraftOf(NOTE, '.')
  const sent = { ...opened, company: 'Renamed', revisionReason: 'Q3 results' }
  const stored = { ...opened, company: 'Renamed' }
  expect(holdsSent(researchSave(sent, stored, '.', NOW))).toBe(true)
  expect(holdsSent(researchSave(sent, opened, '.', NOW))).toBe(false)
})

test('records a trade as this phone types it, and says whether the holding changes', () => {
  const blank = newTransactionDraft('2026-12-24', 'EUR')
  const typed = { ...blank, quantity: '2,5', amount: '1.250,40' }
  const body = {
    type: 'buy',
    date: '2026-12-24T00:00:00.000Z',
    quantity: 2.5,
    amount: 1250.4,
    currency: 'EUR',
    taxWithheld: null,
    notes: null,
    changesHolding: true,
  }
  expect(transactionSave(typed, null, ',')).toEqual({ ok: true, body })
  expect(transactionSave({ ...typed, included: true }, null, ',')).toEqual({
    ok: true,
    body: { ...body, changesHolding: false },
  })
  // Income has no units, whatever was typed before the type was picked.
  expect(transactionSave({ ...typed, type: 'dividend' }, null, ',')).toEqual({
    ok: true,
    body: { ...body, type: 'dividend', quantity: null, changesHolding: false },
  })
  expect(transactionSave({ ...blank, date: '2026-02-31' }, null, ',')).toEqual({
    ok: false,
    problems: { date: 'date', quantity: 'required', amount: 'required' },
  })
  const nothing = { ...typed, quantity: '0', amount: '0' }
  expect(transactionSave(nothing, null, ',')).toEqual({
    ok: false,
    problems: { quantity: 'not-positive' },
  })
  expect(transactionSave({ ...nothing, type: 'dividend' }, null, ',')).toEqual({
    ok: false,
    problems: { amount: 'not-positive' },
  })
})

test('corrects only the changed fields of a transaction, and never its holding', () => {
  const opened = transactionDraftOf(
    {
      id: 9,
      holdingId: 4,
      type: 'sell',
      day: '2026-06-01',
      quantity: 4,
      amount: 500.125,
      currency: 'USD',
      changesHolding: true,
      notes: null,
      taxWithheld: null,
      recordedAt: null,
      updatedAt: null,
    },
    ',',
  )
  expect(transactionSave(opened, opened, ',')).toEqual({ ok: true, body: {} })
  expect(transactionSave({ ...opened, notes: 'At the open' }, opened, ',')).toEqual({
    ok: true,
    body: { notes: 'At the open' },
  })
})

test('keeps the tax withheld from income only, and never one below zero', () => {
  const paid = {
    ...newTransactionDraft('2026-06-01', 'EUR'),
    type: 'dividend' as const,
    amount: '90',
    taxWithheld: '10,5',
  }
  const taxOf = (draft: typeof paid | (Omit<typeof paid, 'type'> & { type: 'sell' })) => {
    const save = transactionSave(draft, null, ',')
    return save.ok ? save.body['taxWithheld'] : save.problems
  }
  expect(taxOf(paid)).toBe(10.5)
  expect(taxOf({ ...paid, taxWithheld: '' })).toBeNull()
  expect(taxOf({ ...paid, type: 'sell', quantity: '1' })).toBeNull()
  expect(taxOf({ ...paid, taxWithheld: '-1' })).toEqual({ taxWithheld: 'negative' })
})

describe('the form a dividend opens', () => {
  const due = { amount: 225, currency: 'USD' } as const

  test('starts with the amount before tax, unless amounts are hidden or it is not known', () => {
    expect(dividendDraft(due, ',', false)).toEqual({
      type: 'dividend',
      amount: '225',
      currency: 'USD',
    })
    expect(dividendDraft(due, ',', true).amount).toBe('')
    expect(dividendDraft({ ...due, amount: null }, ',', false).amount).toBe('')
    expect(dividendDraft(undefined, ',', false)).toEqual({ type: 'dividend' })
  })
})
