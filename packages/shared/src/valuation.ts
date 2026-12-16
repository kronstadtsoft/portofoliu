import type { LedgerUpsideBasis } from './types'

interface ValuationStamp {
  readonly value: number
  readonly basis: LedgerUpsideBasis
}

interface ScenarioWeight {
  readonly valuePerShare: number | null
  readonly probabilityPct: number | null
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const asFinite = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

const expectedScenarioValue = (rows: readonly ScenarioWeight[]): number | null => {
  const valued = rows.filter((row) => row.valuePerShare !== null)
  const weight = valued.reduce((total, row) => total + (row.probabilityPct ?? 0), 0)

  if (weight <= 0) {
    return null
  }

  return (
    valued.reduce((total, row) => total + (row.valuePerShare ?? 0) * (row.probabilityPct ?? 0), 0) /
    weight
  )
}

const scenarioWeights = (value: unknown): readonly ScenarioWeight[] =>
  (Array.isArray(value) ? value : []).flatMap((entry) => {
    const row = asRecord(entry)

    return row === null
      ? []
      : [
          {
            valuePerShare: asFinite(row['valuePerShare']),
            probabilityPct: asFinite(row['probabilityPct']),
          },
        ]
  })

const effectiveValuation = (doc: Record<string, unknown>): ValuationStamp | null => {
  const point = asFinite(asRecord(doc['intrinsicValue'])?.['valuePerShare'])

  if (point !== null) {
    return { value: point, basis: 'point' }
  }

  const expected = expectedScenarioValue(scenarioWeights(doc['scenarios']))

  return expected === null ? null : { value: expected, basis: 'ev' }
}

export type { ScenarioWeight, ValuationStamp }
export { effectiveValuation, expectedScenarioValue }
