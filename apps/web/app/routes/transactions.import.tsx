import {
  heldOf,
  type PerformanceRead,
  performanceOf,
  TRANSACTION_TYPE_LABELS,
} from '@portfolio/shared'
import { data, Form, redirect } from 'react-router'
import { FailureNotice, FileField, SelectField, TextareaField } from '../components/form'
import { Quantity } from '../components/holdings-ledger'
import { RouteErrorBoundary } from '../components/route-error'
import { FOLDED, Ledger, LedgerBody, LedgerHead, Row, Td, Th } from '../components/table'
import {
  AccentLink,
  Button,
  ButtonLink,
  Card,
  Dash,
  KICKER,
  Money,
  Notice,
  PageHeading,
  useBusy,
} from '../components/ui'
import { type CmsReader, cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { counted, formatDay } from '../lib/formats'
import { columnOptions, markOptions, PICK_A_MARK } from '../lib/holdings-import'
import { textOf, todayIso } from '../lib/ledger-fields'
import { listIn, rawText, refused } from '../lib/list-upload.server'
import { type FormFailure, NO_FAILURE } from '../lib/payload-errors'
import { computePortfolio, type Portfolio } from '../lib/portfolio.server'
import { CURRENCY_OPTIONS, type SelectOption } from '../lib/select-options'
import { distinctNames, holdingChoices } from '../lib/transactions'
import { listTransactions, recordHistory } from '../lib/transactions.server'
import {
  EMPTY_HISTORY,
  historySelects,
  historySummary,
  holdingName,
  MAX_TRADE_ROWS,
  NOTHING_TO_SAVE,
  newEntriesIn,
  orderOptions,
  PICK_AN_ORDER,
  type PlannedRow,
  planHistory,
  READ_AGAIN,
  type ReadHistory,
  ROW_PROBLEM_TEXT,
  readFrom,
  readHistory,
  readingKey,
  tooManyTrades,
} from '../lib/transactions-import'
import type { Route } from './+types/transactions.import'

const IMPORT_ID = /^[\w-]{36}$/u

export function meta() {
  return [{ title: 'Import transactions — Portofoliu' }]
}

/** What the trades of one holding say once the list is saved with those already recorded. */
interface Outlook {
  readonly holdingId: number
  readonly name: string
  readonly added: number
  readonly quantity: number
  readonly read: PerformanceRead
}

interface Review {
  readonly list: ReadHistory
  readonly rows: readonly PlannedRow[]
  readonly outlooks: readonly Outlook[]
  readonly choices: readonly SelectOption[]
  readonly importId: string
  readonly readingKey: string
}

interface Shown {
  readonly text: string
  readonly failure: FormFailure
  readonly review: Review | null
  readonly notice: string | null
  /** Why a row was not saved, by its place in the list. */
  readonly failures: ReadonlyMap<number, string>
}

const shown = (text: string, over: Partial<Shown>): Shown => ({
  text,
  failure: NO_FAILURE,
  review: null,
  notice: null,
  failures: new Map(),
  ...over,
})

async function reviewOf(
  cms: CmsReader,
  list: ReadHistory,
  portfolio: Portfolio,
  importId: string,
): Promise<Review> {
  const recorded = await listTransactions(cms)
  const rows = planHistory(list.rows, recorded)
  const added = newEntriesIn(rows)
  const last = Math.max(0, ...recorded.map(({ id }) => id))
  const today = todayIso(portfolio.timeZone)
  const names = distinctNames(portfolio.holdings, portfolio.accounts)
  const outlooks = portfolio.holdings.flatMap((holding): Outlook[] => {
    const own = added.filter(({ holdingId }) => holdingId === holding.id)
    if (own.length === 0) {
      return []
    }
    const entries = [
      ...recorded.filter(({ holdingId }) => holdingId === holding.id),
      ...own.map((entry, place) => ({
        ...entry,
        id: last + 1 + place,
        changesHolding: false,
        notes: null,
        recordedAt: null,
        updatedAt: null,
      })),
    ]
    const held = heldOf(holding, portfolio, entries)
    return [
      {
        holdingId: holding.id,
        name: names.get(holding.id) ?? holding.name,
        added: own.length,
        quantity: held.quantity,
        read: performanceOf(entries, held, today),
      },
    ]
  })
  return {
    list,
    rows,
    outlooks,
    choices: holdingChoices(portfolio.holdings, names, () => null),
    importId,
    readingKey: await readingKey(list.rows),
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  const pasted = rawText(form)
  const refuse = (failure: FormFailure, review: Review | null = null, text = pasted) =>
    data(shown(text, { failure, review }), { status: 400 })

  return keepingDraft(async () => {
    const text = await listIn(form, EMPTY_HISTORY)
    if (typeof text !== 'string') {
      return refuse(text)
    }
    const portfolio = await computePortfolio(cms)
    const list = readHistory(form, text, portfolio.breakdown.baseCurrency, portfolio.holdings)
    if (list.rows.length === 0) {
      return refuse(refused(EMPTY_HISTORY), null, text)
    }
    if (list.rows.length > MAX_TRADE_ROWS) {
      return refuse(refused(tooManyTrades(list.rows.length)), null, text)
    }
    const sentId = textOf(form, 'importId')
    const importId = IMPORT_ID.test(sentId) ? sentId : crypto.randomUUID()
    const review = await reviewOf(cms, list, portfolio, importId)
    const saving = textOf(form, 'intent') === 'save'
    if (!saving || textOf(form, 'readingKey') !== review.readingKey) {
      // A new check can change what a row says, so its rows go by another name.
      return data(
        shown(text, {
          review: { ...review, importId: crypto.randomUUID() },
          notice: saving ? READ_AGAIN : null,
        }),
      )
    }
    const entries = newEntriesIn(review.rows)
    if (entries.length === 0) {
      return refuse(refused(NOTHING_TO_SAVE), review, text)
    }
    const failures = await recordHistory(cms, importId, entries)
    const count = entries.length - failures.size
    if (failures.size === 0) {
      throw redirect(`/transactions?imported=${count}`)
    }
    return data(
      shown(text, {
        // By the same name, so that a row that is still being saved is not saved again.
        review: await reviewOf(cms, list, portfolio, importId),
        notice: `Saved ${count} of ${counted(entries.length, 'transaction', 'transactions')}.`,
        failures,
      }),
    )
  }, refuse)
}

export const ErrorBoundary = RouteErrorBoundary

function FileStep({ text }: { text: string }) {
  const busy = useBusy()
  return (
    <div className="max-w-xl space-y-5">
      <FileField
        label="CSV file"
        name="file"
        accept=".csv,.tsv,.txt,text/csv,text/plain"
        hint={`The history of transactions from your broker, or a sheet saved as CSV. Up to ${MAX_TRADE_ROWS} rows.`}
      />
      <TextareaField
        label="Or paste the list"
        name="text"
        rows={6}
        defaultValue={text}
        hint="Copied cells from Excel or Google Sheets work too. Include the row with the headings."
      />
      <div className="flex gap-3">
        <Button name="intent" value="check" disabled={busy}>
          {busy ? 'Checking…' : 'Check the list'}
        </Button>
        <ButtonLink to="/transactions" variant="quiet">
          Cancel
        </ButtonLink>
      </div>
    </div>
  )
}

function ReadingFields({ list }: { list: ReadHistory }) {
  const { reading } = list
  const options = columnOptions(list.headers)
  return (
    <fieldset className="space-y-4">
      <input type="hidden" name="guessedMark" value={list.guessedMark ?? ''} />
      <input type="hidden" name="guessedOrder" value={list.guessedOrder ?? ''} />
      <legend className={`mb-3 ${KICKER}`}>How the list is read</legend>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {historySelects(list).map(({ name, label, value }) => (
          <SelectField
            key={name}
            label={label}
            name={name}
            defaultValue={value}
            options={options}
          />
        ))}
        <SelectField
          label="Dates look like"
          name="dayOrder"
          defaultValue={reading.dayOrder ?? ''}
          options={orderOptions(reading.dayOrder)}
        />
        <SelectField
          label="Numbers look like"
          name="decimalMark"
          defaultValue={reading.decimalMark ?? ''}
          options={markOptions(reading.decimalMark)}
        />
        <SelectField
          label="Currency if not written"
          name="currency"
          defaultValue={reading.currency}
          options={CURRENCY_OPTIONS}
        />
      </div>
      <p className="max-w-xl text-xs text-ink-faint">
        The total is what a purchase cost with its fees, or what a sale brought after them. Pick a
        fee only when the total leaves it out.
      </p>
      {list.feesNotAdded.length === 0 ? null : (
        <Notice tone="warn">
          Not added to the amounts: {list.feesNotAdded.join(', ')}. That is right when the total
          already includes them.
        </Notice>
      )}
      {reading.dayOrder === null ? <Notice tone="warn">{PICK_AN_ORDER}</Notice> : null}
      {reading.decimalMark === null ? <Notice tone="warn">{PICK_A_MARK}</Notice> : null}
    </fieldset>
  )
}

function HoldingFields({ list, choices }: Pick<Review, 'list' | 'choices'>) {
  if (list.instruments.length === 0) {
    return null
  }
  const options = [{ value: '', label: 'Leave out' }, ...choices]
  return (
    <fieldset className="space-y-4">
      <legend className={`mb-3 ${KICKER}`}>Which holding each one is</legend>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list.instruments.map(({ key, label, rows, holdingId }, place) => (
          <div key={key}>
            <input type="hidden" name="instrument" value={key} />
            <SelectField
              label={label}
              name={holdingName(place)}
              defaultValue={String(holdingId ?? '')}
              options={options}
              hint={counted(rows, 'row', 'rows')}
            />
          </div>
        ))}
      </div>
      {list.instruments.every(({ holdingId }) => holdingId !== null) ? null : (
        <p className="max-w-xl text-sm text-ink-soft">
          Transactions belong to a holding. If one is missing here,{' '}
          <AccentLink to="/holdings/new">add the holding</AccentLink> first, then check the list
          again.
        </p>
      )}
    </fieldset>
  )
}

function OutlookLine({ quantity, read }: Pick<Outlook, 'quantity' | 'read'>) {
  if (read.ok) {
    const { rate, yearly } = read.performance
    return rate === null ? (
      'The trades add up.'
    ) : (
      <>
        The trades add up. Return {rate > 0 ? '+' : ''}
        {rate.toFixed(1)}%{yearly ? ' a year' : ''}.
      </>
    )
  }
  switch (read.gap) {
    case 'quantity':
      return (
        <span className="text-flag-ink">
          The trades do not lead to the <Quantity quantity={quantity} /> you hold, so no return is
          shown until they do. Is an earlier trade missing?
        </span>
      )
    case 'no-trades':
      return 'No purchase yet, so no return is shown.'
    case 'currencies':
      return (
        <span className="text-flag-ink">
          The transactions are in more than one currency, so no return is shown.
        </span>
      )
    case 'split':
      return 'A stock split waits for your answer on the Holdings page.'
    default:
      return 'The holding needs a current value before a return is shown.'
  }
}

function Outlooks({ outlooks }: Pick<Review, 'outlooks'>) {
  return outlooks.length === 0 ? null : (
    <section aria-label="After the import" className="space-y-2">
      <h2 className={KICKER}>After the import</h2>
      <ul className="space-y-1.5 text-sm text-ink-soft">
        {outlooks.map(({ holdingId, name, added, quantity, read }) => (
          <li key={holdingId}>
            <span className="font-medium text-ink">{name}</span>, {added} new:{' '}
            <OutlookLine quantity={quantity} read={read} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function Verdict({ row, failure }: { row: PlannedRow; failure: string | undefined }) {
  if (failure !== undefined) {
    return <span className="text-down">{failure}</span>
  }
  switch (row.state) {
    case 'new':
      return 'New'
    case 'recorded':
      return <span className="text-ink-faint">Already recorded</span>
    case 'left-out':
      return <span className="text-ink-faint">Left out</span>
    case 'no-holding':
      return <span className="text-ink-faint">No holding picked</span>
    default:
      return <span className="text-ink-faint">{ROW_PROBLEM_TEXT[row.state]}</span>
  }
}

function RowsTable({ rows, failures }: Pick<Review, 'rows'> & Pick<Shown, 'failures'>) {
  return (
    <Card className="px-4 py-2 sm:px-6">
      <Ledger label="Rows in the list">
        <LedgerHead>
          <Th>Import</Th>
          <Th>Transaction</Th>
          <Th align="right" collapse="sm">
            Quantity
          </Th>
          <Th align="right">Amount</Th>
          <Th flush={true} collapse="lg">
            What happens
          </Th>
        </LedgerHead>
        <LedgerBody>
          {rows.map((row) => {
            const { at, name, symbol, read, included, state } = row
            const label = symbol || name
            const trade = typeof read === 'object' ? read : null
            const verdict = <Verdict row={row} failure={failures.get(at)} />
            return (
              <Row key={at}>
                <Td>
                  {state === 'new' || state === 'left-out' ? (
                    <>
                      <input type="hidden" name="offered" value={at} />
                      <input
                        type="checkbox"
                        name="include"
                        value={at}
                        defaultChecked={included}
                        aria-label={`Import row ${at + 1}, ${label}`}
                        className="size-4 accent-accent"
                      />
                    </>
                  ) : null}
                </Td>
                <Td className="min-w-28 [overflow-wrap:anywhere]">
                  {trade === null
                    ? `Row ${at + 1}`
                    : `${TRANSACTION_TYPE_LABELS[trade.type]}, ${formatDay(trade.day)}`}
                  {label === '' ? null : <div className="text-xs text-ink-soft">{label}</div>}
                  <div className={`mt-1 text-xs text-ink-soft ${FOLDED.lg}`}>{verdict}</div>
                </Td>
                <Td align="right" collapse="sm">
                  {trade === null || trade.quantity === null ? (
                    <Dash />
                  ) : (
                    <Quantity quantity={trade.quantity} />
                  )}
                </Td>
                <Td align="right" className="whitespace-nowrap">
                  {trade === null ? (
                    <Dash />
                  ) : (
                    <Money amount={trade.amount} currency={trade.currency} />
                  )}
                </Td>
                <Td flush={true} collapse="lg" className="min-w-44">
                  {verdict}
                </Td>
              </Row>
            )
          })}
        </LedgerBody>
      </Ledger>
    </Card>
  )
}

function ReviewStep({ review, failures }: { review: Review } & Pick<Shown, 'failures'>) {
  const busy = useBusy()
  const { list, rows, outlooks, choices, importId } = review
  const saves = rows.filter(({ state }) => state === 'new').length
  return (
    // Remounted for each answer, so that every field starts from the list as it was read.
    <div key={`${importId}.${saves}`} className="space-y-6">
      <input type="hidden" name="text" value={list.text} />
      <input type="hidden" name="readFrom" value={readFrom(list.reading.columns)} />
      <input type="hidden" name="importId" value={importId} />
      <input type="hidden" name="readingKey" value={review.readingKey} />
      <ReadingFields list={list} />
      <HoldingFields list={list} choices={choices} />
      <Outlooks outlooks={outlooks} />
      <RowsTable rows={rows} failures={failures} />
      <p className="text-sm text-ink-soft" role="status">
        {historySummary(rows)}.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button variant="quiet" name="intent" value="check" disabled={busy}>
          Check again
        </Button>
        <Button name="intent" value="save" disabled={busy || saves === 0}>
          {busy ? 'Working…' : `Save ${counted(saves, 'transaction', 'transactions')}`}
        </Button>
        <ButtonLink to="/transactions/import" variant="quiet" reloadDocument={true}>
          Start over
        </ButtonLink>
      </div>
    </div>
  )
}

export default function ImportTransactions({ actionData }: Route.ComponentProps) {
  const review = actionData?.review ?? null
  const notice = actionData?.notice ?? null
  return (
    <div className="space-y-6">
      <PageHeading kicker="From a list" title="Import transactions" />
      <p className="max-w-xl text-sm leading-relaxed text-ink-soft">
        Bring in what you bought, sold and received in the past. Your holdings stay as they are: the
        list explains how you got to them, so that each one shows its real return. You see every row
        before anything is saved.
      </p>
      <Form method="post" encType="multipart/form-data" className="space-y-6">
        <FailureNotice failure={actionData?.failure ?? NO_FAILURE} />
        {notice === null ? null : (
          <div role="alert">
            <Notice tone="warn">{notice}</Notice>
          </div>
        )}
        {review === null ? (
          <FileStep text={actionData?.text ?? ''} />
        ) : (
          <ReviewStep review={review} failures={actionData?.failures ?? new Map()} />
        )}
      </Form>
    </div>
  )
}
