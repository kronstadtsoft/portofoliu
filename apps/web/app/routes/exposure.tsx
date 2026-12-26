import {
  EXPOSURE_FIELDS,
  type ExposureField,
  exposureLabel,
  exposureSplit,
} from '@portfolio/shared'
import { ShareBars } from '../components/charts'
import { RouteErrorBoundary } from '../components/route-error'
import {
  AccentLink,
  Card,
  EmptyState,
  KICKER,
  Money,
  PageHeading,
  SavedNotice,
} from '../components/ui'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { EXPOSURE_WORDS, NOT_KNOWN } from '../lib/exposure'
import { counted } from '../lib/formats'
import { savedOf } from '../lib/ledger-fields'
import { computePortfolio } from '../lib/portfolio.server'
import { distinctNames } from '../lib/transactions'
import type { Route } from './+types/exposure'

export function meta() {
  return [{ title: 'Sectors and countries — Portofoliu' }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const { breakdown, holdings, accounts } = await computePortfolio(cmsReader(env, request))
  const names = distinctNames(holdings, accounts)
  const saved = savedOf(new URL(request.url).searchParams)
  const split = exposureSplit(
    holdings.map((holding) => ({ ...holding, name: names.get(holding.id) ?? holding.name })),
    new Map(breakdown.holdings.map(({ holdingId, value }) => [holdingId, value])),
  )
  return {
    currency: breakdown.baseCurrency,
    split,
    savedName: names.get(saved?.id ?? 0) ?? null,
    // Built here, since browsers name some countries differently from the server.
    labels: Object.fromEntries(
      EXPOSURE_FIELDS.flatMap((field) =>
        split[field].parts.map(({ key }) => [key, exposureLabel(field, key)]),
      ),
    ),
  }
}

export const ErrorBoundary = RouteErrorBoundary

type Split = Route.ComponentProps['loaderData']['split']

function Side({
  field,
  split,
  labels,
  currency,
}: {
  field: ExposureField
  split: Split
  labels: Readonly<Record<string, string>>
  currency: string
}) {
  const { one, heading } = EXPOSURE_WORDS[field]
  const { parts, unknown } = split[field]
  return (
    <Card className="p-6 max-sm:p-5">
      <h2 className={KICKER}>{heading}</h2>
      <div className="mt-4">
        <ShareBars
          caption={`Your stocks and funds, by ${one}`}
          heading={one}
          currency={currency}
          rows={[
            ...parts.map(({ key, value }) => ({ key, value, name: labels[key] ?? key })),
            ...(unknown > 0 ? [{ key: '', value: unknown, name: NOT_KNOWN, faint: true }] : []),
          ]}
        />
      </div>
    </Card>
  )
}

function Missing({ split, currency }: { split: Split; currency: string }) {
  if (split.missing.length === 0) {
    return null
  }
  return (
    <section aria-label="To describe" className="space-y-3">
      <h2 className={KICKER}>To describe</h2>
      <p className="max-w-xl text-sm text-ink-soft">
        The page of a fund lists its sectors and countries, and you can paste them. A connected
        assistant can do it for you too.
      </p>
      <ul className="space-y-2 text-sm">
        {split.missing.map(({ id, name, value, lacks }) => (
          <li key={id} className="[overflow-wrap:anywhere]">
            <AccentLink to={`/holdings/${id}/exposure`}>{name}</AccentLink>
            <span className="block text-xs text-ink-faint">
              <Money amount={value} currency={currency} whole={true} /> without{' '}
              {lacks.map((field) => EXPOSURE_WORDS[field].heading.toLowerCase()).join(' and ')}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function Exposure({ loaderData }: Route.ComponentProps) {
  const { split, labels, currency, savedName } = loaderData
  return (
    <div className="space-y-8">
      <PageHeading kicker="Holdings" title="Sectors and countries" />
      {savedName === null ? null : <SavedNotice to="/exposure">Updated {savedName}.</SavedNotice>}
      {split.total === 0 ? (
        <EmptyState title="No stock or fund with a value">
          Add a stock or a fund. This page then shows which sectors and countries your money is in.
        </EmptyState>
      ) : (
        <>
          <p className="-mt-4 max-w-2xl text-xs text-ink-faint">
            <Money amount={split.total} currency={currency} whole={true} /> in stocks and funds, by
            the shares you wrote for each. Property, bonds, cash and the rest are left out.
            {split.unvalued === 0
              ? null
              : ` ${counted(split.unvalued, 'holding has', 'holdings have')} no value today and ${split.unvalued === 1 ? 'is' : 'are'} not counted.`}
          </p>
          <div className="grid items-start gap-6 lg:grid-cols-2">
            {EXPOSURE_FIELDS.map((field) => (
              <Side key={field} field={field} split={split} labels={labels} currency={currency} />
            ))}
          </div>
          <Missing split={split} currency={currency} />
        </>
      )}
    </div>
  )
}
