import { POLICY_STATUS_LABELS } from '@portfolio/shared'
import { data, Form, Link, redirect } from 'react-router'
import { isRichTextEmpty, RichText } from '../components/richtext'
import { RouteErrorBoundary } from '../components/route-error'
import {
  AccentLink,
  Button,
  ButtonLink,
  Card,
  KICKER,
  Notice,
  PageHeading,
  QUIET_LINK,
} from '../components/ui'
import { phrase, rich, said, t } from '../i18n/text'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { formatStamp } from '../lib/formats'
import { memberTimeZone } from '../lib/member-settings.server'
import { failureText, WRITE_FALLBACK } from '../lib/payload-errors'
import { createBlank, createFromSkeleton, listPolicies } from '../lib/policy.server'
import { currentOf, othersOf, type PolicyDoc } from '../lib/policy-fields'
import type { Route } from './+types/policy'

const BAD_REQUEST = 400

export function meta() {
  return [{ title: t('Methodology — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const [policies, timeZone] = await Promise.all([listPolicies(cms), memberTimeZone(context)])
  const current = currentOf(policies)
  return { current, others: othersOf(policies, current), timeZone }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  const blank = form.get('intent') === 'blank'
  const written = blank ? await createBlank(cms) : await createFromSkeleton(cms)
  if (!written.ok) {
    return data({ error: failureText(written.failure, WRITE_FALLBACK) }, { status: BAD_REQUEST })
  }
  throw redirect(blank && written.id !== null ? `/policy/${written.id}/edit` : '/policy')
}

export const ErrorBoundary = RouteErrorBoundary

function QuietLink({ to, children }: { to: string; children: string }) {
  return (
    <Link to={to} className={QUIET_LINK}>
      {children}
    </Link>
  )
}

function stampSuffix(updatedAt: string | null, timeZone: string): string {
  const stamp = formatStamp(updatedAt, timeZone)
  return stamp === null ? '' : ` · ${stamp}`
}

function OtherPolicies({ others, timeZone }: { others: readonly PolicyDoc[]; timeZone: string }) {
  if (others.length === 0) {
    return null
  }
  return (
    <section>
      <p className={KICKER}>{t('Other documents')}</p>
      <ul className="mt-3 divide-y divide-hairline border-t border-hairline">
        {others.map((policy) => (
          <li key={policy.id} className="flex flex-wrap items-baseline justify-between gap-3 py-3">
            <span className="text-sm">
              {policy.title}
              <span className="ml-2 text-xs text-ink-faint">
                {said(POLICY_STATUS_LABELS[policy.status])}
                {stampSuffix(policy.updatedAt, timeZone)}
              </span>
            </span>
            <span className="flex gap-4">
              <QuietLink to={`/policy/${policy.id}/edit`}>{t('Edit')}</QuietLink>
              <QuietLink to={`/policy/${policy.id}/history`}>{t('History')}</QuietLink>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

const NONE_CURRENT = phrase(
  'None of your documents is marked current, so nothing shows on the dashboard. Open one and set its status to Current, or start another below.',
)

function EmptyPolicy({
  error,
  others,
  timeZone,
}: {
  error: string | null
  others: readonly PolicyDoc[]
  timeZone: string
}) {
  const written = others.length > 0
  return (
    <div className="space-y-6">
      <PageHeading kicker={t('Methodology')} title={t('How you invest')} />
      {error === null ? null : <Notice tone="warn">{error}</Notice>}
      {written ? (
        <p className="max-w-prose text-sm leading-relaxed text-ink-soft">{said(NONE_CURRENT)}</p>
      ) : null}
      <OtherPolicies others={others} timeZone={timeZone} />
      <Card className="max-w-2xl px-6 py-7">
        <p className={KICKER}>{written ? t('Start another') : t('Nothing written yet')}</p>
        <div className="mt-3 max-w-prose space-y-3 text-sm leading-relaxed text-ink-soft">
          <p>
            {t(
              'A methodology document is the standing answer to “how do I decide?” — the principles, the circle of competence, the valuation rules, the sizing and the sell rules you hold yourself to. It sits apart from any one company so that a decision made in a hurry can be checked against something written calmly.',
            )}
          </p>
          <p>
            {t(
              'It is versioned: every save keeps the previous text, so you can see what you used to believe and when it changed.',
            )}
          </p>
        </div>
        <Form method="post" className="mt-5 flex flex-wrap items-center gap-4">
          <Button name="intent" value="skeleton">
            {t('Start from the skeleton')}
          </Button>
          <Button name="intent" value="blank" variant="quiet">
            {t('Start from blank')}
          </Button>
        </Form>
      </Card>
    </div>
  )
}

export default function Policy({ loaderData, actionData }: Route.ComponentProps) {
  const { current, others, timeZone } = loaderData
  if (current === null) {
    return <EmptyPolicy error={actionData?.error ?? null} others={others} timeZone={timeZone} />
  }
  const stamp = formatStamp(current.updatedAt, timeZone)
  return (
    <div className="space-y-8">
      <PageHeading
        kicker={t('Methodology')}
        title={current.title}
        aside={
          <>
            <ButtonLink to={`/policy/${current.id}/history`} variant="quiet">
              {t('History')}
            </ButtonLink>
            <ButtonLink to={`/policy/${current.id}/edit`}>{t('Edit')}</ButtonLink>
          </>
        }
      />
      <p className="text-xs text-ink-faint">
        {stamp === null
          ? t('Current document.')
          : t('Current document · last updated {stamp}', { stamp })}
      </p>
      {isRichTextEmpty(current.body) ? (
        <p className="max-w-prose text-sm leading-relaxed text-ink-soft">
          {rich(
            'This document is still empty. <a>Write it</a> and it is kept here, with every earlier version behind it.',
            { a: (inner) => <AccentLink to={`/policy/${current.id}/edit`}>{inner}</AccentLink> },
          )}
        </p>
      ) : (
        <RichText value={current.body} className="max-w-prose" />
      )}
      <OtherPolicies others={others} timeZone={timeZone} />
    </div>
  )
}
