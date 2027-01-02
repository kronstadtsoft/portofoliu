import {
  type HistoryNotice,
  historyHoldingField,
  MAX_TRADE_ROWS,
  type PlannedRow,
  TRANSACTION_TYPE_LABELS,
  type TradeOutlook,
} from '@portfolio/shared'
import { data, Form, redirect } from 'react-router'
import { controlClass, FailureNotice, SelectField, TextareaField } from '../components/form'
import { Quantity } from '../components/holdings-ledger'
import { FindSymbolsButton, ListingNote, LookupNotice } from '../components/isin-lookup'
import { ListFileField } from '../components/list-file-field'
import { RouteErrorBoundary } from '../components/route-error'
import { SheetNotice, useSheets } from '../components/sheet-notice'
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
import { counted, rich, said, t } from '../i18n/text'
import { cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { formatDay, formatSignedPct } from '../lib/formats'
import { importHistory, type Review } from '../lib/history-import.server'
import { AS_LAST_TIME, columnOptions, markOptions, PICK_A_MARK } from '../lib/holdings-import'
import {
  type AskedIsins,
  askedAfter,
  FIND_HINT,
  type IsinLookup,
  isinsToFind,
} from '../lib/isin-lookup'
import { symbolFinder } from '../lib/isin-lookup.server'
import { HELD_DIRECTLY, HELD_DIRECTLY_LABEL } from '../lib/ledger-fields'
import type { SheetRead } from '../lib/list-files'
import { rawText } from '../lib/list-upload.server'
import {
  ADD,
  ALIKE,
  CAN_ADD,
  draftIdOf,
  NEW_KIND_OPTIONS,
  type NewHolding,
  newKindField,
  newSymbolField,
  unpriced,
} from '../lib/new-holdings'
import { type FormFailure, NO_FAILURE } from '../lib/payload-errors'
import { refreshAfterSave } from '../lib/portfolio.server'
import { CURRENCY_OPTIONS } from '../lib/select-options'
import type { RowFailure } from '../lib/transactions.server'
import {
  fitsHistory,
  historyNameColumn,
  historySelects,
  historySummary,
  orderOptions,
  PICK_AN_ORDER,
  READ_AGAIN,
  type ReadHistory,
  ROW_PROBLEM_TEXT,
  readFrom,
} from '../lib/transactions-import'
import type { Route } from './+types/transactions.import'

function noticeText(notice: HistoryNotice): string {
  return notice.code === 'partly-saved'
    ? t('Saved {saved} of {count}.', {
        saved: notice.saved,
        count: counted(notice.of, 'transaction', 'transactions'),
      })
    : READ_AGAIN
}

export function meta() {
  return [{ title: t('Import transactions — Portofoliu') }]
}

interface Shown {
  readonly text: string
  readonly failure: FormFailure
  readonly review: Review | null
  readonly sheet: SheetRead | null
  readonly notice: string | null
  readonly lookup: IsinLookup | null
  /** The ISINs that another search would leave out. */
  readonly asked: AskedIsins
  /** Why a row was not saved, by its place in the list. */
  readonly failures: ReadonlyMap<number, RowFailure>
}

const shown = (text: string, over: Partial<Shown>): Shown => ({
  text,
  failure: NO_FAILURE,
  review: null,
  sheet: null,
  notice: null,
  lookup: null,
  asked: new Map(),
  failures: new Map(),
  ...over,
})

export async function action({ request, context }: Route.ActionArgs) {
  const { env, ctx } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  const refuse = (
    failure: FormFailure,
    review: Review | null = null,
    text = rawText(form),
    sheet: SheetRead | null = null,
    lookup: IsinLookup | null = null,
  ) =>
    data(shown(text, { failure, review, sheet, lookup, asked: askedAfter(form, lookup) }), {
      status: 400,
    })

  return keepingDraft(async () => {
    const answer = await importHistory(
      cms,
      form,
      () => {
        ctx.waitUntil(refreshAfterSave(env, request))
      },
      symbolFinder(env, request),
    )
    switch (answer.kind) {
      case 'refused':
        return refuse(answer.failure, answer.review, answer.text, answer.sheet, answer.lookup)
      case 'saved':
        throw redirect(`/transactions?imported=${answer.count}`)
      default:
        return data(
          shown(answer.review.list.text, {
            review: answer.review,
            sheet: answer.sheet,
            notice: answer.notice === null ? null : noticeText(answer.notice),
            lookup: answer.lookup,
            asked: askedAfter(form, answer.lookup),
            failures: answer.failures,
          }),
        )
    }
  }, refuse)
}

export const ErrorBoundary = RouteErrorBoundary

function FileStep({ text }: { text: string }) {
  const busy = useBusy()
  return (
    <div className="max-w-xl space-y-5">
      <input type="hidden" name={CAN_ADD} value="1" />
      <ListFileField
        label={t('Excel, CSV or PDF file')}
        fitOf={fitsHistory}
        nameColumn={historyNameColumn}
        hint={t(
          'The history of transactions from your broker; at XTB that is the report of cash operations. In a file with several sheets or tables, the one whose headings fit best is read. Up to {MAX_TRADE_ROWS} rows.',
          { MAX_TRADE_ROWS },
        )}
      />
      <TextareaField
        label={t('Or paste the list')}
        name="text"
        rows={6}
        defaultValue={text}
        hint={t(
          'Copied cells from Excel or Google Sheets work too. Include the row with the headings.',
        )}
      />
      <div className="flex gap-3">
        <Button name="intent" value="check" disabled={busy}>
          {busy ? t('Checking…') : t('Check the list')}
        </Button>
        <ButtonLink to="/transactions" variant="quiet">
          {t('Cancel')}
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
      <legend className={`mb-3 ${KICKER}`}>{t('How the list is read')}</legend>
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
          label={t('Dates look like')}
          name="dayOrder"
          defaultValue={reading.dayOrder ?? ''}
          options={orderOptions(reading.dayOrder)}
        />
        <SelectField
          label={t('Numbers look like')}
          name="decimalMark"
          defaultValue={reading.decimalMark ?? ''}
          options={markOptions(reading.decimalMark)}
        />
        <SelectField
          label={t('Currency if not written')}
          name="currency"
          defaultValue={reading.currency}
          options={CURRENCY_OPTIONS}
        />
      </div>
      <p className="max-w-xl text-xs text-ink-faint">
        {t(
          'The total is what a purchase cost with its fees, or what a sale brought after them. Pick a fee only when the total leaves it out.',
        )}
      </p>
      {list.feesNotAdded.length === 0 ? null : (
        <Notice tone="warn">
          {t(
            'Not added to the amounts: {value}. That is right when the total already includes them.',
            { value: list.feesNotAdded.join(', ') },
          )}
        </Notice>
      )}
      {list.remembered ? <Notice>{said(AS_LAST_TIME)}</Notice> : null}
      {reading.dayOrder === null ? <Notice tone="warn">{said(PICK_AN_ORDER)}</Notice> : null}
      {reading.decimalMark === null ? <Notice tone="warn">{said(PICK_A_MARK)}</Notice> : null}
    </fieldset>
  )
}

function HoldingFields({ list, choices }: Pick<Review, 'list' | 'choices'>) {
  if (list.instruments.length === 0) {
    return null
  }
  const alike = new Map(list.newHoldings.map((one) => [one.place, one.alike]))
  const labelWithout = (place: number) =>
    alike.has(place)
      ? alike.get(place) === true
        ? t('Pick one')
        : t('Not in your ledger')
      : t('Leave out')
  return (
    <fieldset className="space-y-4">
      <legend className={`mb-3 ${KICKER}`}>{t('Which holding each one is')}</legend>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list.instruments.map(({ key, label, rows, holdingId }, place) => (
          <div key={key}>
            <input type="hidden" name="instrument" value={key} />
            <SelectField
              label={label}
              name={historyHoldingField(place)}
              defaultValue={String(holdingId ?? '')}
              options={[{ value: '', label: labelWithout(place) }, ...choices]}
              hint={counted(rows, 'row', 'rows')}
            />
          </div>
        ))}
      </div>
      {list.instruments.every(
        ({ holdingId }, place) => holdingId !== null || alike.has(place),
      ) ? null : (
        <p className="max-w-xl text-sm text-ink-soft">
          {rich(
            'Transactions belong to a holding. One that is left out and has no purchase here, or sells more than it buys, cannot be added from this list: <a>add the holding</a> first, then check the list again.',
            { a: (inner) => <AccentLink to="/holdings/new">{inner}</AccentLink> },
          )}
        </p>
      )}
    </fieldset>
  )
}

