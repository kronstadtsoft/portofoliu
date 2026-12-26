import {
  HOLDING_KIND_LABELS,
  type ImportAnswer,
  type ImportLine,
  type ImportMoney,
  importKind,
  MAX_IMPORT_ROWS,
} from '@portfolio/shared'
import type { ReactNode } from 'react'
import { data, Form, redirect } from 'react-router'
import {
  controlClass,
  FailureNotice,
  FileField,
  SelectField,
  TextareaField,
} from '../components/form'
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
import { accountOptions, getSettings, listAccounts } from '../lib/cms-docs.server'
import { type CmsReader, cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { counted } from '../lib/formats'
import {
  accountIdOf,
  columnOptions,
  columnSelects,
  EMPTY_LIST,
  IMPORT_KIND_OPTIONS,
  type ImportRowDraft,
  kindName,
  MAX_LIST_BYTES,
  markOptions,
  NOT_TEXT,
  NOTHING_CHOSEN,
  PICK_A_MARK,
  PROBLEM_TEXT,
  planSummary,
  type ReadList,
  readKindName,
  readList,
  savesIn,
  symbolName,
  TOO_LONG,
  tooManyRows,
} from '../lib/holdings-import'
import { HELD_DIRECTLY, HELD_DIRECTLY_LABEL, textOf } from '../lib/ledger-fields'
import { type FormFailure, NO_FAILURE, readFailure } from '../lib/payload-errors'
import { refreshAfterSave } from '../lib/portfolio.server'
import { CURRENCY_OPTIONS } from '../lib/select-options'
import type { Route } from './+types/holdings.import'

const CONFLICT = 409

const IMPORT_PATH = '/api/holdings/import'

const NOT_CHECKED = 'The list could not be checked. Try again in a moment.'

const CHANGED =
  'Nothing was saved yet, because something changed since the last check. This is the list as it is now.'

export function meta() {
  return [{ title: 'Import holdings — Portofoliu' }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const accounts = accountOptions(await listAccounts(cms)).filter((account) => !account.archived)
  const wanted = new URL(request.url).searchParams.get('account')
  const first = accounts.find((account) => account.value === wanted) ?? accounts[0]
  return { accounts, account: first?.value ?? HELD_DIRECTLY }
}

const refused = (message: string): FormFailure => ({ message, fields: {} })

const UTF_16_MARKS = ['fffe', 'feff']

/** Reads a file as the text it holds: most lists are UTF-8, and older Excel writes others. */
function decoded(bytes: Uint8Array): string {
  const mark = [...bytes.slice(0, 2)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  if (UTF_16_MARKS.includes(mark)) {
    return new TextDecoder(mark === 'fffe' ? 'utf-16le' : 'utf-16be').decode(bytes)
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // The byte that is `Ł` here is `£` in the Western files, and `Ł` never stands alone.
    return new TextDecoder('windows-1250').decode(bytes).replace(/(?<!\p{L})Ł(?!\p{L})/gu, '£')
  }
}

// Not trimmed: a list may start with an empty heading, which is a tab and nothing before it.
const rawText = (form: FormData): string => String(form.get('text') ?? '')

async function listIn(form: FormData): Promise<string | FormFailure> {
  const file = form.get('file')
  const chosen = file instanceof File && file.size > 0 ? file : null
  if ((chosen?.size ?? rawText(form).length) > MAX_LIST_BYTES) {
    return refused(TOO_LONG)
  }
  const text = chosen === null ? rawText(form) : decoded(await chosen.bytes())
  if (text.includes('\0')) {
    return refused(NOT_TEXT)
  }
  return text.trim() === '' ? refused(EMPTY_LIST) : text
}

type Asked =
  | { readonly ok: true; readonly answer: ImportAnswer }
  | { readonly ok: false; readonly status: number; readonly failure: FormFailure }

async function ask(cms: CmsReader, list: ReadList, planKey?: string): Promise<Asked> {
  const response = await cms.fetch(IMPORT_PATH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId: accountIdOf(list.draft), rows: list.sent, planKey }),
  })
  return response.ok
    ? { ok: true, answer: (await response.json()) as ImportAnswer }
    : {
        ok: false,
        status: response.status,
        failure: await readFailure(response, NOT_CHECKED),
      }
}

interface Shown {
  readonly text: string
  readonly failure: FormFailure
  readonly list: ReadList | null
  readonly answer: ImportAnswer | null
  readonly notice: string | null
  /** Why a row was not saved, by its number in the plan. */
  readonly failures: Readonly<Record<number, string>>
}

const shown = (text: string, over: Partial<Shown>): Shown => ({
  text,
  failure: NO_FAILURE,
  list: null,
  answer: null,
  notice: null,
  failures: {},
  ...over,
})

