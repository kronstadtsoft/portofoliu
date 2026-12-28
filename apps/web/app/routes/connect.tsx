import { API_KEY_SCOPE_LABELS, type ApiKeyScope, type SocialProvider } from '@portfolio/shared'
import { useEffect, useId } from 'react'
import { Form, redirect, useLocation } from 'react-router'
import { PasswordField } from '../components/password-field'
import { RouteErrorBoundary } from '../components/route-error'
import { SignInAgain, socialNoteOf, withoutSocialNote } from '../components/social-auth'
import {
  Button,
  ButtonLink,
  Card,
  HiddenUsername,
  KICKER,
  Notice,
  PageHeading,
  useBusy,
} from '../components/ui'
import { said, t } from '../i18n/text'
import { cmsReader } from '../lib/cms-read.server'
import {
  ACCOUNT_LABEL,
  ALLOW_READ_ONLY_LABEL,
  ALLOW_READ_WRITE_LABEL,
  APPROVE_LABEL,
  APPROVING_LABEL,
  CLIENT_LABEL,
  CLIENT_NAME_NOTE,
  CONNECT_APPROVED_TITLE,
  CONNECT_BACK,
  CONNECT_DECLINED,
  CONNECT_DECLINED_TITLE,
  CONNECT_KICKER,
  CONNECT_LEDE,
  CONNECT_REFUSED_TITLE,
  CONNECT_REPLACES,
  CONNECT_TITLE,
  CONNECT_UNAVAILABLE,
  connectApproved,
  connectRefused,
  DECLINE_LABEL,
  DECLINING_LABEL,
  DESTINATION_LABEL,
  DESTINATION_NOTE,
  GRANT_ALLOWED,
  GRANT_ALLOWED_LABEL,
  GRANT_LABEL,
  GRANT_REFUSED,
  GRANT_REFUSED_LABEL,
  type GrantLine,
  PASSWORD_LABEL,
  PASSWORD_NOTE,
  REVOCATION_NOTE,
  SCOPE_CHOICE_NOTE,
  SIGN_IN_AGAIN_NOTE,
} from '../lib/connect'
import {
  approvalNeeds,
  approvalUrl,
  approvedScope,
  declineUrl,
  readConsentAsk,
  sessionApproval,
} from '../lib/connect.server'
import { cloudflareContext } from '../lib/context'
import { requireActiveUser } from '../lib/session.server'
import { webProvidersOf } from '../lib/social-auth.server'
import type { Route } from './+types/connect'

const APPROVE_READ_WRITE = 'approve-read-write'

const APPROVE_READ = 'approve-read'

