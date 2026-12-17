import { RESEARCH_STATUS_LABELS, RESEARCH_STATUSES } from '@portfolio/shared'
import type { ReactNode } from 'react'
import { Form, Link } from 'react-router'
import { ScoreBadge, TagChips } from '../components/research-ui'
import { RouteErrorBoundary } from '../components/route-error'
import { FOLDED, Ledger, LedgerBody, LedgerHead, Row, Td, Th } from '../components/table'
import {
  ButtonLink,
  Card,
  Dash,
  EmptyState,
  Money,
  PageHeading,
  QUIET_LINK,
  SavedNotice,
  StaleFlag,
  StatusPill,
  toneFor,
} from '../components/ui'
import type { BuyZoneGap } from '../lib/buy-zone'
import { getSettings, latestPrices } from '../lib/cms-docs.server'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { formatNumber, formatShortDay, formatSignedPct, formatSince } from '../lib/formats'
import { savedOf } from '../lib/ledger-fields'
import {
  type Entry,
  MARGIN_BASIS_TITLES,
  NUMERIC_FIRST_DESC,
  quoteSymbolsOf,
  type SortKey,
  type SortRef,
  shapeResearchList,
} from '../lib/research-list'
import { readResearchList } from '../lib/research-list.server'
import type { Route } from './+types/research'

export function meta() {
  return [{ title: 'Research — Portofoliu' }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const [{ researchBody, tagsBody }, settings] = await Promise.all([
    readResearchList(cms),
    getSettings(cms),
  ])
  const prices = await latestPrices(cms, quoteSymbolsOf(researchBody))
  const url = new URL(request.url)
  const list = shapeResearchList({
    researchBody,
    tagsBody,
    prices,
    params: url.searchParams,
    staleAfterMinutes: settings.priceStaleAfterMinutes,
    upsideBasis: settings.ledgerUpsideBasis,
    now: new Date(),
  })
  return { ...list, deleted: savedOf(url.searchParams)?.kind === 'deleted' }
}

export const ErrorBoundary = RouteErrorBoundary

function queryString(base: URLSearchParams, changes: Record<string, string>): string {
  const next = new URLSearchParams(base)
  for (const [name, value] of Object.entries(changes)) {
    if (value === '') {
      next.delete(name)
    } else {
      next.set(name, value)
    }
  }
  const text = next.toString()
  return text === '' ? '/research' : `/research?${text}`
}

function tabClass(active: boolean): string {
  return `rounded-full px-3 py-1 text-xs font-medium transition-colors ${
    active ? 'bg-accent-wash text-accent' : 'text-ink-faint hover:text-ink'
  }`
}

type SortParam = SortKey | `-${SortKey}`

function sortParam(key: SortKey, desc: boolean): SortParam {
  return desc ? `-${key}` : key
}

const SORT_OPTIONS: readonly { readonly value: SortParam; readonly label: string }[] = [
  { value: 'company', label: 'Company, A to Z' },
  { value: '-company', label: 'Company, Z to A' },
  { value: '-score', label: 'Checklist, most met first' },
  { value: 'score', label: 'Checklist, fewest met first' },
  { value: '-return', label: 'Expected return, high to low' },
  { value: 'return', label: 'Expected return, low to high' },
  { value: '-zone', label: 'Vs zone, high to low' },
  { value: 'zone', label: 'Vs zone, low to high' },
  { value: '-margin', label: 'Margin of safety, high to low' },
  { value: 'margin', label: 'Margin of safety, low to high' },
]

function SortLink({
  label,
  column,
  sort,
  params,
  align = 'left',
}: {
  label: ReactNode
  column: SortKey
  sort: SortRef
  params: URLSearchParams
  align?: 'left' | 'right'
}) {
  const active = sort.key === column
  const nextDesc = active ? !sort.desc : NUMERIC_FIRST_DESC.includes(column)
  return (
    <Link
      to={queryString(params, { sort: sortParam(column, nextDesc) })}
      className={`inline-flex items-center gap-1 transition-colors hover:text-ink ${
        align === 'right' ? 'flex-row-reverse' : ''
      } ${active ? 'text-ink' : ''}`}
    >
      {label}
      <span aria-hidden={true} className={active ? '' : 'opacity-0'}>
        {sort.desc ? '↓' : '↑'}
      </span>
      {active ? <span className="sr-only">{sort.desc ? 'descending' : 'ascending'}</span> : null}
    </Link>
  )
}

function PriceCell({ entry }: { entry: Entry }) {
  const { lastPrice, quoteSymbol } = entry
  if (lastPrice === null) {
    return (
      <span
        className="text-ink-faint"
        title={
          quoteSymbol === null
            ? 'Give the note a symbol to price it'
            : `Waiting for the first price on ${quoteSymbol}`
        }
      >
        —
      </span>
    )
  }
  const tradedOn = formatShortDay(lastPrice.fetchedAt)
  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <Money amount={lastPrice.price} currency={lastPrice.currency} className="text-sm" />
      {tradedOn === null ? null : <span className="text-xs text-ink-faint">traded {tradedOn}</span>}
    </span>
  )
}

