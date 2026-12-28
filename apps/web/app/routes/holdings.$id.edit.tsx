import {
  closeDateProblem,
  hasExposure,
  holdingAlertsPath,
  LIABILITY_KIND,
  plainDecimal,
  toHoldingLifecycle,
} from '@portfolio/shared'
import { data, Form, redirect } from 'react-router'
import { AlertsSection } from '../components/alert-ui'
import { ConfirmDelete, DateField, EditedFrom, FailureNotice, SubmitRow } from '../components/form'
import { HoldingFields } from '../components/holding-form'
import { RouteErrorBoundary } from '../components/route-error'
import { Button, ButtonLink, PageHeading } from '../components/ui'
import { phrase, t } from '../i18n/text'
import { applyAlertIntent, isAlertIntent, readHoldingAlerts } from '../lib/alerts.server'
import { accountOptions, asKind, getSettings, listAccounts } from '../lib/cms-docs.server'
import { asNumber, asRecord, asRelationId, asText } from '../lib/cms-json'
import { type CmsReader, cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { deleteDisclosure } from '../lib/ledger-delete'
import { dependentsOf } from '../lib/ledger-delete.server'
import {
  type Draft,
  dateInputValue,
  dayToIso,
  EDITED_FROM,
  editedFromOf,
  type HoldingRefreshSnapshot,
  holdingBody,
  readForm,
  shouldRefreshHoldingEdit,
  shouldRefreshHoldingReopen,
  textOf,
  todayIso,
} from '../lib/ledger-fields'
import { draftAfter, saveEdited, writeDoc } from '../lib/ledger-write.server'
import { draftOf, NO_FAILURE } from '../lib/payload-errors'
import { refreshAfterSave } from '../lib/portfolio.server'
import { requireRow, requireRowId } from '../lib/row.server'
import type { Route } from './+types/holdings.$id.edit'

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    {
      title: `${loaderData === undefined ? t('Holding') : loaderData.name} — Portofoliu`,
    },
  ]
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
    ...editedFromOf(doc),
    ...money(doc, 'manualValue'),
    ...money(doc, 'costBasis'),
  }
}

const NO_ERRORS = { failure: NO_FAILURE, draft: null, alert: NO_FAILURE }

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const doc = requireRow(await cms.readMaybe(`/api/holdings/${id}?depth=0`))
  const [accounts, settings, alerts, dependents] = await Promise.all([
    listAccounts(cms),
    getSettings(cms),
    readHoldingAlerts(cms, id, doc),
    dependentsOf(cms, 'holding', id),
  ])
  return {
    id,
    name: asText(doc['name']) ?? t('Holding {id}', { id }),
    draft: toDraft(doc),
    kind: asKind(doc['kind']),
    accounts: accountOptions(accounts),
    baseCurrency: settings.baseCurrency,
    closedOn: dateInputValue(asText(doc['closedAt'])),
    today: todayIso(settings.timeZone),
    alerts: alerts.board,
    alertCurrency: alerts.currency ?? settings.baseCurrency,
    deleteLines: deleteDisclosure(dependents),
  }
}

interface StoredHolding extends HoldingRefreshSnapshot {
  readonly manual: { readonly amount: number | null; readonly asOf: string | null }
  readonly ownerId: number | null
}

