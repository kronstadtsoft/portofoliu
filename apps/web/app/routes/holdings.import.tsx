import {
  HOLDING_KIND_LABELS,
  type HoldingsNotice,
  type ImportAnswer,
  type ImportLine,
  type ImportMoney,
  importKind,
  kindName,
  MAX_IMPORT_ROWS,
  readKindName,
  symbolName,
} from '@portfolio/shared'
import type { ReactNode } from 'react'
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
import { counted, phrase, rich, said, t } from '../i18n/text'
import { accountOptions, listAccounts } from '../lib/cms-docs.server'
import { cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import {
  AS_LAST_TIME,
  columnOptions,
  columnSelects,
  fitsHoldings,
  holdingsNameColumn,
  IMPORT_KIND_OPTIONS,
  type ImportRowDraft,
  markOptions,
  PICK_A_MARK,
  PROBLEM_TEXT,
  planSummary,
  type ReadList,
  savesIn,
  sentRows,
} from '../lib/holdings-import'
import { importHoldings } from '../lib/holdings-import.server'
import {
  type AskedIsins,
  askedAfter,
  askedIn,
  FIND_HINT,
  type IsinLookup,
  isinsToFind,
} from '../lib/isin-lookup'
import { symbolFinder } from '../lib/isin-lookup.server'
import { HELD_DIRECTLY, HELD_DIRECTLY_LABEL } from '../lib/ledger-fields'
import type { SheetRead } from '../lib/list-files'
import { rawText } from '../lib/list-upload.server'
import { type FormFailure, NO_FAILURE } from '../lib/payload-errors'
import { refreshAfterSave } from '../lib/portfolio.server'
import { CURRENCY_OPTIONS } from '../lib/select-options'
import type { Route } from './+types/holdings.import'

const CHANGED = phrase(
  'This save stopped before it began, because something changed since the last check. This is the list as it is now.',
)

/** In this form an empty choice is no choice yet, so what no account holds has a word of its own. */
const DIRECT = 'direct'

export function meta() {
  return [{ title: t('Import holdings — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const accounts = accountOptions(await listAccounts(cms)).filter((account) => !account.archived)
  const wanted = new URL(request.url).searchParams.get('account')
  const named = accounts.find((account) => account.value === wanted)
  // With several accounts the member says which one: a wrong guess would change another broker's.
  const only = accounts.length > 1 ? null : (accounts[0]?.value ?? HELD_DIRECTLY)
  return { accounts, account: named?.value ?? only }
}

interface Shown {
  readonly text: string
  readonly failure: FormFailure
  readonly list: ReadList | null
  readonly sheet: SheetRead | null
  readonly answer: ImportAnswer | null
  readonly notice: string | null
  readonly lookup: IsinLookup | null
  /** The ISINs that another search would leave out. */
  readonly asked: AskedIsins
  /** Why a row was not saved, by its number in the plan. */
  readonly failures: Readonly<Record<number, string>>
}

const shown = (text: string, over: Partial<Shown>): Shown => ({
  text,
  failure: NO_FAILURE,
  list: null,
  sheet: null,
  answer: null,
  notice: null,
  lookup: null,
  asked: new Map(),
  failures: {},
  ...over,
})

function noticeText(notice: HoldingsNotice | null): string | null {
  if (notice === null) {
    return null
  }
  return notice.code === 'partly-saved'
    ? t('Saved {count} of {length} rows.', { count: notice.saved, length: notice.of })
    : said(CHANGED)
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env, ctx } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  if (form.get('account') === DIRECT) {
    form.set('account', HELD_DIRECTLY)
  }
  const pasted = rawText(form)
  const refuse = (failure: FormFailure, over: Partial<Shown> = {}, text = pasted) =>
    data(shown(text, { failure, ...over }), { status: 400 })

  return keepingDraft(async () => {
    const step = await importHoldings(
      cms,
      form,
      () => {
        ctx.waitUntil(refreshAfterSave(env, request))
      },
      symbolFinder(env, request),
    )
    if (step.kind === 'saved') {
      throw redirect(`/holdings?imported=${step.count}`)
    }
    const { list, sheet, failure } = step
    if (step.kind === 'refused') {
      return refuse(failure, { list, sheet, asked: askedIn(form) }, step.text)
    }
    const { text } = step.list.draft
    const { answer, failures, lookup } = step
    const asked = askedAfter(form, lookup)
    const kept = { list, sheet, notice: noticeText(step.notice), lookup, asked, failures }
    return answer === null ? refuse(failure, kept, text) : data(shown(text, { ...kept, answer }))
  }, refuse)
}

export const ErrorBoundary = RouteErrorBoundary

function FileStep({
  account,
  accounts,
  text,
}: {
  account: string | null
  accounts: Route.ComponentProps['loaderData']['accounts']
  text: string
}) {
  const busy = useBusy()
  return (
    <div className="max-w-xl space-y-5">
      <AccountField account={account} accounts={accounts} />
      <ListFileField
        label={t('Excel, CSV or PDF file')}
        fitOf={fitsHoldings}
        nameColumn={holdingsNameColumn}
        hint={t(
          'The list of positions from your broker. In a file with several sheets or tables, the one whose headings fit best is read. Up to {MAX_IMPORT_ROWS} rows.',
          { MAX_IMPORT_ROWS },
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
        <ButtonLink to="/holdings" variant="quiet">
          {t('Cancel')}
        </ButtonLink>
      </div>
    </div>
  )
}

/** `account` is null until the member has said which one. */
function AccountField({
  account,
  accounts,
}: {
  account: string | null
  accounts: Route.ComponentProps['loaderData']['accounts']
}) {
  return (
    <SelectField
      label={t('Account')}
      name="account"
      required={true}
      defaultValue={account === null ? '' : account || DIRECT}
      options={[
        ...(account === null ? [{ value: '', label: t('Pick one') }] : []),
        ...accounts,
        { value: DIRECT, label: HELD_DIRECTLY_LABEL },
      ]}
      hint={t('The list is compared with the open holdings in this account.')}
    />
  )
}

function ReadingFields({ list }: { list: ReadList }) {
  const options = columnOptions(list.headers)
  return (
    <fieldset className="space-y-4">
      <input type="hidden" name="guessedMark" value={list.guessedMark ?? ''} />
      <legend className={`mb-3 ${KICKER}`}>{t('How the list is read')}</legend>
      <div className="grid grid-cols-2 items-end gap-4 lg:grid-cols-4">
        {columnSelects(list.draft).map(({ name, label, value }) => (
          <SelectField
            key={name}
            label={label}
            name={name}
            defaultValue={value}
            options={options}
          />
        ))}
        <SelectField
          label={t('Numbers look like')}
          name="decimalMark"
          defaultValue={list.draft.decimalMark ?? ''}
          options={markOptions(list.draft.decimalMark)}
        />
        <SelectField
          label={t('Currency if not written')}
          name="currency"
          defaultValue={list.draft.currency}
          options={CURRENCY_OPTIONS}
        />
      </div>
      {list.remembered ? <Notice>{said(AS_LAST_TIME)}</Notice> : null}
      {list.draft.decimalMark === null ? <Notice tone="warn">{said(PICK_A_MARK)}</Notice> : null}
    </fieldset>
  )
}

function Change<T>({
  label,
  from = null,
  to,
  children,
}: {
  label: string
  from?: T | null
  to: T | null | undefined
  children: (figure: T) => ReactNode
}) {
  if (to === null || to === undefined) {
    return null
  }
  return (
    <p>
      {label} {from === null ? null : <>{children(from)} → </>}
      {children(to)}
    </p>
  )
}

const quantityText = (quantity: number) => <Quantity quantity={quantity} />

const moneyText = (money: ImportMoney) => <Money {...money} />

function Figures({ line }: { line: Extract<ImportLine, { action: 'create' | 'update' }> }) {
  const isNew = line.action === 'create'
  const { quantity, costBasis, manualValue } = isNew
    ? {
        quantity: { to: line.holding.quantity },
        costBasis: { to: line.holding.costBasis },
        manualValue: { to: line.holding.manualValue },
      }
    : line.changes
  return (
    <>
      <Change label={t('Quantity')} to={undefined} {...quantity}>
        {quantityText}
      </Change>
      <Change label={t('Cost')} to={undefined} {...costBasis}>
        {moneyText}
      </Change>
      <Change label={t('Value')} to={undefined} {...manualValue}>
        {moneyText}
      </Change>
      {isNew || line.changes.valuedOn === undefined ? null : <p>{t('Value confirmed today')}</p>}
    </>
  )
}

function Verdict({ line, failure }: { line: ImportLine | undefined; failure: string | undefined }) {
  if (failure !== undefined) {
    return <span className="text-down">{said(failure)}</span>
  }
  switch (line?.action) {
    case undefined:
      return <span className="text-ink-faint">{t('Left out')}</span>
    case 'problem':
      return <span className="text-down">{said(PROBLEM_TEXT[line.problem])}</span>
    case 'unchanged':
      return <span className="text-ink-faint">{t('Already up to date')}</span>
    case 'update':
      return (
        <>
          {t('Change')}
          {line.costKept === true ? (
            <span className="block text-xs text-flag-ink">
              {t(
                'The list gives no cost, so the cost stays as it was. Correct it if it changed with the quantity.',
              )}
            </span>
          ) : null}
        </>
      )
    case 'create':
      return (
        <>
          {
            <>
              {t('New · {kind}', { kind: said(HOLDING_KIND_LABELS[importKind(line.holding)]) })}
              {line.elsewhere.length === 0 ? null : (
                <span className="block text-xs text-flag-ink">
                  {t('You hold it in another account too.')}
                </span>
              )}
              {line.unchecked === true ? (
                <span className="block text-xs text-flag-ink">
                  {t('The symbol could not be checked just now.')}
                </span>
              ) : null}
            </>
          }
        </>
      )
    default:
      return null
  }
}

function KindField({
  at,
  name,
  kind,
  readKind,
}: Omit<ImportRowDraft, 'symbol' | 'isin' | 'included'>) {
  return (
    <>
      <input type="hidden" name={readKindName(at)} value={readKind ?? ''} />
      <select
        name={kindName(at)}
        defaultValue={kind ?? ''}
        aria-label={t('Kind of {name}', { name })}
        className={`${controlClass(false)} mt-2 min-w-24 text-xs`}
      >
        {IMPORT_KIND_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {said(option.label)}
          </option>
        ))}
      </select>
    </>
  )
}

function RowsTable({
  list,
  lines,
  failures,
  lookup,
  asked,
}: {
  list: ReadList
  lines: ReadonlyMap<number, ImportLine>
  lookup: IsinLookup | null
  asked: AskedIsins
  failures: Shown['failures']
}) {
  const sent = sentRows(list)
  return (
    <Card className="px-4 py-2 sm:px-6">
      <Ledger label={t('Rows in the list')}>
        <LedgerHead>
          <Th>
            <span className="max-sm:sr-only">{t('Import')}</span>
          </Th>
          <Th>{t('Holding')}</Th>
          <Th>{t('Symbol and kind')}</Th>
          <Th align="right" collapse="lg">
            {t('Figures')}
          </Th>
          <Th flush={true} collapse="lg">
            {t('What happens')}
          </Th>
        </LedgerHead>
        <LedgerBody>
          {list.rows.map(({ at, name, symbol, isin, kind, readKind, included }) => {
            const line = lines.get(at)
            const failure = failures[sent.indexOf(at) + 1]
            const figures =
              line?.action === 'create' || line?.action === 'update' ? (
                <Figures line={line} />
              ) : null
            const verdict = <Verdict line={line} failure={failure} />
            return (
              <Row key={at}>
                <Td>
                  <input
                    type="checkbox"
                    name="include"
                    value={at}
                    defaultChecked={included}
                    aria-label={t('Import {name}', { name })}
                    className="size-4 accent-accent"
                  />
                </Td>
                <Td className="min-w-24 [overflow-wrap:anywhere]">
                  {name}
                  {isin === null || isin === name ? null : (
                    <div className="mt-1 font-mono text-xs text-ink-faint">{isin}</div>
                  )}
                  <div className={`mt-1 space-y-0.5 text-xs text-ink-soft ${FOLDED.lg}`}>
                    {figures}
                    <div>{verdict}</div>
                  </div>
                </Td>
                <Td>
                  <input
                    name={symbolName(at)}
                    defaultValue={symbol}
                    aria-label={t('Symbol of {name}', { name })}
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    className={`${controlClass(line?.action === 'problem' && line.problem === 'symbol')} min-w-24 font-mono`}
                  />
                  <ListingNote lookup={lookup} asked={asked} isin={isin} symbol={symbol} />
                  {/* An import never changes the kind of a holding that is already there. */}
                  {line?.action === 'update' || line?.action === 'unchanged' ? null : (
                    <KindField at={at} name={name} kind={kind} readKind={readKind} />
                  )}
                </Td>
                <Td align="right" collapse="lg" className="whitespace-nowrap">
                  {figures ?? <Dash />}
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
  list,
  answer,
  failures,
  lookup,
  asked,
  accounts,
}: Pick<Shown, 'failures' | 'lookup' | 'asked'> & {
  list: ReadList
  answer: ImportAnswer | null
  accounts: Route.ComponentProps['loaderData']['accounts']
}) {
  const busy = useBusy()
  const sent = sentRows(list)
  const lines = new Map(
    (answer?.lines ?? []).flatMap((line) => {
      const at = sent[line.row - 1]
      return at === undefined ? [] : [[at, line] as const]
    }),
  )
  const planKey = answer === null ? '' : answer.planKey
  const saves = savesIn(answer?.lines ?? [])
  const toFind = isinsToFind(list.findable, asked)
  return (
    // Remounted for each answer, so that every field starts from the list as it was read.
    <div key={planKey} className="space-y-6">
      <input type="hidden" name="text" value={list.draft.text} />
      <input type="hidden" name="isinColumn" value={list.draft.columns.isin ?? ''} />
      <input type="hidden" name="symbolColumn" value={list.draft.columns.symbol ?? ''} />
      <input type="hidden" name="kindColumn" value={list.draft.columns.kind ?? ''} />
      <input type="hidden" name="planKey" value={planKey} />
      <div className="max-w-xl">
        <AccountField account={list.draft.account} accounts={accounts} />
      </div>
      <ReadingFields list={list} />
      {list.rows.some(({ isin, symbol }) => isin !== null && symbol === '') ? (
        <Notice tone="warn">
          {t(
            'Some rows have an ISIN and no symbol. Type the symbol to follow the price. You do it once: the next import remembers it.',
          )}
          {toFind.length === 0 ? null : <> {said(FIND_HINT)}</>}
        </Notice>
      ) : null}
      <LookupNotice lookup={lookup} />
      <RowsTable list={list} lines={lines} failures={failures} lookup={lookup} asked={asked} />
      {answer === null ? null : (
        <p className="text-sm text-ink-soft" role="status">
          {planSummary(answer.lines)}.
          {answer.notListed.length === 0 ? null : (
            <span className="mt-1 block text-ink-faint">
              {t('Not in the list, and left as they are: {value}.', {
                value: answer.notListed
                  .map((holding) => holding.name)
                  .join(', ')
                  .replace(/\.$/u, ''),
              })}
            </span>
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button variant="quiet" name="intent" value="check" disabled={busy}>
          {t('Check again')}
        </Button>
        <FindSymbolsButton asked={asked} toFind={toFind} />
        <Button name="intent" value="save" disabled={busy || saves === 0}>
          {busy
            ? t('Working…')
            : t('Save {count}', { count: counted(saves, 'holding', 'holdings') })}
        </Button>
        <ButtonLink to="/holdings/import" variant="quiet" reloadDocument={true}>
          {t('Start over')}
        </ButtonLink>
      </div>
    </div>
  )
}

export default function ImportHoldings({ loaderData, actionData }: Route.ComponentProps) {
  const { accounts } = loaderData
  const list = actionData?.list ?? null
  const notice = actionData?.notice ?? null
  const { sheet, keep, readSheet } = useSheets(actionData?.sheet ?? null)
  return (
    <div className="space-y-6">
      <PageHeading kicker={t('From a list')} title={t('Import holdings')} />
      <p className="max-w-xl text-sm leading-relaxed text-ink-soft">
        {rich(
          'You see what would be added and changed first. Nothing is saved until you say so, and an import never closes a holding. Your assistant can do this too: <a>give it the statement</a>.',
          { a: (inner) => <AccentLink to="/assistant">{inner}</AccentLink> },
        )}
      </p>
      <Form method="post" encType="multipart/form-data" className="space-y-6" onSubmit={keep}>
        <FailureNotice failure={actionData?.failure ?? NO_FAILURE} />
        <SheetNotice sheet={sheet} readSheet={readSheet} />
        {notice === null ? null : <Notice tone="warn">{notice}</Notice>}
        {list === null ? (
          <FileStep
            account={loaderData.account}
            accounts={accounts}
            text={actionData?.text ?? ''}
          />
        ) : (
          <ReviewStep
            list={list}
            answer={actionData?.answer ?? null}
            failures={actionData?.failures ?? {}}
            lookup={actionData?.lookup ?? null}
            asked={actionData?.asked ?? new Map()}
            accounts={accounts}
          />
        )}
      </Form>
    </div>
  )
}
