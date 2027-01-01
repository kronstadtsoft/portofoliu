import {
  asArray,
  asFiniteNumber,
  asRecord,
  markedText,
  RESEARCH_STATUS_LABELS,
  type ResearchStatus,
  signedText,
  VALUATION_METHOD_LABELS,
} from '@portfolio/shared'
import { rowId } from '../hooks/accountArchive'
import { type Cell, dayOf, type Row, rowsOf, textOf } from './exportTables'

const TABLE_BREAKS = /\r?\n|\r/g

const EDGE_DASHES = /^-+|-+$/g

const NOT_SLUG = /[^a-z0-9]+/g

const COMBINING_MARKS = /\p{M}+/gu

const SLUG_LIMIT = 60

const slugOf = (text: string): string => {
  const slug = text
    .normalize('NFKD')
    .replaceAll(COMBINING_MARKS, '')
    .toLowerCase()
    .replaceAll(NOT_SLUG, '-')
    .slice(0, SLUG_LIMIT)
    .replaceAll(EDGE_DASHES, '')
  return slug === '' ? 'note' : slug
}

const researchPath = (note: Row): string =>
  `research/${String(note['id'])}-${slugOf(textOf(note['company']) ?? '')}.md`

const childrenOf = (node: Row): readonly Row[] => rowsOf(node['children'])

const inline = (node: Row): string => {
  switch (node['type']) {
    case 'text':
      return markedText(textOf(node['text']) ?? '', asFiniteNumber(node['format']) ?? 0)
    case 'linebreak':
      return '\n'
    case 'tab':
      return '\t'
    case 'link':
    case 'autolink': {
      const url = textOf(asRecord(node['fields'])?.['url']) ?? textOf(node['url'])
      const label = childrenOf(node).map(inline).join('')
      return url === null ? label : `[${label}](${url})`
    }
    default:
      return childrenOf(node).map(inline).join('')
  }
}

/** The words of one block: as the editor shows them where it can, and the nearest text elsewhere. */
const wordsIn = (node: Row): string => signedText(node) ?? inline(node)

const HEADING_LEVEL = /^h([1-6])$/

const markerOf = (list: Row, item: Row, index: number): string => {
  if (list['listType'] === 'number') {
    return `${(asFiniteNumber(list['start']) ?? 1) + index}.`
  }
  if (list['listType'] === 'check') {
    return item['checked'] === true ? '- [x]' : '- [ ]'
  }
  return '-'
}

const listItems = (node: Row, depth: number): string[] =>
  childrenOf(node).flatMap((item, index) => {
    const nested = childrenOf(item).filter((child) => child['type'] === 'list')
    const own = childrenOf(item).filter((child) => child['type'] !== 'list')
    const indent = '  '.repeat(depth)
    const words = wordsIn({ children: own }).replaceAll('\n', `\n${indent}  `)
    const lines = own.length === 0 ? [] : [`${indent}${markerOf(node, item, index)} ${words}`]
    return [...lines, ...nested.flatMap((list) => listItems(list, depth + 1))]
  })

const block = (node: Row): string => {
  switch (node['type']) {
    case 'heading': {
      const level = HEADING_LEVEL.exec(textOf(node['tag']) ?? '')?.[1] ?? '2'
      return `${'#'.repeat(Number(level) + 1)} ${wordsIn(node)}`
    }
    case 'list':
      return listItems(node, 0).join('\n')
    case 'quote':
      return wordsIn(node)
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n')
    case 'horizontalrule':
      return '---'
    default:
      return wordsIn(node)
  }
}

const markdownOf = (doc: unknown): string =>
  childrenOf(asRecord(asRecord(doc)?.['root']) ?? {})
    .map(block)
    .filter((text) => text.trim() !== '')
    .join('\n\n')

const tableCell = (value: Cell): string =>
  value === null || value === undefined
    ? ''
    : String(value).replaceAll('|', '\\|').replaceAll(TABLE_BREAKS, ' ')

const table = (header: readonly string[], rows: readonly (readonly Cell[])[]): string =>
  [header, header.map(() => '---'), ...rows]
    .map((row) => `| ${row.map(tableCell).join(' | ')} |`)
    .join('\n')

const section = (title: string, body: string | null): string[] =>
  body === null || body.trim() === '' ? [] : [`## ${title}`, body.trim()]

const facts = (pairs: readonly (readonly [string, Cell])[]): string | null => {
  const lines = pairs.flatMap(([label, value]) =>
    value === null || value === undefined || value === '' ? [] : [`- ${label}: ${value}`],
  )
  return lines.length === 0 ? null : lines.join('\n')
}

const amountWith = (amount: number | undefined, currency: string | null): string | null =>
  amount === undefined ? null : `${amount}${currency === null ? '' : ` ${currency}`}`