export async function action({ request, context }: Route.ActionArgs) {
  const { env, ctx } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  const pasted = rawText(form)
  const refuse = (failure: FormFailure, list: ReadList | null = null, text = pasted) =>
    data(shown(text, { failure, list }), { status: 400 })

  return keepingDraft(async () => {
    const text = await listIn(form)
    if (typeof text !== 'string') {
      return refuse(text)
    }
    const { baseCurrency } = await getSettings(cms)
    const list = readList(form, text, baseCurrency)
    if (list.rows.length === 0) {
      return refuse(refused(EMPTY_LIST), null, text)
    }
    if (list.rows.length > MAX_IMPORT_ROWS) {
      return refuse(refused(tooManyRows(list.rows.length)), null, text)
    }
    if (list.sent.length === 0) {
      return refuse(refused(NOTHING_CHOSEN), list, text)
    }
    const planKey = textOf(form, 'planKey')
    const saving = textOf(form, 'intent') === 'save' && planKey !== ''
    const saved = saving ? await ask(cms, list, planKey) : null
    if (saved !== null && !saved.ok && saved.status !== CONFLICT) {
      return refuse(saved.failure, list, text)
    }
    const outcomes = saved?.ok === true ? (saved.answer.outcomes ?? []) : []
    const failures = Object.fromEntries(
      outcomes.flatMap((outcome) => ('failure' in outcome ? [[outcome.row, outcome.failure]] : [])),
    )
    const failed = Object.keys(failures).length
    const count = outcomes.length - failed
    if (count > 0) {
      ctx.waitUntil(refreshAfterSave(env, request))
    }
    if (saved?.ok === true && failed === 0) {
      throw redirect(`/holdings?imported=${count}`)
    }
    const notice =
      saved === null ? null : saved.ok ? `Saved ${count} of ${outcomes.length} rows.` : CHANGED
    const checked = await ask(cms, list)
    // The rows are already saved, or not, whatever became of the check after it.
    return checked.ok
      ? data(shown(text, { list, answer: checked.answer, notice, failures }))
      : data(shown(text, { list, failure: checked.failure, notice, failures }), { status: 400 })
  }, refuse)
}

export const ErrorBoundary = RouteErrorBoundary

function FileStep({
  account,
  accounts,
  text,
}: {
  account: string
  accounts: Route.ComponentProps['loaderData']['accounts']
  text: string
}) {
  const busy = useBusy()
  return (
    <div className="max-w-xl space-y-5">
      <AccountField account={account} accounts={accounts} />
      <FileField
        label="CSV file"
        name="file"
        accept=".csv,.tsv,.txt,text/csv,text/plain"
        hint={`The list of positions from your broker, or a sheet saved as CSV. Up to ${MAX_IMPORT_ROWS} rows.`}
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
        <ButtonLink to="/holdings" variant="quiet">
          Cancel
        </ButtonLink>
      </div>
    </div>
  )
}

function AccountField({
  account,
  accounts,
}: {
  account: string
  accounts: Route.ComponentProps['loaderData']['accounts']
}) {
  return (
    <SelectField
      label="Account"
      name="account"
      defaultValue={account}
      options={[...accounts, { value: HELD_DIRECTLY, label: HELD_DIRECTLY_LABEL }]}
      hint="The list is compared with the open holdings in this account."
    />
  )
}

function ReadingFields({ list }: { list: ReadList }) {
  const options = columnOptions(list.headers)
  return (
    <fieldset className="space-y-4">
      <input type="hidden" name="guessedMark" value={list.guessedMark ?? ''} />
      <legend className={`mb-3 ${KICKER}`}>How the list is read</legend>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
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
          label="Numbers look like"
          name="decimalMark"
          defaultValue={list.draft.decimalMark ?? ''}
          options={markOptions(list.draft.decimalMark)}
        />
        <SelectField
          label="Currency if not written"
          name="currency"
          defaultValue={list.draft.currency}
          options={CURRENCY_OPTIONS}
        />
      </div>
      {list.draft.decimalMark === null ? <Notice tone="warn">{PICK_A_MARK}</Notice> : null}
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
      <Change label="Quantity" to={undefined} {...quantity}>
        {quantityText}
      </Change>
      <Change label="Cost" to={undefined} {...costBasis}>
        {moneyText}
      </Change>
      <Change label="Value" to={undefined} {...manualValue}>
        {moneyText}
      </Change>
      {isNew || line.changes.valuedOn === undefined ? null : <p>Value confirmed today</p>}
    </>
  )
}

function Verdict({ line, failure }: { line: ImportLine | undefined; failure: string | undefined }) {
  if (failure !== undefined) {
    return <span className="text-down">{failure}</span>
  }
  switch (line?.action) {
    case undefined:
      return <span className="text-ink-faint">Left out</span>
    case 'problem':
      return <span className="text-down">{PROBLEM_TEXT[line.problem]}</span>
    case 'unchanged':
      return <span className="text-ink-faint">Already up to date</span>
    case 'update':
      return 'Change'
    case 'create':
      return (
        <>
          New · {HOLDING_KIND_LABELS[importKind(line.holding)]}
          {line.elsewhere.length === 0 ? null : (
            <span className="block text-xs text-flag-ink">You hold it in another account too.</span>
          )}
          {line.unchecked === true ? (
            <span className="block text-xs text-flag-ink">
              The symbol could not be checked just now.
            </span>
          ) : null}
        </>
      )
    default:
      return null
  }
}

