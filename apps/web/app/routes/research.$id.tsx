import { researchAlertsPath } from '@portfolio/shared'
import { Fragment } from 'react'
import { data, Link, redirect } from 'react-router'
import { AlertsSection } from '../components/alert-ui'
import { MarginBar } from '../components/bars'
import { BuyZoneSection } from '../components/buy-zone-ui'
import { Quantity } from '../components/holdings-ledger'
import {
  AddUpdateForm,
  ArtifactList,
  ArtifactUploadForm,
  ChecklistGrid,
  IndicatorGrid,
  SectionTitle,
  TagChips,
  UpdatesTimeline,
} from '../components/research-ui'
import { ValuationTimelineSection } from '../components/revision-timeline'
import { ProseSection } from '../components/richtext'
import { RouteErrorBoundary } from '../components/route-error'
import { AddScenariosForm, ScenarioPanel } from '../components/scenario-ui'
import {
  AccentLink,
  ButtonLink,
  Card,
  Dash,
  Money,
  PageHeading,
  SavedNotice,
  StaleFlag,
  Stat,
  StatusPill,
  toneFor,
} from '../components/ui'
import { rich, said, t } from '../i18n/text'
import { watchBlockedBecause } from '../lib/alerts'
import {
  applyAlertIntent,
  confirmBuyZone,
  isAlertIntent,
  readAlertBoard,
} from '../lib/alerts.server'
import type { ChecklistScore } from '../lib/checklist-items'
import {
  getSettings,
  holdingsOnSymbol,
  latestPrices,
  wasSymbolUnverified,
} from '../lib/cms-docs.server'
import { asRelationId, asText } from '../lib/cms-json'
import { cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { formatDayOf, formatNumber, formatSignedPct, formatSince } from '../lib/formats'
import { savedOf, textOf, todayIso } from '../lib/ledger-fields'
import { type FormFailure, failureText, NO_FAILURE, WRITE_FALLBACK } from '../lib/payload-errors'
import { savedNoticeFor, shapeResearchDetail, uncomparedBecause } from '../lib/research-detail'
import { implausibleValueNote } from '../lib/research-fields'
import { MARGIN_BASIS_TITLES } from '../lib/research-list'
import { readRevisionTimeline } from '../lib/research-revisions.server'
import {
  attachArtifact,
  logUpdate,
  OVERSIZE,
  oversizeRequest,
  removeArtifact,
  seedScenarios,
} from '../lib/research-write.server'
import { requireRow, requireRowId } from '../lib/row.server'
import type { Route } from './+types/research.$id'

const BAD_REQUEST = 400

const TOO_LARGE = 413

const NO_ERRORS = { error: null, updateError: null, zoneError: null, alert: NO_FAILURE }

export function meta({ loaderData }: Route.MetaArgs) {
  const company = loaderData === undefined ? t('Research') : loaderData.company
  return [{ title: t('{company} — Portofoliu', { company }) }]
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const doc = requireRow(await cms.readMaybe(`/api/research/${id}?depth=1`))
  const quoteSymbol = asText(doc['quoteSymbol'])
  const [prices, settings] = await Promise.all([
    latestPrices(cms, quoteSymbol === null ? [] : [quoteSymbol]),
    getSettings(cms),
  ])
  const now = new Date()
  const detail = shapeResearchDetail(
    id,
    doc,
    quoteSymbol === null ? undefined : prices.get(quoteSymbol),
    settings.ledgerUpsideBasis,
    { staleAfterMinutes: settings.priceStaleAfterMinutes, now },
  )
  const paramsUrl = new URL(request.url).searchParams
  const savedKind = savedOf(paramsUrl)?.kind ?? null
  const checkUnverified =
    (savedKind === 'added' || savedKind === 'updated') &&
    quoteSymbol !== null &&
    detail.quote === null
  const currency =
    detail.quote?.currency ?? detail.valuation.currency ?? detail.buyZone?.currency ?? ''
  const [alerts, timeline, unverified, held] = await Promise.all([
    readAlertBoard(
      cms,
      { field: 'research', id },
      now,
      {
        hasSymbol: quoteSymbol !== null,
        quoteCurrency: detail.quote?.currency ?? null,
        quotePrice: detail.quote === null ? null : detail.quote.price,
        hasZone: detail.buyZone !== null,
        zoneCurrency: detail.buyZone?.currency ?? null,
      },
      watchBlockedBecause(quoteSymbol !== null),
    ),
    readRevisionTimeline(cms, {
      id,
      ownerId: asRelationId(doc['owner']),
      quoteSymbol,
      currency: detail.valuation.currency ?? '',
      settings,
    }),
    checkUnverified ? wasSymbolUnverified(cms, quoteSymbol, asText(doc['updatedAt'])) : false,
    quoteSymbol === null ? [] : holdingsOnSymbol(cms, quoteSymbol),
  ])
  return {
    ...detail,
    held,
    alerts,
    alertCurrency: currency,
    timeline,
    notice: savedNoticeFor(
      paramsUrl,
      detail.company,
      alerts.zoneAlertLive,
      unverified ? quoteSymbol : null,
    ),
    today: todayIso(settings.timeZone),
    timeZone: settings.timeZone,
  }
}

export async function action(args: Route.ActionArgs) {
  if (oversizeRequest(args.request)) {
    return data({ ...NO_ERRORS, error: said(OVERSIZE) }, { status: TOO_LARGE })
  }
  const form = await args.request.formData()
  const intent = textOf(form, 'intent')
  return await keepingDraft(
    () => act(args, form, intent),
    (failure) => data(refusalOf(intent, failure), { status: BAD_REQUEST }),
  )
}

// Each form on the page shows its own refusal, next to what was typed in it.
function refusalOf(intent: string, failure: FormFailure) {
  if (isAlertIntent(intent)) {
    return { ...NO_ERRORS, alert: failure }
  }
  const error = failureText(failure, WRITE_FALLBACK)
  if (intent === 'confirm-zone') {
    return { ...NO_ERRORS, zoneError: error }
  }
  return intent === 'update' ? { ...NO_ERRORS, updateError: error } : { ...NO_ERRORS, error }
}

async function act({ request, params, context }: Route.ActionArgs, form: FormData, intent: string) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)

  if (intent === 'confirm-zone') {
    const refused = await confirmBuyZone(cms, id)
    if (refused !== null) {
      return data({ ...NO_ERRORS, zoneError: refused }, { status: BAD_REQUEST })
    }
    throw redirect(`/research/${id}?saved=confirmed`)
  }

  if (isAlertIntent(intent)) {
    const failure = await applyAlertIntent(cms, { field: 'research', id }, intent, form)
    if (failure !== null) {
      return data({ ...NO_ERRORS, alert: failure }, { status: BAD_REQUEST })
    }
    throw redirect(researchAlertsPath(id))
  }

  if (intent === 'scenarios') {
    const refused = await seedScenarios(cms, id)
    if (refused !== null) {
      return data({ ...NO_ERRORS, error: refused }, { status: BAD_REQUEST })
    }
    throw redirect(`/research/${id}/edit`)
  }

  if (intent === 'update') {
    const refused = await logUpdate(cms, id, form)
    if (refused !== null) {
      return data({ ...NO_ERRORS, updateError: refused }, { status: BAD_REQUEST })
    }
    throw redirect(`/research/${id}?saved=logged`)
  }

  if (intent === 'artifact-delete') {
    const refused = await removeArtifact(cms, form)
    if (refused !== null) {
      return data({ ...NO_ERRORS, error: refused }, { status: BAD_REQUEST })
    }
    throw redirect(`/research/${id}?saved=removed`)
  }

  const attached = await attachArtifact(cms, id, form)
  if (attached !== null) {
    return data({ ...NO_ERRORS, error: attached.message }, { status: attached.status })
  }
  throw redirect(`/research/${id}?saved=attached`)
}