const valuationSection = (note: Row): string | null => {
  const value = asRecord(note['intrinsicValue'])
  const zone = asRecord(note['buyZone'])
  const ret = asRecord(note['expectedReturn'])
  const method = textOf(value?.['method'])
  const low = asFiniteNumber(zone?.['low'])
  const high = asFiniteNumber(zone?.['high'])
  const currency = textOf(zone?.['currency'])
  const zoneText =
    low === undefined && high === undefined
      ? null
      : `${low ?? '…'} to ${high ?? '…'}${currency === null ? '' : ` ${currency}`}`
  const pct = asFiniteNumber(ret?.['annualizedPct'])
  return facts([
    [
      'Intrinsic value per share',
      amountWith(asFiniteNumber(value?.['valuePerShare']), textOf(value?.['currency'])),
    ],
    [
      'Method',
      method === null
        ? null
        : (VALUATION_METHOD_LABELS[method as keyof typeof VALUATION_METHOD_LABELS] ?? method),
    ],
    ['Valued on', dayOf(value?.['asOf'])],
    ['Valuation notes', textOf(value?.['notes'])],
    ['Reason for the last revision', textOf(note['revisionReason'])],
    ['Buy zone', zoneText],
    ['Buy zone rationale', textOf(zone?.['rationaleNote'])],
    ['Expected annual return', pct === undefined ? null : `${pct} %`],
    ['Horizon in years', asFiniteNumber(ret?.['horizonYears'])],
    ['Return notes', textOf(ret?.['notes'])],
  ])
}

const INDICATORS = [
  ['pe', 'P/E'],
  ['fcfYield', 'Free cash flow yield %'],
  ['roic', 'Return on invested capital %'],
  ['debtToEbitda', 'Debt / EBITDA'],
  ['revenueCagr5y', 'Revenue growth, 5-year CAGR %'],
  ['ownerEarningsYield', 'Owner earnings yield %'],
] as const

const researchMarkdown = (note: Row, tagNames: ReadonlyMap<unknown, unknown>): string => {
  const status = textOf(note['status'])
  const tags = (asArray(note['tags']) ?? [])
    .map((tag) => tagNames.get(rowId(tag)))
    .filter((name): name is string => typeof name === 'string')
  const indicators = asRecord(note['indicators'])
  const scenarios = rowsOf(note['scenarios'])
  const checklist = rowsOf(note['checklistItems'])
  const updates = rowsOf(note['updates'])
  const lines = [
    `# ${textOf(note['company']) ?? 'Untitled note'}`,
    facts([
      ['Ticker', textOf(note['ticker'])],
      ['Quote symbol', textOf(note['quoteSymbol'])],
      [
        'Status',
        status === null ? null : (RESEARCH_STATUS_LABELS[status as ResearchStatus] ?? status),
      ],
      ['Tags', tags.length === 0 ? null : tags.join(', ')],
      ['Last changed', dayOf(note['updatedAt'])],
    ]) ?? '',
    ...section('Description', textOf(note['description'])),
    ...section('Thesis', markdownOf(note['thesis'])),
    ...section('Bull case', markdownOf(note['bullCase'])),
    ...section('Bear case', markdownOf(note['bearCase'])),
    ...section('Valuation', valuationSection(note)),
    ...section(
      'Scenarios',
      scenarios.length === 0
        ? null
        : table(
            ['Scenario', 'Value per share', 'Probability %', 'Note'],
            scenarios.map((row) => [
              textOf(row['name']),
              asFiniteNumber(row['valuePerShare']),
              asFiniteNumber(row['probabilityPct']),
              textOf(row['note']),
            ]),
          ),
    ),
    ...section(
      'Indicators',
      facts(INDICATORS.map(([key, label]) => [label, asFiniteNumber(indicators?.[key])])),
    ),
    ...section(
      'Checklist',
      checklist.length === 0
        ? null
        : checklist
            .map((item) => {
              const comment = textOf(item['note'])
              const mark = item['checked'] === true ? 'x' : ' '
              return `- [${mark}] ${textOf(item['label']) ?? ''}${comment === null || comment === '' ? '' : ` — ${comment}`}`
            })
            .join('\n'),
    ),
    ...section(
      'Updates',
      updates.length === 0
        ? null
        : updates
            .map((update) => {
              const price = asFiniteNumber(update['priceAtUpdate'])
              const heading = `### ${dayOf(update['date']) ?? ''}${price === undefined ? '' : ` (price ${price})`}`
              return `${heading}\n\n${textOf(update['note']) ?? ''}`
            })
            .join('\n\n'),
    ),
  ]
  return `${lines.filter((line) => line !== '').join('\n\n')}\n`
}

export { markdownOf, researchMarkdown, researchPath, slugOf }
