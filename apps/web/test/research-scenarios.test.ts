import { describe, expect, it } from 'vitest'
import {
  analyseScenarios,
  expectedValueOf,
  readScenarios,
  scenarioDraft,
  scenarioRowsOf,
  scenarioSeeds,
} from '../app/lib/research-scenarios'

const docRows = (rows: readonly Record<string, unknown>[]): readonly Record<string, unknown>[] =>
  rows

const analyse = (rows: readonly Record<string, unknown>[], price: number | null) =>
  analyseScenarios(readScenarios(docRows(rows)), price)

const BEAR_BASE_BULL = [
  { id: 'a', name: 'Bear', valuePerShare: 60, probabilityPct: 25 },
  { id: 'b', name: 'Base', valuePerShare: 100, probabilityPct: 50 },
  { id: 'c', name: 'Bull', valuePerShare: 160, probabilityPct: 25 },
]

describe('readScenarios', () => {
  it('keeps every named row and drops the nameless ones', () => {
    const rows = readScenarios([
      { id: 'a', name: 'Bear', valuePerShare: 60, probabilityPct: 25, note: 'Multiple rerates' },
      { id: 'b', valuePerShare: 100 },
      'not a row',
    ])

    expect(rows).toHaveLength(1)
    expect(rows[0]).toEqual({
      id: 'a',
      name: 'Bear',
      valuePerShare: 60,
      probabilityPct: 25,
      note: 'Multiple rerates',
    })
  })

  it('gives an id-less row a stable id so a list can key on it', () => {
    expect(readScenarios([{ name: 'Base' }])[0]?.id).toBe('0:Base')
  })
})

describe('analyseScenarios', () => {
  it('weighs the scenarios into an expected value', () => {
    expect(analyse(BEAR_BASE_BULL, null).expectedValue).toBeCloseTo(105)
  })

  it('normalises by the actual probability sum rather than assuming 100', () => {
    const analysis = analyse(
      [
        { id: 'a', name: 'Bear', valuePerShare: 60, probabilityPct: 10 },
        { id: 'b', name: 'Bull', valuePerShare: 160, probabilityPct: 10 },
      ],
      null,
    )

    expect(analysis.probabilitySum).toBe(20)
    expect(analysis.expectedValue).toBeCloseTo(110)
    expect(analysis.probabilityWarning).toBe(true)
  })

  it('stays quiet when the probabilities sum to 100 within half a point', () => {
    const analysis = analyse(
      [
        { id: 'a', name: 'Bear', valuePerShare: 60, probabilityPct: 33.3 },
        { id: 'b', name: 'Base', valuePerShare: 100, probabilityPct: 33.3 },
        { id: 'c', name: 'Bull', valuePerShare: 160, probabilityPct: 33.4 },
      ],
      null,
    )

    expect(analysis.probabilityWarning).toBe(false)
  })

  it('leaves a row with no value out of the maths and out of the sum', () => {
    const analysis = analyse(
      [
        { id: 'a', name: 'Bear', valuePerShare: 60, probabilityPct: 50 },
        { id: 'b', name: 'Bull', valuePerShare: 160, probabilityPct: 50 },
        { id: 'c', name: 'Unwritten', probabilityPct: 80 },
      ],
      null,
    )

    expect(analysis.probabilitySum).toBe(100)
    expect(analysis.probabilityWarning).toBe(false)
    expect(analysis.expectedValue).toBeCloseTo(110)
    expect(analysis.rows).toHaveLength(3)
    expect(analysis.valuedCount).toBe(2)
    expect(analysis.lowest?.name).toBe('Bear')
    expect(analysis.highest?.name).toBe('Bull')
  })

  it('says nothing at all when no row carries a value', () => {
    const analysis = analyse([{ id: 'a', name: 'Bear', probabilityPct: 50 }], 100)

    expect(analysis.expectedValue).toBeNull()
    expect(analysis.probabilityWarning).toBe(false)
    expect(analysis.downsideAtBearPct).toBeNull()
    expect(analysis.upsideDownsideRatio).toBeNull()
  })

  it('measures the fall from the price to the worst scenario', () => {
    expect(analyse(BEAR_BASE_BULL, 80).downsideAtBearPct).toBeCloseTo(-25)
  })

  it('reads the up/down ratio off the two extremes', () => {
    expect(analyse(BEAR_BASE_BULL, 80).upsideDownsideRatio).toBeCloseTo(4)
  })

  it('calls it all upside when the price sits at or under the bear case', () => {
    const analysis = analyse(BEAR_BASE_BULL, 60)

    expect(analysis.allUpside).toBe(true)
    expect(analysis.upsideDownsideRatio).toBeNull()
    expect(analysis.downsideAtBearPct).toBeCloseTo(0)
  })

  it('withholds every price-derived figure with no price', () => {
    const analysis = analyse(BEAR_BASE_BULL, null)

    expect(analysis.downsideAtBearPct).toBeNull()
    expect(analysis.upsideDownsideRatio).toBeNull()
    expect(analysis.allUpside).toBe(false)
  })

  it('refuses to divide by a zero or negative price', () => {
    for (const price of [0, -12]) {
      const analysis = analyse(BEAR_BASE_BULL, price)
      expect(analysis.downsideAtBearPct).toBeNull()
      expect(analysis.upsideDownsideRatio).toBeNull()
      expect(analysis.allUpside).toBe(false)
    }
  })

  it('calls it all downside when the price is already above the bull case', () => {
    const analysis = analyse(BEAR_BASE_BULL, 200)

    expect(analysis.allDownside).toBe(true)
    expect(analysis.allUpside).toBe(false)
    expect(analysis.upsideDownsideRatio).toBeNull()
    expect(analysis.downsideAtBearPct).toBeCloseTo(-70)
  })

  it('withholds a ratio for a single scenario the price has passed', () => {
    const analysis = analyse([{ id: 'a', name: 'Base', valuePerShare: 80 }], 100)

    expect(analysis.upsideDownsideRatio).toBeNull()
    expect(analysis.allDownside).toBe(true)
  })

  it('warns without promising a normalisation when no probability is written', () => {
    const analysis = analyse(
      [
        { id: 'a', name: 'Bear', valuePerShare: 60 },
        { id: 'b', name: 'Bull', valuePerShare: 160 },
      ],
      null,
    )

    expect(analysis.probabilitySum).toBe(0)
    expect(analysis.probabilityWarning).toBe(true)
    expect(analysis.expectedValue).toBeNull()
  })
})