export const ErrorBoundary = RouteErrorBoundary

function checklistAside(template: string | null, score: ChecklistScore): string {
  const met = t('{met} of {total} met', { met: score.met, total: score.total })
  return template === null ? met : `${template} · ${met}`
}

function QuoteStaleFlag({
  quote,
  timeZone,
}: {
  quote: Route.ComponentProps['loaderData']['quote']
  timeZone: string
}) {
  const since = quote?.stale === true ? formatSince(quote.checkedAt, timeZone) : null
  return since === null ? null : (
    <p className="mt-3">
      <StaleFlag since={since} />
    </p>
  )
}

function ValuationPanel({ loaderData }: { loaderData: Route.ComponentProps['loaderData'] }) {
  const { valuation, quote, quoteSymbol, comparable, margin, upside, expectedReturn, timeZone } =
    loaderData
  const valueLabel = upside.basis === 'ev' ? t('Expected value') : t('Intrinsic value')
  const implausible = comparable
    ? implausibleValueNote(valuation.valuePerShare, quote?.price ?? null, valuation.currency)
    : null
  const footnotes: string[] = []
  if (valuation.methodLabel !== null) {
    footnotes.push(said(valuation.methodLabel))
  }
  const valuedOn = formatDayOf(valuation.asOf, timeZone)
  if (valuedOn !== null) {
    footnotes.push(t('valued {day}', { day: valuedOn }))
  }
  const pricedOn = quote === null ? null : formatDayOf(quote.fetchedAt, timeZone)
  if (pricedOn !== null) {
    footnotes.push(t('priced {day}', { day: pricedOn }))
  }
  return (
    <Card className="p-6">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-ink-faint">
            {t('Margin of safety')}
          </p>
          {upside.value === null ? (
            <p className="mt-2 max-w-sm text-sm leading-relaxed text-ink-soft">
              {rich(
                'No value per share recorded yet. <a>Write one</a> and the gap to the market price is drawn here.',
                {
                  a: (inner) => (
                    <AccentLink to={`/research/${loaderData.id}/edit`}>{inner}</AccentLink>
                  ),
                },
              )}
            </p>
          ) : (
            <>
              <p
                className={`mt-1.5 font-display text-4xl font-medium tracking-tightest ${toneFor(margin)}`}
              >
                {margin === null ? '—' : formatSignedPct(margin)}
              </p>
              <p className="mt-1 text-xs text-ink-soft">
                {said(MARGIN_BASIS_TITLES[upside.basis])}
              </p>
              <div className="mt-6">
                {quote !== null && comparable ? (
                  <MarginBar
                    price={quote.price}
                    priceCurrency={quote.currency}
                    value={upside.value}
                    valueCurrency={valuation.currency ?? ''}
                    valueLabel={valueLabel}
                  />
                ) : (
                  <p className="text-sm leading-relaxed text-ink-soft">
                    {valueLabel}{' '}
                    <Money
                      market={true}
                      amount={upside.value}
                      currency={valuation.currency ?? ''}
                      className="text-ink"
                    />
                    {uncomparedBecause(quote?.currency ?? null, quoteSymbol)}
                  </p>
                )}
              </div>
              {implausible === null ? null : (
                <p className="mt-4 max-w-prose rounded-md border border-flag px-3 py-2 text-xs font-medium text-flag-ink">
                  {implausible}
                </p>
              )}
              {footnotes.length === 0 ? null : (
                <p className="mt-4 text-xs text-ink-faint">{footnotes.join(' · ')}</p>
              )}
              <QuoteStaleFlag quote={quote} timeZone={timeZone} />
              {valuation.notes === null ? null : (
                <p className="mt-2 max-w-prose text-xs leading-relaxed text-ink-soft">
                  {valuation.notes}
                </p>
              )}
            </>
          )}
          {upside.value === null ? <QuoteStaleFlag quote={quote} timeZone={timeZone} /> : null}
        </div>
        <div className="lg:w-44 lg:border-l lg:border-hairline lg:pl-8">
          <Stat
            label={t('Expected return a year')}
            footnote={
              expectedReturn.horizonYears === null
                ? undefined
                : t('held for {number} years', {
                    number: formatNumber(expectedReturn.horizonYears, 0),
                  })
            }
          >
            {expectedReturn.annualizedPct === null ? (
              <Dash />
            ) : (
              <span className={`tnum font-mono ${toneFor(expectedReturn.annualizedPct)}`}>
                {formatSignedPct(expectedReturn.annualizedPct)}
              </span>
            )}
          </Stat>
          {expectedReturn.notes === null ? null : (
            <p className="mt-3 text-xs leading-relaxed text-ink-soft">{expectedReturn.notes}</p>
          )}
        </div>
      </div>
    </Card>
  )
}

