import { groupTotals } from '@portfolio/shared'
import { Link } from 'react-router'
import { HoldingTable, QuietSection } from '../components/holdings-ledger'
import { Gained, Rate } from '../components/returns'
import { RouteErrorBoundary } from '../components/route-error'
import {
  AccentLink,
  ButtonLink,
  EmptyState,
  Money,
  PageHeading,
  QUIET_LINK,
  Stat,
} from '../components/ui'
import { counted, said, t } from '../i18n/text'
import { inScope, returnPath, scopeOf } from '../lib/account-scope'
import { noteIdsBySymbol } from '../lib/cms-docs.server'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { formatDay, formatWeight, holdingCount } from '../lib/formats'
import { accountMeta, shapeHoldings } from '../lib/holdings-data'
import { HELD_DIRECTLY_LABEL } from '../lib/ledger-fields'
import { computePortfolio } from '../lib/portfolio.server'
import { notFound } from '../lib/row.server'
import { listTransactions, readReturnIn } from '../lib/transactions.server'
import type { Route } from './+types/accounts.$id'

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData === undefined ? t('Account') : loaderData.name} — Portofoliu` }]
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const scope = scopeOf(params.id)
  if (scope === null) {
    throw notFound()
  }
  const cms = cmsReader(env, request)
  const [portfolio, notes, entries] = await Promise.all([
    computePortfolio(cms),
    noteIdsBySymbol(cms),
    listTransactions(cms),
  ])
  const account = portfolio.accounts.find(({ id }) => id === scope)
  if (scope !== 'direct' && account === undefined) {
    throw notFound()
  }
  const holdings = portfolio.holdings.filter((holding) => inScope(holding, scope))
  const shaped = shapeHoldings({ ...portfolio, holdings }, 'category', notes)
  const groups = [...shaped.groups, ...shaped.archivedGroups]
  const worth = groupTotals(groups.flatMap(({ rows }) => rows))
  const { whole, leftOut } = await readReturnIn(cms, portfolio, entries, { scope })
  return {
    scope,
    name: account?.name ?? said(HELD_DIRECTLY_LABEL),
    about: account === undefined ? [] : accountMeta(account),
    baseCurrency: shaped.baseCurrency,
    archived: account?.archived === true,
    worth,
    owned: shaped.owned,
    gain: shaped.gain,
    whole,
    leftOut: leftOut.length,
    groups,
    closedGroups: shaped.closedGroups,
    closedCount: shaped.closedCount,
    showCost: shaped.showCost,
  }
}

export const ErrorBoundary = RouteErrorBoundary

type Shown = Route.ComponentProps['loaderData']

function Worth({
  worth: { subtotal, gross, owed, unvaluedCount },
  owned,
  baseCurrency,
}: Pick<Shown, 'worth' | 'owned' | 'baseCurrency'>) {
  const share =
    gross > 0 ? t('{share} of everything you own.', { share: formatWeight(gross, owned) }) : null
  const missing = unvaluedCount > 0 ? t('{unvaluedCount} not valued', { unvaluedCount }) : null
  return (
    <Stat
      label={t('Worth today')}
      footnote={
        <>
          {share}
          {owed > 0 ? (
            <span className="block">
              {t('Less what you owe here:')} <Money amount={owed} currency={baseCurrency} />
            </span>
          ) : null}
          {missing === null ? null : <span className="block text-flag">{missing}</span>}
        </>
      }
    >
      <Money amount={subtotal} currency={baseCurrency} />
    </Stat>
  )
}

function Returned({
  scope,
  whole,
  leftOut,
  baseCurrency,
}: Pick<Shown, 'scope' | 'whole' | 'leftOut' | 'baseCurrency'>) {
  if (whole === null) {
    return (
      <Stat
        label={t('Return')}
        footnote={
          <Link to={returnPath({ account: scope })} className={QUIET_LINK}>
            {t('See what it needs')}
          </Link>
        }
      >
        —
      </Stat>
    )
  }
  return (
    <>
      <Stat
        label={whole.yearly ? t('Return per year') : t('Return')}
        footnote={[
          t('Since {start}.', { start: formatDay(whole.since) }),
          ...(leftOut === 0
            ? []
            : [
                t('{count} not counted.', {
                  count: counted(leftOut, 'holding is', 'holdings are'),
                }),
              ]),
        ].join(' ')}
      >
        <Rate rate={whole.rate} />
      </Stat>
      <Stat label={t('Gained in total')} footnote={t('Sold, held and received, less fees.')}>
        <Gained amount={whole.total} currency={baseCurrency} />
      </Stat>
      <Stat label={t('Income')}>
        <Money amount={whole.income} currency={baseCurrency} />
      </Stat>
    </>
  )
}

export default function Account({ loaderData }: Route.ComponentProps) {
  const { scope, name, about, baseCurrency, gain, whole, groups, owned, showCost } = loaderData
  const { closedGroups, closedCount, leftOut, archived } = loaderData
  const table = { baseCurrency, showCost, owned }
  return (
    <div className="space-y-8">
      <PageHeading
        kicker={
          <Link to="/accounts" className={QUIET_LINK}>
            {t('Accounts')}
          </Link>
        }
        title={name}
        aside={
          <div className="flex flex-wrap gap-2">
            {scope === 'direct' ? null : (
              <ButtonLink to={`/accounts/${scope}/edit`} variant="quiet">
                {t('Edit')}
              </ButtonLink>
            )}
            {archived ? null : (
              <ButtonLink to={`/holdings/new${scope === 'direct' ? '' : `?account=${scope}`}`}>
                {t('Add holding')}
              </ButtonLink>
            )}
          </div>
        }
      />
      {about.length === 0 ? null : (
        <p className="-mt-6 text-xs text-ink-faint">{about.join(' · ')}</p>
      )}
      {groups.length === 0 && closedGroups.length === 0 ? (
        <EmptyState title={t('No holdings here yet')}>
          {t('Add one, or open a holding you already have and choose this account.')}
        </EmptyState>
      ) : (
        <>
          <section
            aria-label={t('Figures of this account')}
            className="grid gap-x-6 gap-y-6 min-[30rem]:grid-cols-2 lg:grid-cols-3"
          >
            <Worth {...loaderData} />
            {/* Cash and debts alone have no return to miss. */}
            {whole !== null || leftOut > 0 ? <Returned {...loaderData} /> : null}
            {gain === null ? null : (
              <Stat
                label={t('Gain on cost')}
                footnote={t(
                  'Covers {covered} of {holdingCount}: those with a cost basis in the currency they are valued in, or in {baseCurrency}.',
                  { covered: gain.covered, holdingCount: holdingCount(gain.of), baseCurrency },
                )}
              >
                <Gained amount={gain.amount} currency={baseCurrency} />
              </Stat>
            )}
          </section>
          {whole === null ? null : (
            <p className="text-sm">
              <AccentLink to={returnPath({ account: scope })}>
                {t('Return over time, by holding and against an index')}
              </AccentLink>
            </p>
          )}
          {groups.length === 0 ? null : (
            <HoldingTable {...table} groups={groups} label={t('Holdings in this account')} />
          )}
          {closedCount === 0 ? null : (
            <QuietSection
              summary={t('Closed · {holdingCount}', { holdingCount: holdingCount(closedCount) })}
            >
              <HoldingTable
                {...table}
                groups={closedGroups}
                label={t('Closed holdings')}
                muted={true}
              />
            </QuietSection>
          )}
        </>
      )}
    </div>
  )
}