describe('expectedValueOf', () => {
  it('reads a stored array straight into one number', () => {
    expect(expectedValueOf(BEAR_BASE_BULL)).toBeCloseTo(105)
  })

  it('has no answer for a note with no scenarios', () => {
    expect(expectedValueOf(undefined)).toBeNull()
    expect(expectedValueOf([])).toBeNull()
  })
})

describe('scenarioRowsOf', () => {
  const formOf = (values: Record<string, string>): FormData => {
    const form = new FormData()
    for (const [key, value] of Object.entries(values)) {
      form.set(key, value)
    }
    return form
  }

  it('reads the indexed fields the form posts', () => {
    const rows = scenarioRowsOf(
      formOf({
        'scenarios.0.name': 'Bear',
        'scenarios.0.valuePerShare': '60',
        'scenarios.0.probabilityPct': '25',
        'scenarios.0.note': 'Margin compression',
        'scenarios.1.name': 'Bull',
        'scenarios.1.valuePerShare': '160',
        'scenarios.1.probabilityPct': '75',
        'scenarios.1.note': '',
      }),
    )

    expect(rows).toEqual([
      { name: 'Bear', valuePerShare: 60, probabilityPct: 25, note: 'Margin compression' },
      { name: 'Bull', valuePerShare: 160, probabilityPct: 75, note: null },
    ])
  })

  it('drops a fully empty row and clears the array when none remain', () => {
    expect(
      scenarioRowsOf(
        formOf({
          'scenarios.0.name': '',
          'scenarios.0.valuePerShare': '',
          'scenarios.0.probabilityPct': '',
          'scenarios.0.note': '',
        }),
      ),
    ).toEqual([])
  })

  it('names a row that carries a figure but no name, since the CMS requires one', () => {
    expect(scenarioRowsOf(formOf({ 'scenarios.0.valuePerShare': '90' }))[0]?.name).toBe(
      'Scenario 1',
    )
  })
})

describe('scenarioDraft and scenarioSeeds', () => {
  it('round-trips the stored rows through the form draft', () => {
    const rows = readScenarios(BEAR_BASE_BULL)
    const seeds = scenarioSeeds(scenarioDraft(rows))

    expect(seeds).toHaveLength(3)
    expect(seeds[0]).toEqual({
      key: 'row-0',
      name: 'Bear',
      valuePerShare: '60',
      probabilityPct: '25',
      note: '',
      errorPrefix: 'scenarios.0',
    })
  })

  it('stops at the first missing row rather than inventing six', () => {
    expect(scenarioSeeds({})).toEqual([])
  })

  it('points each row at the array index the CMS will judge it by', () => {
    const seeds = scenarioSeeds({
      'scenarios.0.name': '',
      'scenarios.0.valuePerShare': '',
      'scenarios.0.probabilityPct': '',
      'scenarios.0.note': '',
      'scenarios.1.name': 'Bull',
      'scenarios.1.valuePerShare': '160',
      'scenarios.1.probabilityPct': '120',
      'scenarios.1.note': '',
    })

    expect(seeds.map((seed) => seed.errorPrefix)).toEqual([null, 'scenarios.0'])
  })
})
