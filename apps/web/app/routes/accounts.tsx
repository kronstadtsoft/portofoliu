import {
  ACCOUNT_TYPE_LABELS,
  type AccountScope,
  type AccountType,
  groupTotals,
  inScope,
  isLiabilityKind,
} from '@portfolio/shared'
import { Link } from 'react-router'
import { QuietSection } from '../components/holdings-ledger'
import { RouteErrorBoundary } from '../components/route-error'
import { FOLDED, Ledger, LedgerBody, LedgerHead, Row, Td, Th } from '../components/table'
import {
  AccentLink,
  ButtonLink,
  Card,
  CurrencyChip,
  Dash,
  EmptyState,
  Money,
  NAME_LINK,
  PageHeading,
  QUIET_LINK,
  SavedNotice,
} from '../components/ui'
import { counted, rich, said, t } from '../i18n/text'
import { accountPath } from '../lib/account-scope'
import type { AccountDoc } from '../lib/cms-docs.server'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { holdingCount } from '../lib/formats'
import { HELD_DIRECTLY_LABEL, savedOf } from '../lib/ledger-fields'
import { computePortfolio, type Portfolio } from '../lib/portfolio.server'
import type { Route } from './+types/accounts'

export function meta() {
  return [{ title: t('Accounts — Portofoliu') }]
}

interface AccountRow {
  readonly scope: AccountScope
  readonly name: string
  /** An archived account takes no open holding. */
  readonly archived: boolean
  readonly typeLabel: string | null
  readonly currency: string | null
  readonly institution: string | null
  readonly holdings: number
  readonly worth: number
  readonly unvalued: number
}

/** How many holdings an account has, closed ones included, and what the open ones are worth. */
function figuresIn({ holdings, breakdown }: Portfolio, scope: AccountScope) {
  const { subtotal, unvaluedCount } = groupTotals(
    breakdown.holdings
      .filter((holding) => inScope(holding, scope))
      .map(({ kind, value }) => ({ owed: isLiabilityKind(kind), value })),
  )
  return {
    holdings: holdings.filter((holding) => inScope(holding, scope)).length,
    worth: subtotal,
    unvalued: unvaluedCount,
  }
}

const toRow = (account: AccountDoc, portfolio: Portfolio): AccountRow => ({
  scope: account.id,
  name: account.name,
  archived: account.archived,
  typeLabel: said(ACCOUNT_TYPE_LABELS[account.type as AccountType] ?? '—'),
  currency: account.currency,
  institution: account.institution,
  ...figuresIn(portfolio, account.id),
})

/** The holdings in no account, as one more row. */
function directRow(portfolio: Portfolio): readonly AccountRow[] {
  const figures = figuresIn(portfolio, 'direct')
  return figures.holdings === 0
    ? []
    : [
        {
          scope: 'direct',
          name: said(HELD_DIRECTLY_LABEL),
          archived: false,
          typeLabel: null,
          currency: null,
          institution: null,
          ...figures,
        },
      ]
}

function noticeFor(params: URLSearchParams, accounts: readonly AccountDoc[]): string | null {
  const saved = savedOf(params)
  if (saved === null) {
    return null
  }
  if (saved.kind === 'deleted') {
    return t('Deleted the account.')
  }
  const name = accounts.find((account) => account.id === saved.id)?.name
  if (name === undefined) {
    return null
  }
  return saved.kind === 'added' ? t('Added {name}.', { name }) : t('Updated {name}.', { name })
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const portfolio = await computePortfolio(cms)
  const { accounts } = portfolio
  const rowsOf = (archived: boolean) =>
    accounts
      .filter((account) => account.archived === archived)
      .map((account) => toRow(account, portfolio))
  const open = rowsOf(false)
  return {
    baseCurrency: portfolio.breakdown.baseCurrency,
    open: open.length === 0 ? [] : [...open, ...directRow(portfolio)],
    archived: rowsOf(true),
    notice: noticeFor(new URL(request.url).searchParams, accounts),
  }
}

export const ErrorBoundary = RouteErrorBoundary