function NewHoldingRow({
  one,
  problem,
  lookup,
  asked,
}: {
  one: NewHolding
  problem: string | undefined
  lookup: IsinLookup | null
  asked: AskedIsins
}) {
  const { place, label, name, isin, symbol, kind, quantity, cost, closedOn, alike, adding } = one
  return (
    <Row>
      <Td>
        <input
          type="checkbox"
          name={ADD}
          value={place}
          defaultChecked={adding}
          aria-label={t('Add {name}', { name })}
          className="size-4 accent-accent"
        />
        {alike ? <input type="hidden" name={ALIKE} value={place} /> : null}
      </Td>
      <Td className="min-w-24 [overflow-wrap:anywhere]">
        {label}
        <div className="mt-1 text-xs text-ink-soft">
          {closedOn === null
            ? rich('Would hold {quantity}', { quantity: <Quantity quantity={quantity} /> })
            : t('Sold completely on {day}', { day: formatDay(closedOn) ?? closedOn })}
          {cost === null ? null : (
            <>
              {' · '}
              {rich('cost {cost}', { cost: <Money {...cost} /> })}
            </>
          )}
        </div>
        {alike && problem === undefined ? (
          <p className="mt-1 text-xs text-flag-ink">
            {t(
              'Your ledger already has a holding like this. Pick it above, or tick this to add another one.',
            )}
          </p>
        ) : null}
        {problem === undefined ? null : <p className="mt-1 text-xs text-down">{said(problem)}</p>}
      </Td>
      <Td flush={true}>
        <input
          name={newSymbolField(place)}
          defaultValue={symbol}
          aria-label={t('Symbol of {name}', { name })}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          className={`${controlClass(problem !== undefined)} min-w-24 font-mono`}
        />
        <ListingNote lookup={lookup} asked={asked} isin={isin} symbol={symbol} />
        <select
          name={newKindField(place)}
          defaultValue={kind}
          aria-label={t('Kind of {name}', { name })}
          className={`${controlClass(false)} mt-2 min-w-24 text-xs`}
        >
          {NEW_KIND_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {said(option.label)}
            </option>
          ))}
        </select>
      </Td>
    </Row>
  )
}

