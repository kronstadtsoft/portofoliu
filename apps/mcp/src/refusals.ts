import { asArray, asRecord, asText } from './json'

interface FieldRefusal {
  readonly path: string | null
  readonly message: string
}

interface CrossFieldRule {
  readonly path: string
  readonly opening: string
  readonly rule: string
}

const PARAMETER_NAMES: Record<string, string> = {
  account: 'accountId',
  research: 'researchId',
  holding: 'holdingId',
}

const INVALID_RELATIONSHIP = 'invalid relationship'

const INVALID_SELECTION = 'invalid selections'

const CROSS_FIELD_RULES: readonly CrossFieldRule[] = [
  {
    path: 'manualValue.amount',
    opening: 'A price-feed holding must not carry a manual value',
    rule:
      'A price-feed holding must not carry a manualValue — set valuation to manual if this ' +
      'holding is valued by hand, or leave manualValue out and the switch to price-feed ' +
      'clears it for you. No amount is acceptable while valuation is price-feed, so ' +
      'changing the amount will fail the same way.',
  },
  {
    path: 'symbol',
    opening: 'A manually valued holding must not carry a symbol',
    rule:
      'A manually valued holding must not carry a symbol — set valuation to price-feed if ' +
      'this holding is priced from a feed, or leave symbol out and the switch to manual ' +
      'clears it for you. No symbol is acceptable while valuation is manual, so changing the ' +
      'symbol will fail the same way.',
  },
  {
    path: 'research',
    opening: 'An alert watches something',
    rule:
      'An alert watches exactly one subject: pass researchId or holdingId. Neither was set ' +
      'on this alert.',
  },
  {
    path: 'holding',
    opening: 'An alert watches one thing',
    rule:
      'An alert watches exactly one subject: pass researchId or holdingId, never both. ' +
      'Both are set on this alert — clear one by passing it as null.',
  },
]

const parameterFor = (path: string): string =>
  Object.hasOwn(PARAMETER_NAMES, path) ? (PARAMETER_NAMES[path] ?? path) : path

const ruleFor = (refusal: FieldRefusal): string | null =>
  CROSS_FIELD_RULES.find(
    (rule) => rule.path === refusal.path && refusal.message.startsWith(rule.opening),
  )?.rule ?? null

const named = (path: string, message: string): string => {
  const said =
    message.includes(INVALID_RELATIONSHIP) || message.includes(INVALID_SELECTION)
      ? 'no record with that id exists in this ledger.'
      : message

  return `${parameterFor(path)}: ${said}`
}

const restated = (refusal: FieldRefusal): string => {
  const rule = ruleFor(refusal)

  if (rule !== null) {
    return rule
  }

  return refusal.path === null ? refusal.message : named(refusal.path, refusal.message)
}

const toFieldRefusal = (entry: unknown): readonly FieldRefusal[] => {
  const record = asRecord(entry)
  const message = asText(record?.['message'])

  return message === null ? [] : [{ path: asText(record?.['path']), message }]
}

const fieldRefusalsIn = (body: unknown): readonly FieldRefusal[] =>
  asArray(asRecord(body)?.['errors']).flatMap((error) =>
    asArray(asRecord(asRecord(error)?.['data'])?.['errors']).flatMap(toFieldRefusal),
  )

const restatedRefusals = (body: unknown): string | null => {
  const refusals = fieldRefusalsIn(body)

  return refusals.length === 0 ? null : [...new Set(refusals.map(restated))].join(' ')
}

export { restatedRefusals }
