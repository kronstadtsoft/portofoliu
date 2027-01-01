import { type PortfolioReturn, type ReturnFigures, shownOverTime } from '@portfolio/shared'
import { Link, redirect, useSearchParams } from 'react-router'
import { OverTime } from '../components/return-over-time'
import { Gained, IndexPanel, Rate } from '../components/returns'
import { RouteErrorBoundary } from '../components/route-error'
import { Ledger, LedgerBody, LedgerHead, Row, Td, Th } from '../components/table'
import {
  ButtonLink,
  Card,
  ChoiceLinks,
  EmptyState,
  KICKER,
  Money,
  PageHeading,
  QUIET_LINK,
  Stat,
} from '../components/ui'
import { counted, phrase, said, t } from '../i18n/text'
import { accountPath, returnPath, scopesWithReturn } from '../lib/account-scope'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { formatDay } from '../lib/formats'
import { computePortfolio } from '../lib/portfolio.server'
import { LEFT_OUT_LINES } from '../lib/transactions'
import { listTransactions, readReturnIn } from '../lib/transactions.server'
import type { Route } from './+types/return'

export function meta() {
  return [{ title: t('Return — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const params = new URL(request.url).searchParams
  const [portfolio, entries] = await Promise.all([computePortfolio(cms), listTransactions(cms)])
  const scopes = scopesWithReturn(portfolio.holdings, portfolio.accounts, entries)
  const asked = params.get('account')
  const chosen = scopes.find(({ scope }) => String(scope) === asked) ?? null
  // A deleted account would otherwise show the figures of all of them under its address.
  if (asked !== null && chosen === null) {
    throw redirect('/return')
  }
  const { overTime, ...whole } = await readReturnIn(cms, portfolio, entries, {
    scope: chosen?.scope ?? null,
    overTime: true,
  })
  return { ...whole, scopes, chosen, overTime: shownOverTime(overTime, params) }
}

export const ErrorBoundary = RouteErrorBoundary

const staleLine = (stale: number): string | undefined =>
  stale === 0
    ? undefined
    : t('{count} an old price, value or exchange rate.', {
        count: counted(stale, 'holding has', 'holdings have'),
      })

function WholePanel({
  whole,
  currency,
  stale,
}: {
  whole: ReturnFigures
  currency: string
  stale: number
}) {
  const start = formatDay(whole.since)
  return (
    <section
      aria-label={t('Return')}
      className="grid gap-x-6 gap-y-6 min-[30rem]:grid-cols-2 sm:grid-cols-3"
    >
      <Stat
        label={whole.yearly ? t('Return per year') : t('Return')}
        footnote={
          whole.yearly
            ? t('Money-weighted, since {start}: it counts when each amount went in and came out.', {
                start,
              })
            : t('Since {start}, on everything you bought. A yearly figure needs a full year.', {
                start,
              })
        }
      >
        <Rate rate={whole.rate} />
      </Stat>
      <Stat label={t('Gained in total')} footnote={t('Sold, held and received, less fees.')}>
        <Gained amount={whole.total} currency={currency} />
      </Stat>
      <Stat label={t('Worth today')} footnote={staleLine(stale)}>
        <Money amount={whole.value} currency={currency} />
      </Stat>
      <Stat label={t('Bought in total')} footnote={t('Also with money from earlier sales.')}>
        <Money amount={whole.invested} currency={currency} />
      </Stat>
      <Stat label={t('Income')}>
        <Money amount={whole.income} currency={currency} />
      </Stat>
      <Stat label={t('Separate fees')}>
        <Money amount={whole.fees} currency={currency} />
      </Stat>
    </section>
  )
}

function ByHolding({ rows, currency }: { rows: PortfolioReturn['counted']; currency: string }) {
  return (
    <section aria-label={t('By holding')} className="space-y-3">
      <h2 className={KICKER}>{t('By holding')}</h2>
      <Card className="min-w-0 px-4 pb-1 sm:px-5">
        <Ledger label={t('Return by holding')}>
          <LedgerHead>
            <Th>{t('Holding')}</Th>
            <Th align="right">{t('Return')}</Th>
            <Th align="right" flush={true}>
              {t('Gained')}
            </Th>
          </LedgerHead>
          <LedgerBody>
            {rows.map(({ holdingId, name, rate, yearly, total, stale }) => (
              <Row key={holdingId}>
                <Td className="[overflow-wrap:anywhere]">
                  <Link to={`/holdings/${holdingId}/transactions`} className={QUIET_LINK}>
                    {name}
                  </Link>
                  {stale ? (
                    <span className="block text-xs text-flag">{t('Old price or value')}</span>
                  ) : null}
                </Td>
                <Td align="right" className="whitespace-nowrap">
                  <Rate rate={rate} />
                  <span className="block text-xs text-ink-faint">
                    {yearly ? t('per year') : t('in total')}
                  </span>
                </Td>
                <Td align="right" flush={true} className="whitespace-nowrap">
                  <Gained amount={total} currency={currency} />
                </Td>
              </Row>
            ))}
          </LedgerBody>
        </Ledger>
      </Card>
    </section>
  )
}

function LeftOut({ rows }: { rows: PortfolioReturn['leftOut'] }) {
  if (rows.length === 0) {
    return null
  }
  return (
    <section aria-label={t('Not counted')} className="space-y-3">
      <h2 className={KICKER}>{t('Not counted')}</h2>
      <ul className="space-y-2 text-sm">
        {rows.map(({ holdingId, name, gap }) => (
          <li key={holdingId} className="[overflow-wrap:anywhere]">
            <Link to={`/holdings/${holdingId}/transactions`} className={QUIET_LINK}>
              {name}
            </Link>
            <span className="block text-xs text-ink-faint">{said(LEFT_OUT_LINES[gap])}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Says how much of the ledger the figure stands for, before the figure. */
const coverage = ({
  counted: parts,
  leftOut,
}: Pick<PortfolioReturn, 'counted' | 'leftOut'>): string => {
  const base = t('{count} counted, sold ones included.', {
    count: counted(parts.length, 'holding', 'holdings'),
  })
  return leftOut.length === 0
    ? base
    : t('{base} {count} not counted: see why below.', {
        base,
        count: counted(leftOut.length, 'holding is', 'holdings are'),
      })
}

const MOVED_HOLDING = phrase(
  'A holding you moved between accounts counts with its whole history in the account it is in now.',
)

export default function WholeReturn({ loaderData }: Route.ComponentProps) {
  const { currency, whole, counted: parts, leftOut, indexes, scopes, chosen } = loaderData
  const [params] = useSearchParams()
  const compared = { period: params.get('period'), index: params.get('index') }
  return (
    <div className="max-w-3xl space-y-8">
      <PageHeading
        kicker={
          chosen === null ? (
            t('Holdings')
          ) : (
            <Link to={accountPath(chosen.scope)} className={QUIET_LINK}>
              {chosen.name}
            </Link>
          )
        }
        title={t('Return')}
        aside={
          <ButtonLink to="/transactions" variant="quiet">
            {t('Transactions')}
          </ButtonLink>
        }
      />
      {scopes.length < 2 ? null : (
        <ChoiceLinks
          label={t('Account')}
          chosen={String(chosen?.scope ?? '')}
          choices={[
            { key: '', name: t('All accounts'), to: returnPath({ account: null, ...compared }) },
            ...scopes.map(({ scope, name }) => ({
              key: String(scope),
              name,
              to: returnPath({ account: scope, ...compared }),
            })),
          ]}
        />
      )}
      {whole === null ? (
        <EmptyState
          title={t('No return yet')}
          action={<ButtonLink to="/transactions/import">{t('Import from a file')}</ButtonLink>}
        >
          {t(
            'Record what you bought and sold, from the first purchase. This page then shows what your investments returned together, and what the same money would have made in an index.',
          )}
        </EmptyState>
      ) : (
        <>
          <p className="-mt-4 text-xs text-ink-faint">
            {t(
              '{coverage} Debts, and cash without a recorded purchase, are left out. Amounts in another currency are converted at the rate of their day, so exchange rates are part of the return.',
              { coverage: coverage(loaderData) },
            )}
            {chosen === null ? null : ` ${said(MOVED_HOLDING)}`}
          </p>
          <WholePanel
            whole={whole}
            currency={currency}
            stale={parts.filter((part) => part.stale).length}
          />
          <OverTime
            shown={loaderData.overTime}
            yearlyAbove={whole.yearly}
            account={chosen?.scope ?? null}
          />
          <IndexPanel
            subject={t('Your investments')}
            performance={{ ...whole, currency }}
            indexes={indexes}
          />
          {indexes.length > 0 ? null : (
            <p className="text-xs text-ink-soft">
              {t(
                'No comparison with an index is shown. It needs index prices for every day you bought or sold, and an index that would have had enough to pay what you took out.',
              )}
            </p>
          )}
          <ByHolding rows={parts} currency={currency} />
        </>
      )}
      <LeftOut rows={leftOut} />
    </div>
  )
}