function AccountTable({
  rows,
  label,
  baseCurrency,
}: {
  rows: readonly AccountRow[]
  label: string
  baseCurrency: string
}) {
  return (
    <Card className="px-4 sm:px-5">
      <Ledger label={label}>
        <LedgerHead>
          <Th>{t('Account')}</Th>
          <Th collapse="lg">{t('Type')}</Th>
          <Th collapse="lg">{t('Institution')}</Th>
          <Th align="right" collapse="sm">
            {t('Holdings')}
          </Th>
          <Th align="right">{t('Value')}</Th>
          <Th align="right">
            <span className="sr-only">{t('Actions')}</span>
          </Th>
        </LedgerHead>
        <LedgerBody>
          {rows.map((row) => (
            <Row key={row.scope}>
              <Td>
                <span className="flex flex-wrap items-center gap-1.5">
                  <Link
                    to={accountPath(row.scope)}
                    className={`font-medium [overflow-wrap:anywhere] ${NAME_LINK}`}
                  >
                    {row.name}
                  </Link>
                  {row.currency === null ? null : <CurrencyChip code={row.currency} />}
                </span>
                <span className={`mt-0.5 block text-xs text-ink-faint ${FOLDED.lg}`}>
                  {[row.typeLabel, row.institution].filter((part) => part !== null).join(' · ')}
                  <span className={`block ${FOLDED.sm}`}>{holdingCount(row.holdings)}</span>
                </span>
              </Td>
              <Td collapse="lg">{row.typeLabel ?? <Dash />}</Td>
              <Td collapse="lg">{row.institution ?? <Dash />}</Td>
              <Td align="right" collapse="sm">
                <span className="tnum font-mono text-ink-soft">{row.holdings}</span>
              </Td>
              <Td align="right" className="whitespace-nowrap">
                <Money amount={row.worth} currency={baseCurrency} whole={true} />
                {row.unvalued === 0 ? null : (
                  <span className="block text-xs text-flag">
                    {t('{unvaluedCount} not valued', { unvaluedCount: row.unvalued })}
                  </span>
                )}
              </Td>
              <Td align="right">
                <span className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 whitespace-nowrap">
                  {row.archived ? null : (
                    <Link
                      to={`/holdings/new${row.scope === 'direct' ? '' : `?account=${row.scope}`}`}
                      className={QUIET_LINK}
                    >
                      {t('Add holding')}
                    </Link>
                  )}
                  {row.scope === 'direct' ? null : (
                    <Link to={`/accounts/${row.scope}/edit`} className={QUIET_LINK}>
                      {t('Edit')}
                    </Link>
                  )}
                </span>
              </Td>
            </Row>
          ))}
        </LedgerBody>
      </Ledger>
    </Card>
  )
}

export default function Accounts({ loaderData }: Route.ComponentProps) {
  const { open, archived, notice, baseCurrency } = loaderData
  return (
    <div className="space-y-6">
      <PageHeading
        title={t('Accounts')}
        aside={<ButtonLink to="/accounts/new">{t('Add account')}</ButtonLink>}
      />

      {notice === null ? null : <SavedNotice to="/accounts">{notice}</SavedNotice>}

      <p className="text-sm text-ink-soft">
        {rich(
          'An account is where a holding sits: a broker, a bank. Anything held directly needs none. <a>Back to holdings</a>',
          { a: (inner) => <AccentLink to="/holdings">{inner}</AccentLink> },
        )}
      </p>

      {open.length === 0 ? (
        <EmptyState
          title={t('No accounts yet')}
          action={<ButtonLink to="/accounts/new">{t('Create an account')}</ButtonLink>}
        >
          {t('Create one and it appears here. Holdings held directly need none.')}
        </EmptyState>
      ) : (
        <AccountTable rows={open} label={t('Accounts')} baseCurrency={baseCurrency} />
      )}

      {archived.length === 0 ? null : (
        <QuietSection
          summary={t('Archived · {count}', {
            count: counted(archived.length, 'account', 'accounts'),
          })}
        >
          <AccountTable
            rows={archived}
            label={t('Archived accounts')}
            baseCurrency={baseCurrency}
          />
        </QuietSection>
      )}
    </div>
  )
}