const DECLINE = 'decline'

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
  return [{ title: t('Connection request — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const user = await requireActiveUser(env, request)
  const ask = await readConsentAsk(env, new URL(request.url), new Date())
  return {
    email: user.email,
    hasPassword: user.hasPassword,
    providers: webProvidersOf(env, user.providers),
    socialNote: socialNoteOf(new URL(request.url).searchParams),
    asking:
      ask === null
        ? null
        : {
            clientName: ask.clientName,
            redirectHost: ask.redirectHost,
            scope: ask.scope,
            ...(await approvalNeeds(cmsReader(env, request), ask.clientId, user.hasPassword)),
          },
  }
}

type Outcome =
  | {
      readonly outcome: 'approved'
      readonly continueTo: string
      readonly host: string
      readonly scope: ApiKeyScope
    }
  | { readonly outcome: 'declined'; readonly continueTo: string | null }
  | { readonly outcome: 'refused'; readonly field: string | null; readonly message: string | null }

// Each answer is a page state rather than a redirect. The client's callback may hand off to a
// native app and never load a page, which would leave this one waiting on its button for good.
export async function action({ request, context }: Route.ActionArgs): Promise<Outcome> {
  const { env } = context.get(cloudflareContext)
  const user = await requireActiveUser(env, request)
  const form = await request.formData()
  const intent = String(form.get('intent') ?? '')
  const now = new Date()
  const ask = await readConsentAsk(env, new URL(request.url), now)
  if (intent !== APPROVE_READ_WRITE && intent !== APPROVE_READ) {
    return {
      outcome: 'declined',
      continueTo: ask === null ? null : await declineUrl(env, ask, now),
    }
  }
  if (ask === null) {
    throw redirect('/connect')
  }
  const approved = await sessionApproval(
    cmsReader(env, request),
    ask,
    String(form.get('currentPassword') ?? ''),
  )
  if (!approved.ok) {
    return { outcome: 'refused', field: approved.field, message: approved.message }
  }
  const scope = approvedScope(ask.scope, intent === APPROVE_READ_WRITE ? 'read-write' : 'read')
  const continueTo = await approvalUrl(
    env,
    { ask, scope, userId: user.id, approval: approved.approval },
    now,
  )
  return continueTo === null
    ? { outcome: 'refused', field: null, message: CONNECT_UNAVAILABLE }
    : { outcome: 'approved', continueTo, host: ask.redirectHost, scope }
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
              <p className={`text-sm leading-relaxed ${tone}`}>{said(line.headline)}</p>
              {line.detail === undefined ? null : (
                <p className={`mt-0.5 ${FINE_PRINT}`}>{said(line.detail)}</p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

interface Asking {
  readonly clientName: string
  readonly redirectHost: string
  readonly scope: ApiKeyScope
  readonly passwordRequired: boolean
  readonly replacesConnection: boolean
}

function Choices({ scope, approvable }: { scope: ApiKeyScope; approvable: boolean }) {
  const posting = useBusy()
  const declining = useBusy(DECLINE)
  const approving = posting && !declining
  const primary = scope === 'read-write' ? APPROVE_READ_WRITE : APPROVE_READ
  const allowLabel = scope === 'read-write' ? ALLOW_READ_WRITE_LABEL : APPROVE_LABEL
  const primaryLabel = approving ? APPROVING_LABEL : allowLabel
  const declineLabel = declining ? DECLINING_LABEL : DECLINE_LABEL
  return (
    <div className="flex flex-wrap gap-3">
      {approvable ? (
        <Button name="intent" value={primary} disabled={posting}>
          {said(primaryLabel)}
        </Button>
      ) : null}
      {approvable && scope === 'read-write' ? (
        <Button name="intent" value={APPROVE_READ} variant="quiet" disabled={posting}>
          {said(ALLOW_READ_ONLY_LABEL)}
        </Button>
      ) : null}
      <Button
        name="intent"
        value={DECLINE}
        variant="quiet"
        disabled={posting}
        formNoValidate={true}
      >
        {said(declineLabel)}
      </Button>
    </div>
  )
}

interface Approver {
  readonly email: string
  readonly hasPassword: boolean
  readonly providers: readonly SocialProvider[]
  readonly socialNote: string | null
}

function Asked({
  asking,
  approver,
  refused,
}: {
  asking: Asking
  approver: Approver
  refused: { field: string | null; message: string | null } | null
}) {
  const { clientName, redirectHost, scope } = asking
  const { email, hasPassword, providers, socialNote } = approver
  const location = useLocation()
  const signInAgain = asking.passwordRequired && !hasPassword
  return (
    <>
      <p className="max-w-lg text-sm leading-relaxed text-ink-soft">{said(CONNECT_LEDE)}</p>
      <Card className="divide-y divide-hairline">
        <div className="px-5 py-4">
          <p className={KICKER}>{said(CLIENT_LABEL)}</p>
          <p className={FACT_VALUE}>{clientName}</p>
          <p className={`mt-1 ${FINE_PRINT}`}>{said(CLIENT_NAME_NOTE)}</p>
        </div>
        <div className="px-5 py-4">
          <p className={KICKER}>{said(DESTINATION_LABEL)}</p>
          <p className={`${FACT_VALUE} ${VERIFIED_CHIP}`}>{redirectHost}</p>
          <p className={`mt-2 ${FINE_PRINT}`}>{said(DESTINATION_NOTE)}</p>
        </div>
      </Card>
      <Card>
        <div className={`border-b ${CARD_BAR}`}>
          <p className={KICKER}>{said(GRANT_LABEL)}</p>
          <span className={`${PILL} ${SCOPE_TONES[scope]}`}>
            {said(API_KEY_SCOPE_LABELS[scope])}
          </span>
        </div>
        <div className="space-y-5 px-5 py-4">
          <GrantList
            label={said(GRANT_ALLOWED_LABEL)}
            lines={GRANT_ALLOWED[scope]}
            allowed={true}
          />
          <GrantList
            label={said(GRANT_REFUSED_LABEL)}
            lines={GRANT_REFUSED[scope]}
            allowed={false}
          />
        </div>
        <div className={`border-t ${CARD_BAR}`}>
          <p className={KICKER}>{said(ACCOUNT_LABEL)}</p>
          <p className="break-all font-mono text-xs text-ink-soft">{email}</p>
        </div>
      </Card>
      {socialNote === null ? null : <Notice tone="warn">{socialNote}</Notice>}
      {asking.replacesConnection ? <Notice tone="warn">{said(CONNECT_REPLACES)}</Notice> : null}
      {refused?.message && !signInAgain ? (
        <Notice tone="alert">{said(refused.message)}</Notice>
      ) : null}
      <Form method="post" className="space-y-3">
        {signInAgain ? (
          <SignInAgain providers={providers} next={withoutSocialNote(location)}>
            {said(SIGN_IN_AGAIN_NOTE)}
          </SignInAgain>
        ) : null}
        {asking.passwordRequired && hasPassword ? (
          <div className="max-w-sm">
            <HiddenUsername value={email} />
            <PasswordField
              label={said(PASSWORD_LABEL)}
              name="currentPassword"
              autoComplete="current-password"
              hint={said(PASSWORD_NOTE)}
              error={refused?.field ?? null}
            />
          </div>
        ) : null}
        <Choices scope={scope} approvable={!signInAgain} />
        {!signInAgain && scope === 'read-write' ? (
          <p className="max-w-lg text-xs leading-relaxed text-ink-soft">
            {said(SCOPE_CHOICE_NOTE)}
          </p>
        ) : null}
        <p className="max-w-lg text-xs leading-relaxed text-ink-soft">{said(REVOCATION_NOTE)}</p>
      </Form>
    </>
  )
}

// Moves on to the client once the state is on screen, so the member has seen it either way.
function Finished({
  title,
  children,
  continueTo,
}: {
  title: string
  children: string
  continueTo: string | null
}) {
  useEffect(() => {
    if (continueTo !== null) {
      globalThis.location.assign(continueTo)
    }
  }, [continueTo])
  return (
    <div className="max-w-xl space-y-5">
      <PageHeading kicker={said(CONNECT_KICKER)} title={title} />
      <Notice>{children}</Notice>
      <ButtonLink to="/settings" variant="quiet">
        {said(CONNECT_BACK)}
      </ButtonLink>
    </div>
  )
}

export default function Connect({ loaderData, actionData }: Route.ComponentProps) {
  const { asking } = loaderData
  if (actionData?.outcome === 'approved') {
    return (
      <Finished title={said(CONNECT_APPROVED_TITLE)} continueTo={actionData.continueTo}>
        {connectApproved(actionData.host, actionData.scope)}
      </Finished>
    )
  }
  if (actionData?.outcome === 'declined') {
    return (
      <Finished title={said(CONNECT_DECLINED_TITLE)} continueTo={actionData.continueTo}>
        {said(CONNECT_DECLINED)}
      </Finished>
    )
  }
  return (
    <div className="max-w-xl space-y-5">
      <PageHeading
        kicker={said(CONNECT_KICKER)}
        title={asking === null ? said(CONNECT_REFUSED_TITLE) : said(CONNECT_TITLE)}
      />
      {asking === null ? (
        <>
          <Notice tone="warn">{connectRefused()}</Notice>
          <ButtonLink to="/settings" variant="quiet">
            {said(CONNECT_BACK)}
          </ButtonLink>
        </>
      ) : (
        <Asked
          asking={asking}
          approver={loaderData}
          refused={actionData?.outcome === 'refused' ? actionData : null}
        />
      )}
    </div>
  )
}