function QuoteStaleFlag({ entry }: { entry: Entry }) {
  const since = entry.lastPrice?.stale === true ? formatSince(entry.lastPrice.checkedAt) : null
  return since === null ? null : (
    <span className="mt-1.5 block">
      <StaleFlag since={since} />
    </span>
  )
}

function ZoneCell({ gap }: { gap: BuyZoneGap | null }) {
  if (gap === null) {
    return (
      <span className="text-ink-faint" title="Needs a buy zone and a price in the same currency">
        —
      </span>
    )
  }
  if (gap.inside) {
    return (
      <span className="text-sm text-up" title="The latest price sits inside the buy zone">
        In zone
      </span>
    )
  }
  return (
    <span
      className={`tnum font-mono text-sm ${toneFor(gap.pct)}`}
      title="From the latest price to the nearest edge of the buy zone"
    >
      {formatSignedPct(gap.pct)}
    </span>
  )
}

/** The zone gap where its column is folded away, said in words rather than a bare figure. */
function FoldedZone({ gap }: { gap: BuyZoneGap | null }) {
  if (gap === null) {
    return null
  }
  if (gap.inside) {
    return <span className="text-up">in buy zone</span>
  }
  return (
    <span className="text-ink-faint">
      <span className={`tnum font-mono ${toneFor(gap.pct)}`}>{formatSignedPct(gap.pct)}</span> vs
      zone
    </span>
  )
}

/** Too long a header for a narrow column; the phone gets the short form. */
function MarginLabel() {
  return (
    <span>
      <span className="sm:hidden">Margin</span>
      <span className="max-sm:hidden">Margin of safety</span>
    </span>
  )
}