/** What the list names and the ledger does not have, filled in from the trades. */
function NewHoldings({
  list,
  additions,
  accounts,
  lookup,
  asked,
  toFind,
}: Pick<Review, 'list' | 'additions' | 'accounts'> &
  Pick<Shown, 'lookup' | 'asked'> & { toFind: readonly string[] }) {
  if (list.newHoldings.length === 0) {
    return null
  }
  return (
    <section aria-label={t('Holdings to add')} className="space-y-4">
      <h2 className={KICKER}>{t('Holdings to add')}</h2>
      <p className="max-w-xl text-sm text-ink-soft">
        {t(
          'These were not found in your ledger. The ones you tick are added with what the trades leave: compare the quantity with your broker, because a stock split or an older trade can be missing from the list.',
        )}
        {toFind.length === 0 ? null : <> {said(FIND_HINT)}</>}
      </p>
      <div className="max-w-xl">
        <SelectField
          label={t('Account of the new holdings')}
          name="account"
          defaultValue={String(additions.account ?? HELD_DIRECTLY)}
          options={[...accounts, { value: HELD_DIRECTLY, label: HELD_DIRECTLY_LABEL }]}
        />
      </div>
      <Card className="px-4 py-2 sm:px-6">
        <Ledger label={t('Holdings to add')}>
          <LedgerHead>
            <Th>
              <span className="max-sm:sr-only">{t('Add')}</span>
            </Th>
            <Th>{t('Holding')}</Th>
            <Th flush={true}>{t('Symbol and kind')}</Th>
          </LedgerHead>
          <LedgerBody>
            {list.newHoldings.map((one) => (
              <NewHoldingRow
                key={one.place}
                one={one}
                problem={one.adding ? additions.problems.get(one.place) : undefined}
                lookup={lookup}
                asked={asked}
              />
            ))}
          </LedgerBody>
        </Ledger>
      </Card>
    </section>
  )
}