async function storedHolding(cms: CmsReader, id: string): Promise<StoredHolding> {
  const doc = asRecord(await cms.readMaybe(`/api/holdings/${id}?depth=0`))
  const group = asRecord(doc?.['manualValue'])
  return {
    manual: { amount: asNumber(group?.['amount']), asOf: asText(group?.['asOf']) },
    ownerId: asRelationId(doc?.['owner']),
    closedAt: asText(doc?.['closedAt']),
    valuation: asText(doc?.['valuation']) ?? 'manual',
    lifecycle: toHoldingLifecycle(doc?.['lifecycle']),
    symbol: asText(doc?.['symbol']),
  }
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
    const before = intent === 'reopen' ? await storedHolding(cms, id) : null
    const changed = await writeDoc(cms, `/api/holdings/${id}`, 'PATCH', { closedAt })
    if (!changed.ok) {
      return data({ ...NO_ERRORS, failure: changed.failure }, { status: 400 })
    }
    if (before !== null && shouldRefreshHoldingReopen(before)) {
      ctx.waitUntil(refreshAfterSave(env, before.ownerId ?? changed.owner ?? request))
    }
    throw redirect(`/holdings?saved=${intent === 'reopen' ? 'reopened' : 'closed'}&id=${id}`)
  }

  const stored = await storedHolding(cms, id)
  const read = readForm(() => holdingBody(form, stored.manual, new Date()))
  const saved = read.ok ? await saveEdited(cms, `/api/holdings/${id}`, read.value, form) : read
  if (!saved.ok) {
    return data(
      { ...NO_ERRORS, failure: saved.failure, draft: draftAfter(form, saved) },
      { status: 400 },
    )
  }
  if (
    read.ok &&
    shouldRefreshHoldingEdit(stored, {
      valuation: String(read.value['valuation'] ?? ''),
      lifecycle: toHoldingLifecycle(read.value['lifecycle']),
      symbol: typeof read.value['symbol'] === 'string' ? read.value['symbol'] : null,
    })
  ) {
    ctx.waitUntil(refreshAfterSave(env, stored.ownerId ?? saved.owner ?? request))
  }
  throw redirect(`/holdings?saved=updated&id=${id}`)
}

export const ErrorBoundary = RouteErrorBoundary

const DELETE_ADVICE = phrase(
  'Delete a holding entered by mistake. If you really held it and sold it, close it instead: a closed holding keeps its record.',
)

function CloseSection({ today }: { today: string }) {
  return (
    <section className="space-y-3 border-t border-hairline pt-5">
      <p className="max-w-md text-sm leading-relaxed text-ink-soft">
        {t(
          'Close this holding. It moves to the closed holdings and stops counting toward net worth.',
        )}
      </p>
      <Form method="post" className="flex flex-wrap items-end gap-4">
        <input type="hidden" name="intent" value="close" />
        <DateField label={t('Closed on')} name="closedAt" defaultValue={today} className="w-48" />
        <Button variant="quiet" className="text-down hover:border-down">
          {t('Close holding')}
        </Button>
      </Form>
    </section>
  )
}

function ReopenSection({ closedOn }: { closedOn: string }) {
  return (
    <section className="space-y-3 border-t border-hairline pt-5">
      <p className="max-w-md text-sm leading-relaxed text-ink-soft">
        {t(
          'Closed on {closedOn}. Reopening puts it back among the open holdings and it counts toward net worth again.',
          { closedOn },
        )}
      </p>
      <Form method="post">
        <input type="hidden" name="intent" value="reopen" />
        <Button variant="quiet">{t('Reopen holding')}</Button>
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
        <PageHeading
          kicker={t('Holding')}
          title={loaderData.name}
          aside={
            loaderData.draft['kind'] === LIABILITY_KIND ? undefined : (
              <>
                {hasExposure(loaderData.kind) ? (
                  <ButtonLink to={`/holdings/${loaderData.id}/exposure`} variant="quiet">
                    {t('Sectors and countries')}
                  </ButtonLink>
                ) : null}
                <ButtonLink to={`/holdings/${loaderData.id}/transactions`} variant="quiet">
                  {t('Transactions')}
                </ButtonLink>
              </>
            )
          }
        />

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
          <SubmitRow label={t('Save holding')} busyLabel={t('Saving…')} cancelTo="/holdings" />
        </Form>
      </div>

      <div className="max-w-3xl">
        <AlertsSection
          board={loaderData.alerts}
          currency={loaderData.alertCurrency}
          failure={actionData?.alert ?? NO_FAILURE}
        />
      </div>

      <div className="max-w-xl space-y-6">
        {loaderData.closedOn === '' ? (
          <CloseSection today={loaderData.today} />
        ) : (
          <ReopenSection closedOn={loaderData.closedOn} />
        )}
        <ConfirmDelete
          summary={t('Delete this holding')}
          advice={DELETE_ADVICE}
          lines={loaderData.deleteLines}
        />
      </div>
    </div>
  )
}
