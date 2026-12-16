import { API_KEY_SCOPE_LABELS, type ApiKeyScope } from '@portfolio/shared'
import { useId } from 'react'
import { Form, redirect } from 'react-router'
import { RouteErrorBoundary } from '../components/route-error'
import { Button, ButtonLink, Card, KICKER, Notice, PageHeading, useBusy } from '../components/ui'
import {
  ACCOUNT_LABEL,
  APPROVE_LABEL,
  APPROVING_LABEL,
  CLIENT_LABEL,
  CLIENT_NAME_NOTE,
  CONNECT_BACK,
  CONNECT_KICKER,
  CONNECT_LEDE,
  CONNECT_REFUSED,
  CONNECT_REFUSED_TITLE,
  CONNECT_TITLE,
  DECLINE_LABEL,
  DESTINATION_LABEL,
  DESTINATION_NOTE,
  GRANT_ALLOWED,
  GRANT_ALLOWED_LABEL,
  GRANT_LABEL,
  GRANT_REFUSED,
  GRANT_REFUSED_LABEL,
  type GrantLine,
  REVOCATION_NOTE,
} from '../lib/connect'
import { approvalUrl, readConsentAsk } from '../lib/connect.server'
import { cloudflareContext } from '../lib/context'
import { requireActiveUser } from '../lib/session.server'
import type { Route } from './+types/connect'

const APPROVE_INTENT = 'approve'

const DECLINED_AT = '/settings?saved=connection-declined'

const CARD_BAR = 'flex flex-wrap items-center justify-between gap-2 border-hairline px-5 py-3'

const FACT_VALUE = 'mt-1.5 break-all font-mono text-base text-ink'

const VERIFIED_CHIP = 'rounded-md border border-accent/30 bg-accent-wash px-3 py-2'

const FINE_PRINT = 'max-w-md text-xs leading-relaxed text-ink-soft'

const ALLOWED_MARKER = 'mt-2 size-1.5 shrink-0 rounded-full bg-accent'

const REFUSED_MARKER = 'mt-[0.7rem] h-px w-2 shrink-0 bg-ink-faint'

const PILL = 'inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium'

const SCOPE_TONES: Record<ApiKeyScope, string> = {
  read: 'bg-accent-wash text-accent',
  'read-write': 'bg-flag/12 text-flag',
}

export function meta() {
  return [{ title: 'Connection request — Portofoliu' }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const user = await requireActiveUser(env, request)
  const ask = await readConsentAsk(env, new URL(request.url), new Date())
  return {
    email: user.email,
    asking:
      ask === null
        ? null
        : { clientName: ask.clientName, redirectHost: ask.redirectHost, scope: ask.scope },
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const user = await requireActiveUser(env, request)
  const form = await request.formData()
  if (String(form.get('intent') ?? '') !== APPROVE_INTENT) {
    throw redirect(DECLINED_AT)
  }
  const ask = await readConsentAsk(env, new URL(request.url), new Date())
  if (ask === null) {
    throw redirect('/connect')
  }
  const approved = await approvalUrl(env, ask, user.id, new Date())
  if (approved === null) {
    throw redirect('/connect')
  }
  throw redirect(approved)
}

export const ErrorBoundary = RouteErrorBoundary

function GrantList({
  label,
  lines,
  allowed,
}: {
  label: string
  lines: readonly GrantLine[]
  allowed: boolean
}) {
  const labelId = useId()
  const marker = allowed ? ALLOWED_MARKER : REFUSED_MARKER
  const tone = allowed ? 'text-ink' : 'text-ink-soft'
  return (
    <div>
      <p id={labelId} className={`mb-2.5 text-sm font-medium ${tone}`}>
        {label}
      </p>
      <ul aria-labelledby={labelId} className="space-y-2">
        {lines.map((line) => (
          <li key={line.headline} className="flex gap-2.5">
            <span aria-hidden={true} className={marker} />
            <div>
              <p className={`text-sm leading-relaxed ${tone}`}>{line.headline}</p>
              {line.detail === undefined ? null : (
                <p className={`mt-0.5 ${FINE_PRINT}`}>{line.detail}</p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Asked({
  clientName,
  email,
  redirectHost,
  scope,
}: {
  clientName: string
  email: string
  redirectHost: string
  scope: ApiKeyScope
}) {
  const busy = useBusy(APPROVE_INTENT)
  const approveLabel = busy ? APPROVING_LABEL : APPROVE_LABEL
  return (
    <>
      <p className="max-w-lg text-sm leading-relaxed text-ink-soft">{CONNECT_LEDE}</p>
      <Card className="divide-y divide-hairline">
        <div className="px-5 py-4">
          <p className={KICKER}>{CLIENT_LABEL}</p>
          <p className={FACT_VALUE}>{clientName}</p>
          <p className={`mt-1 ${FINE_PRINT}`}>{CLIENT_NAME_NOTE}</p>
        </div>
        <div className="px-5 py-4">
          <p className={KICKER}>{DESTINATION_LABEL}</p>
          <p className={`${FACT_VALUE} ${VERIFIED_CHIP}`}>{redirectHost}</p>
          <p className={`mt-2 ${FINE_PRINT}`}>{DESTINATION_NOTE}</p>
        </div>
      </Card>
      <Card>
        <div className={`border-b ${CARD_BAR}`}>
          <p className={KICKER}>{GRANT_LABEL}</p>
          <span className={`${PILL} ${SCOPE_TONES[scope]}`}>{API_KEY_SCOPE_LABELS[scope]}</span>
        </div>
        <div className="space-y-5 px-5 py-4">
          <GrantList label={GRANT_ALLOWED_LABEL} lines={GRANT_ALLOWED[scope]} allowed={true} />
          <GrantList label={GRANT_REFUSED_LABEL} lines={GRANT_REFUSED[scope]} allowed={false} />
        </div>
        <div className={`border-t ${CARD_BAR}`}>
          <p className={KICKER}>{ACCOUNT_LABEL}</p>
          <p className="break-all font-mono text-xs text-ink-soft">{email}</p>
        </div>
      </Card>
      <Form method="post" className="space-y-3">
        <div className="flex flex-wrap gap-3">
          <Button name="intent" value={APPROVE_INTENT} disabled={busy}>
            {approveLabel}
          </Button>
          <Button name="intent" value="decline" variant="quiet" disabled={busy}>
            {DECLINE_LABEL}
          </Button>
        </div>
        <p className="max-w-lg text-xs leading-relaxed text-ink-soft">{REVOCATION_NOTE}</p>
      </Form>
    </>
  )
}

export default function Connect({ loaderData }: Route.ComponentProps) {
  const { asking, email } = loaderData
  return (
    <div className="max-w-xl space-y-5">
      <PageHeading
        kicker={CONNECT_KICKER}
        title={asking === null ? CONNECT_REFUSED_TITLE : CONNECT_TITLE}
      />
      {asking === null ? (
        <>
          <Notice tone="warn">{CONNECT_REFUSED}</Notice>
          <ButtonLink to="/settings" variant="quiet">
            {CONNECT_BACK}
          </ButtonLink>
        </>
      ) : (
        <Asked
          clientName={asking.clientName}
          email={email}
          redirectHost={asking.redirectHost}
          scope={asking.scope}
        />
      )}
    </div>
  )
}
