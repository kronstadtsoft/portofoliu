import { ACCOUNT_TYPE_LABELS, type AccountType } from '@portfolio/shared'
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
  PageHeading,
  QUIET_LINK,
  SavedNotice,
} from '../components/ui'
import { counted, rich, said, t } from '../i18n/text'
import { type AccountDoc, listAccounts } from '../lib/cms-docs.server'
import { asRelationId } from '../lib/cms-json'
import { type CmsReader, cmsReader, readAllPages } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { savedOf } from '../lib/ledger-fields'
import type { Route } from './+types/accounts'

export function meta() {
  return [{ title: t('Accounts — Portofoliu') }]
}

async function holdingCounts(cms: CmsReader): Promise<ReadonlyMap<number, number>> {
  const { docs } = await readAllPages(cms, '/api/holdings', {
    depth: '0',
    'select[account]': 'true',
  })
  const counts = new Map<number, number>()
  for (const doc of docs) {
    const id = asRelationId(doc['account'])
    if (id !== null) {
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
  }
  return counts
}

interface AccountRow {
  readonly id: number
  readonly name: string
  readonly typeLabel: string
  readonly currency: string | null
  readonly institution: string | null
  readonly holdings: number
}

function toRow(account: AccountDoc, counts: ReadonlyMap<number, number>): AccountRow {
  return {
    id: account.id,
    name: account.name,
    typeLabel: said(ACCOUNT_TYPE_LABELS[account.type as AccountType] ?? '—'),
    currency: account.currency,
    institution: account.institution,
    holdings: counts.get(account.id) ?? 0,
  }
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
  const [accounts, counts] = await Promise.all([listAccounts(cms), holdingCounts(cms)])
  return {
    open: accounts.filter((account) => !account.archived).map((account) => toRow(account, counts)),
    archived: accounts
      .filter((account) => account.archived)
      .map((account) => toRow(account, counts)),
    notice: noticeFor(new URL(request.url).searchParams, accounts),
  }
}

export const ErrorBoundary = RouteErrorBoundary

function AccountTable({ rows, label }: { rows: readonly AccountRow[]; label: string }) {
  return (
    <Card className="px-4 sm:px-5">
      <Ledger label={label}>
        <LedgerHead>
          <Th>{t('Account')}</Th>
          <Th collapse="lg">{t('Type')}</Th>
          <Th collapse="lg">{t('Institution')}</Th>
          <Th align="right">{t('Holdings')}</Th>
          <Th align="right">
            <span className="sr-only">{t('Actions')}</span>
          </Th>
        </LedgerHead>
        <LedgerBody>
          {rows.map((row) => (
            <Row key={row.id}>
              <Td>
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{row.name}</span>
                  {row.currency === null ? null : <CurrencyChip code={row.currency} />}
                </span>
                <span className={`mt-0.5 block text-xs text-ink-faint ${FOLDED.lg}`}>
                  {row.typeLabel}
                  {row.institution === null ? null : ` · ${row.institution}`}
                </span>
              </Td>
              <Td collapse="lg">{row.typeLabel}</Td>
              <Td collapse="lg">{row.institution ?? <Dash />}</Td>
              <Td align="right">
                <span className="tnum font-mono text-ink-soft">{row.holdings}</span>
              </Td>
              <Td align="right">
                <span className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 whitespace-nowrap">
                  <Link to={`/holdings/new?account=${row.id}`} className={QUIET_LINK}>
                    {t('Add holding')}
                  </Link>
                  <Link to={`/accounts/${row.id}/edit`} className={QUIET_LINK}>
                    {t('Edit')}
                  </Link>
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
  const { open, archived, notice } = loaderData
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
        <AccountTable rows={open} label={t('Accounts')} />
      )}

      {archived.length === 0 ? null : (
        <QuietSection
          summary={t('Archived · {count}', {
            count: counted(archived.length, 'account', 'accounts'),
          })}
        >
          <AccountTable rows={archived} label={t('Archived accounts')} />
        </QuietSection>
      )}
    </div>
  )
}
