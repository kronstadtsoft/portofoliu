import { closeDateProblem, holdingAlertsPath, toHoldingLifecycle } from '@portfolio/shared'
import { data, Form, redirect } from 'react-router'
import { AlertsSection } from '../components/alert-ui'
import { ConfirmDelete, DateField, EditedFrom, FailureNotice, SubmitRow } from '../components/form'
import { HoldingFields } from '../components/holding-form'
import { RouteErrorBoundary } from '../components/route-error'
import { Button, PageHeading } from '../components/ui'
import { holdingWatchBlockedBecause } from '../lib/alerts'
import { applyAlertIntent, isAlertIntent, readAlertBoard } from '../lib/alerts.server'
import {
  accountOptions,
  asRelationId,
  getSettings,
  latestPrices,
  listAccounts,
} from '../lib/cms-docs.server'
import { asNumber, asRecord, asText } from '../lib/cms-json'
import { type CmsReader, cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { plainDecimal } from '../lib/decimal'
import { deleteDisclosure } from '../lib/ledger-delete'
import { dependentsOf } from '../lib/ledger-delete.server'
import {
  type Draft,
  dateInputValue,
  dayToIso,
  EDITED_FROM,
  holdingBody,
  readForm,
  textOf,
  todayIso,
} from '../lib/ledger-fields'
import { draftAfter, saveEdited, writeDoc } from '../lib/ledger-write.server'
import { draftOf, NO_FAILURE } from '../lib/payload-errors'
import { refreshPrices } from '../lib/portfolio.server'
import { requireRow, requireRowId } from '../lib/row.server'
import type { Route } from './+types/holdings.$id.edit'

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData === undefined ? 'Holding' : loaderData.name} — Portofoliu` }]
}

function money(doc: Record<string, unknown>, name: string): Record<string, string> {
  const group = asRecord(doc[name])
  const amount = asNumber(group?.['amount'])
  return {
    [`${name}.amount`]: amount === null ? '' : plainDecimal(amount),
    [`${name}.currency`]: asText(group?.['currency']) ?? '',
  }
}

function toDraft(doc: Record<string, unknown>): Draft {
  const account = asRelationId(doc['account'])
  const multiplier = asNumber(doc['unitMultiplier'])
  return {
    account: account === null ? '' : String(account),
    name: asText(doc['name']) ?? '',
    kind: asText(doc['kind']) ?? 'stock',
    valuation: asText(doc['valuation']) ?? 'manual',
    lifecycle: toHoldingLifecycle(doc['lifecycle']),
    symbol: asText(doc['symbol']) ?? '',
    quantity: plainDecimal(asNumber(doc['quantity']) ?? 1),
    unitMultiplier: plainDecimal(multiplier ?? 1),
    notes: asText(doc['notes']) ?? '',
    [EDITED_FROM]: asText(doc['updatedAt']) ?? '',
    ...money(doc, 'manualValue'),
    ...money(doc, 'costBasis'),
  }
}

const NO_ERRORS = { failure: NO_FAILURE, draft: null, alert: NO_FAILURE }

async function holdingAlerts(cms: CmsReader, id: string, doc: Record<string, unknown>) {
  const blocked = holdingWatchBlockedBecause(doc)
  const symbol = blocked === null ? asText(doc['symbol']) : null
  const prices = await latestPrices(cms, symbol === null ? [] : [symbol])
  const quote = symbol === null ? undefined : prices.get(symbol)
  const quoteCurrency = quote?.currency ?? null
  const board = await readAlertBoard(
    cms,
    { field: 'holding', id },
    new Date(),
    {
      hasSymbol: symbol !== null,
      quoteCurrency,
      quotePrice: quote?.price ?? null,
      hasZone: false,
      zoneCurrency: null,
    },
    blocked,
  )
  return { board, currency: quoteCurrency ?? asText(asRecord(doc['costBasis'])?.['currency']) }
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const doc = requireRow(await cms.readMaybe(`/api/holdings/${id}?depth=0`))
  const [accounts, settings, alerts, dependents] = await Promise.all([
    listAccounts(cms),
    getSettings(cms),
    holdingAlerts(cms, id, doc),
    dependentsOf(cms, 'holding', id),
  ])
  return {
    id,
    name: asText(doc['name']) ?? `Holding ${id}`,
    draft: toDraft(doc),
    accounts: accountOptions(accounts),
    baseCurrency: settings.baseCurrency,
    closedOn: dateInputValue(asText(doc['closedAt'])),
    today: todayIso(),
    alerts: alerts.board,
    alertCurrency: alerts.currency ?? settings.baseCurrency,
    deleteLines: deleteDisclosure(dependents),
  }
}

async function storedManual(
  cms: CmsReader,
  id: string,
): Promise<{ amount: number | null; asOf: string | null }> {
  const doc = asRecord(await cms.readMaybe(`/api/holdings/${id}?depth=0`))
  const group = asRecord(doc?.['manualValue'])
  return { amount: asNumber(group?.['amount']), asOf: asText(group?.['asOf']) }
}

export async function action(args: Route.ActionArgs) {
  const form = await args.request.formData()
  return await keepingDraft(
    () => save(args, form),
    (failure) =>
      isAlertIntent(String(form.get('intent')))
        ? data({ ...NO_ERRORS, alert: failure }, { status: 400 })
        : data({ ...NO_ERRORS, failure, draft: draftOf(form) }, { status: 400 }),
  )
}

async function save({ request, params, context }: Route.ActionArgs, form: FormData) {
  const { env, ctx } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const intent = form.get('intent')

  if (typeof intent === 'string' && isAlertIntent(intent)) {
    const failure = await applyAlertIntent(cms, { field: 'holding', id }, intent, form)
    if (failure !== null) {
      return data({ ...NO_ERRORS, alert: failure }, { status: 400 })
    }
    throw redirect(holdingAlertsPath(id))
  }

  if (intent === 'delete') {
    const removed = await writeDoc(cms, `/api/holdings/${id}`, 'DELETE')
    if (!removed.ok) {
      return data({ ...NO_ERRORS, failure: removed.failure }, { status: 400 })
    }
    throw redirect('/holdings?saved=deleted')
  }

  if (intent === 'close' || intent === 'reopen') {
    const closedAt = intent === 'reopen' ? null : dayToIso(textOf(form, 'closedAt'))
    const problem = intent === 'close' ? closeDateProblem(closedAt, new Date()) : null
    if (problem !== null) {
      return data({ ...NO_ERRORS, failure: { message: problem, fields: {} } }, { status: 400 })
    }
    const changed = await writeDoc(cms, `/api/holdings/${id}`, 'PATCH', { closedAt })
    if (!changed.ok) {
      return data({ ...NO_ERRORS, failure: changed.failure }, { status: 400 })
    }
    throw redirect(`/holdings?saved=${intent === 'reopen' ? 'reopened' : 'closed'}&id=${id}`)
  }

  const stored = await storedManual(cms, id)
  const read = readForm(() => holdingBody(form, stored, new Date()))
  if (!read.ok) {
    return data({ ...NO_ERRORS, failure: read.failure, draft: draftOf(form) }, { status: 400 })
  }
  const body = read.value
  const saved = await saveEdited(cms, `/api/holdings/${id}`, body, form)
  if (!saved.ok) {
    return data(
      { ...NO_ERRORS, failure: saved.failure, draft: draftAfter(form, saved) },
      { status: 400 },
    )
  }
  if (body['valuation'] === 'price-feed') {
    ctx.waitUntil(refreshPrices(env))
  }
  throw redirect(`/holdings?saved=updated&id=${id}`)
}

export const ErrorBoundary = RouteErrorBoundary

const DELETE_ADVICE =
  'Delete a holding entered by mistake. If you really held it and sold it, close it instead: ' +
  'a closed holding keeps its record.'

function CloseSection({ today }: { today: string }) {
  return (
    <section className="space-y-3 border-t border-hairline pt-5">
      <p className="max-w-md text-sm leading-relaxed text-ink-soft">
        Close this holding. It moves to the closed holdings and stops counting toward net worth.
      </p>
      <Form method="post" className="flex flex-wrap items-end gap-4">
        <input type="hidden" name="intent" value="close" />
        <DateField label="Closed on" name="closedAt" defaultValue={today} className="w-48" />
        <Button variant="quiet" className="text-down hover:border-down">
          Close holding
        </Button>
      </Form>
    </section>
  )
}

function ReopenSection({ closedOn }: { closedOn: string }) {
  return (
    <section className="space-y-3 border-t border-hairline pt-5">
      <p className="max-w-md text-sm leading-relaxed text-ink-soft">
        Closed on {closedOn}. Reopening puts it back among the open holdings and it counts toward
        net worth again.
      </p>
      <Form method="post">
        <input type="hidden" name="intent" value="reopen" />
        <Button variant="quiet">Reopen holding</Button>
      </Form>
    </section>
  )
}

export default function EditHolding({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const draft = actionData?.draft ?? loaderData.draft
  return (
    <div className="space-y-8">
      <div className="max-w-xl space-y-6">
        <PageHeading kicker="Holding" title={loaderData.name} />

        <Form method="post" className="space-y-5" key={loaderData.id}>
          <FailureNotice failure={failure} />
          <EditedFrom
            opened={loaderData.draft[EDITED_FROM] ?? ''}
            refused={actionData?.draft ?? null}
          />
          <HoldingFields
            draft={draft}
            errors={failure.fields}
            accounts={loaderData.accounts}
            baseCurrency={loaderData.baseCurrency}
          />
          <SubmitRow label="Save holding" busyLabel="Saving…" cancelTo="/holdings" />
        </Form>
      </div>

      <div className="max-w-3xl">
        <AlertsSection
          board={loaderData.alerts}
          currency={loaderData.alertCurrency}
          failure={actionData?.alert ?? NO_FAILURE}
        />
      </div>

      <div className="max-w-xl">
        {loaderData.closedOn === '' ? (
          <CloseSection today={loaderData.today} />
        ) : (
          <ReopenSection closedOn={loaderData.closedOn} />
        )}
        <ConfirmDelete
          summary="Delete this holding"
          advice={DELETE_ADVICE}
          lines={loaderData.deleteLines}
        />
      </div>
    </div>
  )
}