function KindField({ at, name, kind, readKind }: Omit<ImportRowDraft, 'symbol' | 'included'>) {
  return (
    <>
      <input type="hidden" name={readKindName(at)} value={readKind ?? ''} />
      <select
        name={kindName(at)}
        defaultValue={kind ?? ''}
        aria-label={`Kind of ${name}`}
        className={`${controlClass(false)} mt-2 min-w-24 text-xs`}
      >
        {IMPORT_KIND_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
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
}: {
  list: ReadList
  lines: ReadonlyMap<number, ImportLine>
  failures: Shown['failures']
}) {
  const sent = list.rows.flatMap((row) => (row.included ? [row.at] : []))
  return (
    <Card className="px-4 py-2 sm:px-6">
      <Ledger label="Rows in the list">
        <LedgerHead>
          <Th>Import</Th>
          <Th>Holding</Th>
          <Th>Symbol and kind</Th>
          <Th align="right" collapse="lg">
            Figures
          </Th>
          <Th flush={true} collapse="lg">
            What happens
          </Th>
        </LedgerHead>
        <LedgerBody>
          {list.rows.map(({ at, name, symbol, kind, readKind, included }) => {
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
                    aria-label={`Import ${name}`}
                    className="size-4 accent-accent"
                  />
                </Td>
                <Td className="min-w-28">
                  {name}
                  <div className={`mt-1 space-y-0.5 text-xs text-ink-soft ${FOLDED.lg}`}>
                    {figures}
                    <div>{verdict}</div>
                  </div>
                </Td>
                <Td>
                  <input
                    name={symbolName(at)}
                    defaultValue={symbol}
                    aria-label={`Symbol of ${name}`}
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    className={`${controlClass(line?.action === 'problem' && line.problem === 'symbol')} min-w-24 font-mono`}
                  />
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
  accounts,
}: {
  list: ReadList
  answer: ImportAnswer | null
  failures: Shown['failures']
  accounts: Route.ComponentProps['loaderData']['accounts']
}) {
  const busy = useBusy()
  const sent = list.rows.filter((row) => row.included)
  const lines = new Map(
    (answer?.lines ?? []).flatMap((line) => {
      const row = sent[line.row - 1]
      return row === undefined ? [] : [[row.at, line] as const]
    }),
  )
  const planKey = answer === null ? '' : answer.planKey
  const saves = savesIn(answer?.lines ?? [])
  return (
    // Remounted for each answer, so that every field starts from the list as it was read.
    <div key={planKey} className="space-y-6">
      <input type="hidden" name="text" value={list.draft.text} />
      <input type="hidden" name="symbolColumn" value={list.draft.columns.symbol ?? ''} />
      <input type="hidden" name="kindColumn" value={list.draft.columns.kind ?? ''} />
      <input type="hidden" name="planKey" value={planKey} />
      <div className="max-w-xl">
        <AccountField account={list.draft.account} accounts={accounts} />
      </div>
      <ReadingFields list={list} />
      <RowsTable list={list} lines={lines} failures={failures} />
      {answer === null ? null : (
        <p className="text-sm text-ink-soft" role="status">
          {planSummary(answer.lines)}.
          {answer.notListed.length === 0 ? null : (
            <span className="mt-1 block text-ink-faint">
              Not in the list, and left as they are:{' '}
              {answer.notListed.map((holding) => holding.name).join(', ')}.
            </span>
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button variant="quiet" name="intent" value="check" disabled={busy}>
          Check again
        </Button>
        <Button name="intent" value="save" disabled={busy || saves === 0}>
          {busy ? 'Working…' : `Save ${counted(saves, 'holding', 'holdings')}`}
        </Button>
        <ButtonLink to="/holdings/import" variant="quiet" reloadDocument={true}>
          Start over
        </ButtonLink>
      </div>
    </div>
  )
}

export default function ImportHoldings({ loaderData, actionData }: Route.ComponentProps) {
  const { accounts } = loaderData
  const list = actionData?.list ?? null
  const notice = actionData?.notice ?? null
  return (
    <div className="space-y-6">
      <PageHeading kicker="From a list" title="Import holdings" />
      <p className="max-w-xl text-sm leading-relaxed text-ink-soft">
        You see what would be added and changed first. Nothing is saved until you say so, and an
        import never closes a holding. Your assistant can do this too:{' '}
        <AccentLink to="/assistant">give it the statement</AccentLink>.
      </p>
      <Form method="post" encType="multipart/form-data" className="space-y-6">
        <FailureNotice failure={actionData?.failure ?? NO_FAILURE} />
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
            accounts={accounts}
          />
        )}
      </Form>
    </div>
  )
}