function OutlookLine({ quantity, read }: Pick<TradeOutlook, 'quantity' | 'read'>) {
  if (read.ok) {
    const { rate, yearly } = read.performance
    return rate === null ? (
      t('The trades add up.')
    ) : (
      <>
        {t(
          yearly ? 'The trades add up. Return {rate} a year.' : 'The trades add up. Return {rate}.',
          { rate: formatSignedPct(rate) },
        )}
      </>
    )
  }
  switch (read.gap) {
    case 'quantity':
      return (
        <span className="text-flag-ink">
          {rich(
            'The trades do not lead to the {quantity} you hold, so no return is shown until they do. Is an earlier trade missing?',
            { quantity: <Quantity quantity={quantity} /> },
          )}
        </span>
      )
    case 'no-trades':
      return t('No purchase yet, so no return is shown.')
    case 'currencies':
      return (
        <span className="text-flag-ink">
          {t(
            'The transactions are in more than one currency, and the exchange rate for one of their days is missing, so no return is shown.',
          )}
        </span>
      )
    case 'split':
      return t('A stock split waits for your answer on the Holdings page.')
    default:
      return t('The holding needs a current value before a return is shown.')
  }
}

function Outlooks({ outlooks }: Pick<Review, 'outlooks'>) {
  return outlooks.length === 0 ? null : (
    <section aria-label={t('After the import')} className="space-y-2">
      <h2 className={KICKER}>{t('After the import')}</h2>
      <ul className="space-y-1.5 text-sm text-ink-soft">
        {outlooks.map(({ holdingId, name, added, quantity, read }) => (
          <li key={holdingId}>
            {rich('<span>{name}</span>, {added} new: {outlookLine}', {
              span: (inner) => <span className="font-medium text-ink">{inner}</span>,
              name,
              added,
              outlookLine: <OutlookLine quantity={quantity} read={read} />,
            })}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** A row of a holding that the ledger does not take as it stands. */
const isBlocked = ({ holdingId }: PlannedRow, { problems }: Review['additions']): boolean =>
  holdingId !== null && [...problems.keys()].some((place) => draftIdOf(place) === holdingId)

function Verdict({
  row,
  failure,
  blocked,
}: {
  row: PlannedRow
  failure: string | undefined
  blocked: boolean
}) {
  if (failure !== undefined) {
    return <span className="text-down">{said(failure)}</span>
  }
  if (blocked && row.state === 'new') {
    return <span className="text-down">{t('Its holding cannot be added yet')}</span>
  }
  switch (row.state) {
    case 'new':
      return t('New')
    case 'recorded':
      return <span className="text-ink-faint">{t('Already recorded')}</span>
    case 'left-out':
      return <span className="text-ink-faint">{t('Left out')}</span>
    case 'no-holding':
      return <span className="text-ink-faint">{t('No holding picked')}</span>
    default:
      return <span className="text-ink-faint">{said(ROW_PROBLEM_TEXT[row.state])}</span>
  }
}

function RowsTable({
  rows,
  additions,
  failures,
}: Pick<Review, 'rows' | 'additions'> & Pick<Shown, 'failures'>) {
  return (
    <Card className="px-4 py-2 sm:px-6">
      <Ledger label={t('Rows in the list')}>
        <LedgerHead>
          <Th>
            <span className="max-sm:sr-only">{t('Import')}</span>
          </Th>
          <Th>{t('Transaction')}</Th>
          <Th align="right" collapse="sm">
            {t('Quantity')}
          </Th>
          <Th align="right">{t('Amount')}</Th>
          <Th flush={true} collapse="lg">
            {t('What happens')}
          </Th>
        </LedgerHead>
        <LedgerBody>
          {rows.map((row) => {
            const { at, name, symbol, read, included, state } = row
            const label = symbol || name
            const trade = typeof read === 'object' ? read : null
            const verdict = (
              <Verdict
                row={row}
                failure={failures.get(at)?.message}
                blocked={isBlocked(row, additions)}
              />
            )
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
                        aria-label={t('Import row {value}, {label}', { value: at + 1, label })}
                        className="size-4 accent-accent"
                      />
                    </>
                  ) : null}
                </Td>
                <Td className="min-w-28 [overflow-wrap:anywhere]">
                  {trade === null
                    ? t('Row {value}', { value: at + 1 })
                    : `${said(TRANSACTION_TYPE_LABELS[trade.type])}, ${formatDay(trade.day)}`}
                  {label === '' ? null : <div className="text-xs text-ink-soft">{label}</div>}
                  {trade?.notes === undefined ? null : (
                    <div className="whitespace-pre-line text-xs text-ink-soft">{trade.notes}</div>
                  )}
                  {trade === null || trade.quantity === null ? null : (
                    <div className={`text-xs text-ink-soft ${FOLDED.sm}`}>
                      {rich('Quantity {quantity}', {
                        quantity: <Quantity quantity={trade.quantity} />,
                      })}
                    </div>
                  )}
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
                  {trade?.taxWithheld === undefined ? null : (
                    <div className="text-xs text-ink-soft">
                      {rich('tax {amount}', {
                        amount: <Money amount={trade.taxWithheld} currency={trade.currency} />,
                      })}
                    </div>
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

function ReviewStep({
  review,
  failures,
  lookup,
  asked,
}: { review: Review } & Pick<Shown, 'failures' | 'lookup' | 'asked'>) {
  const busy = useBusy()
  const { list, rows, outlooks, choices, additions, accounts, importId } = review
  const toFind = isinsToFind(unpriced(list.newHoldings), asked)
  const fresh = rows.filter((row) => row.state === 'new')
  const blocked = fresh.filter((row) => isBlocked(row, additions)).length
  const saves = fresh.length - blocked
  return (
    // Remounted for each answer, so that every field starts from the list as it was read.
    <div key={`${importId}.${saves}.${review.readingKey}`} className="space-y-6">
      <input type="hidden" name="text" value={list.text} />
      <input type="hidden" name="readFrom" value={readFrom(list.reading.columns)} />
      <input type="hidden" name="importId" value={importId} />
      <input type="hidden" name="readingKey" value={review.readingKey} />
      <input type="hidden" name={CAN_ADD} value="1" />
      <input type="hidden" name="addKey" value={additions.planKey} />
      <ReadingFields list={list} />
      <HoldingFields list={list} choices={choices} />
      <LookupNotice lookup={lookup} />
      <NewHoldings
        list={list}
        additions={additions}
        accounts={accounts}
        lookup={lookup}
        asked={asked}
        toFind={toFind}
      />
      <Outlooks outlooks={outlooks} />
      <RowsTable rows={rows} additions={additions} failures={failures} />
      <p className="text-sm text-ink-soft" role="status">
        {historySummary(rows, blocked)}.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button variant="quiet" name="intent" value="check" disabled={busy}>
          {t('Check again')}
        </Button>
        <FindSymbolsButton asked={asked} toFind={toFind} />
        <Button name="intent" value="save" disabled={busy || saves === 0}>
          {busy
            ? t('Working…')
            : t('Save {count}', { count: counted(saves, 'transaction', 'transactions') })}
        </Button>
        <ButtonLink to="/transactions/import" variant="quiet" reloadDocument={true}>
          {t('Start over')}
        </ButtonLink>
      </div>
    </div>
  )
}

export default function ImportTransactions({ actionData }: Route.ComponentProps) {
  const review = actionData?.review ?? null
  const notice = actionData?.notice ?? null
  const { sheet, keep, readSheet } = useSheets(actionData?.sheet ?? null)
  return (
    <div className="space-y-6">
      <PageHeading kicker={t('From a list')} title={t('Import transactions')} />
      <p className="max-w-xl text-sm leading-relaxed text-ink-soft">
        {rich(
          'Bring in what you bought, sold and received in the past. The holdings you have stay as they are: the list explains how you got to them, so that each one shows its real return. Those you do not have yet can be added from it. You see every row before anything is saved. Your assistant can do this too: <a>give it the statement</a>.',
          { a: (inner) => <AccentLink to="/assistant">{inner}</AccentLink> },
        )}
      </p>
      <Form method="post" encType="multipart/form-data" className="space-y-6" onSubmit={keep}>
        <FailureNotice failure={actionData?.failure ?? NO_FAILURE} />
        <SheetNotice sheet={sheet} readSheet={readSheet} />
        {notice === null ? null : (
          <div role="alert">
            <Notice tone="warn">{notice}</Notice>
          </div>
        )}
        {review === null ? (
          <FileStep text={actionData?.text ?? ''} />
        ) : (
          <ReviewStep
            review={review}
            failures={actionData?.failures ?? new Map()}
            lookup={actionData?.lookup ?? null}
            asked={actionData?.asked ?? new Map()}
          />
        )}
      </Form>
    </div>
  )
}