function FilterBar({
  filters,
  sort,
  params,
  tags,
}: {
  filters: { status: string; tag: string; query: string }
  sort: SortRef
  params: URLSearchParams
  tags: readonly { id: number; name: string }[]
}) {
  const filtering = filters.status !== '' || filters.tag !== '' || filters.query !== ''
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
      <nav aria-label="Filter by status" className="flex flex-wrap gap-1">
        <Link to={queryString(params, { status: '' })} className={tabClass(filters.status === '')}>
          All
        </Link>
        {RESEARCH_STATUSES.map((status) => (
          <Link
            key={status}
            to={queryString(params, { status })}
            className={tabClass(filters.status === status)}
          >
            {RESEARCH_STATUS_LABELS[status]}
          </Link>
        ))}
      </nav>
      <Form method="get" className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
        <label className="block basis-full sm:basis-auto lg:hidden">
          <span className="sr-only">Sort by</span>
          <select
            key={sortParam(sort.key, sort.desc)}
            name="sort"
            defaultValue={sortParam(sort.key, sort.desc)}
            onChange={(event) => {
              event.currentTarget.form?.requestSubmit()
            }}
            className="w-full rounded-md border border-hairline bg-surface px-2.5 py-1.5 text-sm transition-colors"
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        {filters.status === '' ? null : (
          <input type="hidden" name="status" value={filters.status} />
        )}
        <label className="block flex-1 basis-full sm:basis-auto">
          <span className="sr-only">Search company or ticker</span>
          <input
            type="search"
            name="q"
            defaultValue={filters.query}
            placeholder="Company or ticker"
            className="w-full rounded-md border border-hairline bg-surface px-3 py-1.5 text-sm transition-colors placeholder:text-ink-faint sm:w-44"
          />
        </label>
        <label className="block">
          <span className="sr-only">Filter by tag</span>
          <select
            name="tag"
            defaultValue={filters.tag}
            className="rounded-md border border-hairline bg-surface px-2.5 py-1.5 text-sm transition-colors"
          >
            <option value="">All tags</option>
            {tags.map((tag) => (
              <option key={tag.id} value={String(tag.id)}>
                {tag.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="rounded-md border border-hairline px-3 py-1.5 text-sm text-ink-soft transition-colors hover:border-ink-faint hover:text-ink"
        >
          Apply
        </button>
        {filtering ? (
          <Link to="/research" className={QUIET_LINK}>
            Clear
          </Link>
        ) : null}
      </Form>
    </div>
  )
}

function NothingHere({ total }: { total: number }) {
  return (
    <EmptyState
      className="text-center"
      title={total === 0 ? 'No research notes yet' : 'No notes match these filters'}
      action={
        total === 0 ? (
          <ButtonLink to="/research/new">Write the first note</ButtonLink>
        ) : (
          <Link to="/research" className="text-sm text-accent underline underline-offset-2">
            Clear the filters
          </Link>
        )
      }
    >
      {total === 0
        ? 'A note carries a thesis, a checklist and a value per share. It is worth starting one long before it is finished.'
        : 'Widen the status, tag or search and the list fills back in.'}
    </EmptyState>
  )
}

export default function Research({ loaderData }: Route.ComponentProps) {
  const { entries, total, tags, filters, sort } = loaderData
  const params = new URLSearchParams()
  if (filters.status !== '') {
    params.set('status', filters.status)
  }
  if (filters.tag !== '') {
    params.set('tag', filters.tag)
  }
  if (filters.query !== '') {
    params.set('q', filters.query)
  }
  params.set('sort', sortParam(sort.key, sort.desc))

  return (
    <div className="space-y-6">
      <PageHeading
        kicker="Research notes"
        title="Research"
        aside={
          <>
            <span className="tnum font-mono text-xs text-ink-faint">
              {entries.length === total ? total : `${entries.length} of ${total}`} notes
            </span>
            <ButtonLink to="/research/new">New note</ButtonLink>
          </>
        }
      />

      {loaderData.deleted ? <SavedNotice to="/research">Deleted the note.</SavedNotice> : null}

      <FilterBar filters={filters} sort={sort} params={params} tags={tags} />

      {entries.length === 0 ? (
        <NothingHere total={total} />
      ) : (
        <Card className="px-4 sm:px-5">
          <Ledger label="Research notes">
            <LedgerHead>
              <Th>
                <SortLink label="Company" column="company" sort={sort} params={params} />
              </Th>
              <Th collapse="lg">Status</Th>
              <Th align="right" collapse="lg">
                <SortLink
                  label="Checklist"
                  column="score"
                  sort={sort}
                  params={params}
                  align="right"
                />
              </Th>
              <Th align="right" collapse="lg">
                <SortLink
                  label="Expected"
                  column="return"
                  sort={sort}
                  params={params}
                  align="right"
                />
              </Th>
              <Th align="right" collapse="sm">
                Price
              </Th>
              <Th align="right" collapse="lg">
                <SortLink label="Vs zone" column="zone" sort={sort} params={params} align="right" />
              </Th>
              <Th align="right" flush={true}>
                <SortLink
                  label={<MarginLabel />}
                  column="margin"
                  sort={sort}
                  params={params}
                  align="right"
                />
              </Th>
            </LedgerHead>
            <LedgerBody>
              {entries.map((entry) => (
                <Row key={entry.id}>
                  <Td>
                    <Link
                      to={`/research/${entry.id}`}
                      className="font-medium underline-offset-2 hover:underline"
                    >
                      {entry.company}
                    </Link>
                    {entry.ticker === null ? null : (
                      <span className="ml-2 font-mono text-xs text-ink-faint">{entry.ticker}</span>
                    )}
                    <QuoteStaleFlag entry={entry} />
                    <span
                      className={`mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs ${FOLDED.lg}`}
                    >
                      <StatusPill status={entry.status} />
                      {entry.scoreTotal === 0 ? null : (
                        <span className="text-ink-faint">
                          checklist{' '}
                          <ScoreBadge score={{ met: entry.score, total: entry.scoreTotal }} />
                        </span>
                      )}
                      {entry.expectedReturn === null ? null : (
                        <span className={`tnum font-mono ${toneFor(entry.expectedReturn)}`}>
                          {formatSignedPct(entry.expectedReturn)} a year
                        </span>
                      )}
                      <FoldedZone gap={entry.zone} />
                    </span>
                    {entry.tags.length === 0 ? null : (
                      <span className="mt-1.5 block">
                        <TagChips tags={entry.tags} />
                      </span>
                    )}
                  </Td>
                  <Td collapse="lg">
                    <StatusPill status={entry.status} />
                  </Td>
                  <Td align="right" collapse="lg">
                    <ScoreBadge score={{ met: entry.score, total: entry.scoreTotal }} />
                  </Td>
                  <Td align="right" collapse="lg">
                    {entry.expectedReturn === null ? (
                      <Dash />
                    ) : (
                      <span
                        className={`tnum font-mono text-sm ${toneFor(entry.expectedReturn)}`}
                        title="Expected annualized return"
                      >
                        {formatSignedPct(entry.expectedReturn)}
                      </span>
                    )}
                  </Td>
                  <Td align="right" collapse="sm">
                    <PriceCell entry={entry} />
                  </Td>
                  <Td align="right" collapse="lg">
                    <ZoneCell gap={entry.zone} />
                  </Td>
                  <Td align="right" flush={true}>
                    {entry.margin === null ? (
                      <span className="text-ink-faint" title="Needs a price and a value per share">
                        —
                      </span>
                    ) : (
                      <span
                        className={`tnum font-mono text-sm ${toneFor(entry.margin)}`}
                        title={MARGIN_BASIS_TITLES[entry.marginBasis]}
                      >
                        {formatNumber(entry.margin, 1)}%
                        {entry.marginBasis === 'ev' ? (
                          <span className="ml-1 text-[0.7em] text-ink-faint">EV</span>
                        ) : null}
                      </span>
                    )}
                  </Td>
                </Row>
              ))}
            </LedgerBody>
          </Ledger>
        </Card>
      )}
    </div>
  )
}
