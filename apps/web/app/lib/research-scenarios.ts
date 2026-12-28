import { expectedScenarioValue, plainDecimal } from '@portfolio/shared'
import { phrase, t } from '../i18n/text'
import { asArray, asNumber, asRecord, asText } from './cms-json'
import type { Draft } from './ledger-fields'
import { numberOf, orNull, textOf } from './ledger-fields'

export const MAX_SCENARIOS = 6

export const PROBABILITY_TOLERANCE = 0.5

export const SEED_SCENARIOS: readonly ScenarioInput[] = [
  { name: phrase('Bear'), valuePerShare: null, probabilityPct: 25, note: null },
  { name: phrase('Base'), valuePerShare: null, probabilityPct: 50, note: null },
  { name: phrase('Bull'), valuePerShare: null, probabilityPct: 25, note: null },
]

export interface ScenarioInput {
  readonly name: string
  readonly valuePerShare: number | null
  readonly probabilityPct: number | null
  readonly note: string | null
}

export interface ScenarioRow extends ScenarioInput {
  readonly id: string
}

export interface ScenarioAnalysis {
  readonly rows: readonly ScenarioRow[]
  readonly valuedCount: number
  readonly expectedValue: number | null
  readonly probabilitySum: number
  readonly probabilityWarning: boolean
  readonly lowest: ScenarioRow | null
  readonly highest: ScenarioRow | null
  readonly downsideAtBearPct: number | null
  readonly upsideDownsideRatio: number | null
  readonly allUpside: boolean
  readonly allDownside: boolean
}

export function readScenarios(value: unknown): readonly ScenarioRow[] {
  return asArray(value).flatMap((entry, index) => {
    const row = asRecord(entry)
    const name = asText(row?.['name'])
    if (row === null || name === null) {
      return []
    }
    return [
      {
        id: asText(row['id']) ?? `${index}:${name}`,
        name,
        valuePerShare: asNumber(row['valuePerShare']),
        probabilityPct: asNumber(row['probabilityPct']),
        note: asText(row['note']),
      },
    ]
  })
}

function lowestOf(rows: readonly ScenarioRow[]): ScenarioRow | null {
  return rows.reduce<ScenarioRow | null>(
    (best, row) =>
      best === null || (row.valuePerShare ?? 0) < (best.valuePerShare ?? 0) ? row : best,
    null,
  )
}

function highestOf(rows: readonly ScenarioRow[]): ScenarioRow | null {
  return rows.reduce<ScenarioRow | null>(
    (best, row) =>
      best === null || (row.valuePerShare ?? 0) > (best.valuePerShare ?? 0) ? row : best,
    null,
  )
}

function ratioOf(price: number, lowest: number, highest: number): number | null {
  if (price <= lowest || price > highest) {
    return null
  }
  return (highest - price) / (price - lowest)
}

export function analyseScenarios(
  rows: readonly ScenarioRow[],
  price: number | null,
): ScenarioAnalysis {
  const valued = rows.filter((row) => row.valuePerShare !== null)
  const probabilitySum = valued.reduce((total, row) => total + (row.probabilityPct ?? 0), 0)
  const lowest = lowestOf(valued)
  const highest = highestOf(valued)
  const usablePrice = price !== null && Number.isFinite(price) && price > 0 ? price : null
  const floor = lowest?.valuePerShare ?? null
  const ceiling = highest?.valuePerShare ?? null
  const comparable = usablePrice !== null && floor !== null && ceiling !== null

  return {
    rows,
    valuedCount: valued.length,
    expectedValue: expectedScenarioValue(valued),
    probabilitySum,
    probabilityWarning: valued.length > 0 && Math.abs(probabilitySum - 100) > PROBABILITY_TOLERANCE,
    lowest,
    highest,
    downsideAtBearPct:
      usablePrice === null || floor === null ? null : ((floor - usablePrice) / usablePrice) * 100,
    upsideDownsideRatio: comparable ? ratioOf(usablePrice, floor, ceiling) : null,
    allUpside: comparable && usablePrice <= floor,
    allDownside: comparable && usablePrice > ceiling,
  }
}

export function scenarioSummary(rows: readonly ScenarioRow[], price: number | null) {
  const { lowest, highest, valuedCount, ...rest } = analyseScenarios(rows, price)
  return {
    ...rest,
    lowestId: lowest === null ? null : lowest.id,
    highestId: highest === null ? null : highest.id,
  }
}

export function expectedValueOf(value: unknown): number | null {
  const rows = readScenarios(value)
  return rows.length === 0 ? null : analyseScenarios(rows, null).expectedValue
}

export function scenarioRowsOf(form: FormData): readonly ScenarioInput[] {
  const rows: ScenarioInput[] = []
  for (let index = 0; index < MAX_SCENARIOS; index += 1) {
    const prefix = `scenarios.${index}`
    const name = textOf(form, `${prefix}.name`)
    const posted = `scenarios.${rows.length}`
    const valuePerShare = numberOf(form, `${prefix}.valuePerShare`, `${posted}.valuePerShare`)
    const probabilityPct = numberOf(form, `${prefix}.probabilityPct`, `${posted}.probabilityPct`)
    const note = orNull(textOf(form, `${prefix}.note`))
    if (name !== '' || valuePerShare !== null || probabilityPct !== null || note !== null) {
      rows.push({
        name: name === '' ? t('Scenario {value}', { value: index + 1 }) : name,
        valuePerShare,
        probabilityPct,
        note,
      })
    }
  }
  return rows
}

export function scenarioDraft(rows: readonly ScenarioRow[]): Draft {
  const draft: Record<string, string> = {}
  rows.slice(0, MAX_SCENARIOS).forEach((row, index) => {
    const prefix = `scenarios.${index}`
    draft[`${prefix}.name`] = row.name
    draft[`${prefix}.valuePerShare`] =
      row.valuePerShare === null ? '' : plainDecimal(row.valuePerShare)
    draft[`${prefix}.probabilityPct`] =
      row.probabilityPct === null ? '' : plainDecimal(row.probabilityPct)
    draft[`${prefix}.note`] = row.note ?? ''
  })
  return draft
}

export interface ScenarioSeed {
  readonly key: string
  readonly name: string
  readonly valuePerShare: string
  readonly probabilityPct: string
  readonly note: string
  readonly errorPrefix: string | null
}

export function scenarioSeeds(draft: Draft): readonly ScenarioSeed[] {
  const seeds: ScenarioSeed[] = []
  let posted = 0
  for (let index = 0; index < MAX_SCENARIOS; index += 1) {
    const prefix = `scenarios.${index}`
    const name = draft[`${prefix}.name`]
    if (name === undefined) {
      break
    }
    const valuePerShare = draft[`${prefix}.valuePerShare`] ?? ''
    const probabilityPct = draft[`${prefix}.probabilityPct`] ?? ''
    const note = draft[`${prefix}.note`] ?? ''
    const written = [name, valuePerShare, probabilityPct, note].some((value) => value.trim() !== '')
    seeds.push({
      key: `row-${index}`,
      name,
      valuePerShare,
      probabilityPct,
      note,
      errorPrefix: written ? `scenarios.${posted}` : null,
    })
    posted += written ? 1 : 0
  }
  return seeds
}