function HeldLine({ held }: { held: Route.ComponentProps['loaderData']['held'] }) {
  return held.length === 0 ? null : (
    <p className="text-sm text-ink-soft">
      {rich('You hold {value}', {
        value: held.map((position, index) => (
          <Fragment key={position.id}>
            {index === 0 ? null : ', '}
            <AccentLink to={`/holdings/${position.id}/edit`}>{position.name}</AccentLink>
            {position.quantity === null ? null : (
              <>
                {' × '}
                <Quantity quantity={position.quantity} unitMultiplier={position.unitMultiplier} />
              </>
            )}
          </Fragment>
        )),
      })}
    </p>
  )
}

export default function ResearchDetail({ loaderData, actionData }: Route.ComponentProps) {
  const {
    id,
    company,
    ticker,
    status,
    tags,
    description,
    thesis,
    bullCase,
    bearCase,
    checklist,
    checklistScore,
    checklistTemplate,
    indicators,
    updates,
    artifacts,
    quote,
    valuation,
    scenarios,
  } = loaderData
  return (
    <div className="space-y-10">
      {loaderData.notice === null ? null : (
        <SavedNotice to={`/research/${id}`}>{loaderData.notice}</SavedNotice>
      )}

      <div className="space-y-4">
        <PageHeading
          kicker={ticker ?? t('Research note')}
          title={company}
          aside={
            <>
              <StatusPill status={status} />
              <ButtonLink to={`/research/${id}/edit`} variant="quiet">
                {t('Edit')}
              </ButtonLink>
            </>
          }
        />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Link
            to="/research"
            className="text-xs text-ink-faint underline-offset-2 hover:text-ink hover:underline"
          >
            {t('← All research')}
          </Link>
          <TagChips tags={tags} />
        </div>
        <HeldLine held={loaderData.held} />
        {description === null ? null : (
          <p className="max-w-prose font-display text-lg leading-[1.55] tracking-tightest text-ink-soft">
            {description}
          </p>
        )}
      </div>

      <ValuationPanel loaderData={loaderData} />

      <BuyZoneSection
        id={id}
        zone={loaderData.buyZone}
        gap={loaderData.zoneGap}
        quote={quote}
        quoteSymbol={loaderData.quoteSymbol}
        zoneAlert={loaderData.alerts.watchingZone}
        error={actionData?.zoneError ?? null}
      />

      <AlertsSection
        board={loaderData.alerts}
        currency={loaderData.alertCurrency}
        failure={actionData?.alert ?? NO_FAILURE}
      />

      <section>
        <SectionTitle
          aside={
            scenarios.rows.length === 0 ? undefined : (
              <Link
                to={`/research/${id}/edit`}
                className="underline-offset-2 hover:text-ink hover:underline"
              >
                {t('Edit scenarios')}
              </Link>
            )
          }
        >
          {t('Scenarios')}
        </SectionTitle>
        {scenarios.rows.length === 0 ? (
          <AddScenariosForm />
        ) : (
          <ScenarioPanel summary={scenarios} currency={valuation.currency ?? ''} />
        )}
      </section>

      <ValuationTimelineSection timeline={loaderData.timeline} />

      <ProseSection title={t('Thesis')} value={thesis} />
      <ProseSection title={t('Bull case')} value={bullCase} />
      <ProseSection title={t('Bear case')} value={bearCase} />

      {checklist.length === 0 ? null : (
        <section>
          <SectionTitle aside={checklistAside(checklistTemplate, checklistScore)}>
            {t('Checklist')}
          </SectionTitle>
          <ChecklistGrid items={checklist} />
        </section>
      )}

      <section>
        <SectionTitle>{t('Indicators')}</SectionTitle>
        <IndicatorGrid items={indicators} />
      </section>

      <section>
        <SectionTitle>{t('Updates')}</SectionTitle>
        <AddUpdateForm today={loaderData.today} error={actionData?.updateError ?? null} />
        <UpdatesTimeline updates={updates} currency={quote?.currency ?? valuation.currency ?? ''} />
      </section>

      <section>
        <SectionTitle
          aside={
            artifacts.length === 0 ? undefined : t('{number} filed', { number: artifacts.length })
          }
        >
          {t('Documents')}
        </SectionTitle>
        <Card className="px-5 py-4">
          <ArtifactList artifacts={artifacts} />
          <ArtifactUploadForm error={actionData?.error ?? null} />
        </Card>
      </section>
    </div>
  )
}
