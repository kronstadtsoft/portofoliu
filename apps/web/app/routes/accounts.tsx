import { ACCOUNT_TYPE_LABELS, type AccountType } from '@portfolio/shared'
import { Link } from 'react-router'
import { QuietSection } from '../components/holdings-ledger'
import { RouteErrorBoundary } from '../components/route-error'
import { Ledger, LedgerBody, LedgerHead, Row, Td, Th } from '../components/table'
import {
  AccentLink,
  ButtonLink,
  Card,
  CurrencyChip,
  Dash,
  EmptyState,
  PageHeading,
  SavedNotice,
} from '../components/ui'
import { type AccountDoc, asRelationId, listAccounts } from '../lib/cms-docs.server'
import { type CmsReader, cmsReader, readAllPages } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { savedOf } from '../lib/ledger-fields'
import type { Route } from './+types/accounts'

const QUIET_LINK = 'text-xs text-ink-faint underline-offset-2 hover:text-ink hover:underline'

export function meta() {
  return [{ title: 'Accounts — Portofoliu' }]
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
    typeLabel: ACCOUNT_TYPE_LABELS[account.type as AccountType] ?? '—',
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
    return 'Deleted the account.'
  }
  const name = accounts.find((account) => account.id === saved.id)?.name
  if (name === undefined) {
    return null
  }
  return saved.kind === 'added' ? `Added ${name}.` : `Updated ${name}.`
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
          <Th>Account</Th>
          <Th collapse={true}>Type</Th>
          <Th collapse={true}>Institution</Th>
          <Th align="right">Holdings</Th>
          <Th align="right">
            <span className="sr-only">Actions</span>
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
                <span className="mt-0.5 block text-xs text-ink-faint sm:hidden">
                  {row.typeLabel}
                  {row.institution === null ? null : ` · ${row.institution}`}
                </span>
              </Td>
              <Td collapse={true}>{row.typeLabel}</Td>
              <Td collapse={true}>{row.institution ?? <Dash />}</Td>
              <Td align="right">
                <span className="tnum font-mono text-ink-soft">{row.holdings}</span>
              </Td>
              <Td align="right">
                <span className="flex items-center justify-end gap-3">
                  <Link to={`/holdings/new?account=${row.id}`} className={QUIET_LINK}>
                    Add holding
                  </Link>
                  <Link to={`/accounts/${row.id}/edit`} className={QUIET_LINK}>
                    Edit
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
        title="Accounts"
        aside={<ButtonLink to="/accounts/new">Add account</ButtonLink>}
      />

      {notice === null ? null : <SavedNotice to="/accounts">{notice}</SavedNotice>}

      <p className="text-sm text-ink-soft">
        An account is where a holding sits: a broker, a bank. Anything held directly needs none.{' '}
        <AccentLink to="/holdings">Back to holdings</AccentLink>
      </p>

      {open.length === 0 ? (
        <EmptyState
          title="No accounts yet"
          action={<ButtonLink to="/accounts/new">Create an account</ButtonLink>}
        >
          No account yet. Create one and it appears here. Holdings held directly need none.
        </EmptyState>
      ) : (
        <AccountTable rows={open} label="Accounts" />
      )}

      {archived.length === 0 ? null : (
        <QuietSection
          summary={`Archived · ${archived.length} account${archived.length === 1 ? '' : 's'}`}
        >
          <AccountTable rows={archived} label="Archived accounts" />
        </QuietSection>
      )}
    </div>
  )
}
