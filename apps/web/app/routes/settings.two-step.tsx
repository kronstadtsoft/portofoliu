import { useId } from 'react'
import { data, Form, redirect } from 'react-router'
import { CopyButton } from '../components/copy-button'
import { FailureNotice, TextField } from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { ProofField, SettingsSection } from '../components/settings-ui'
import { socialNoteOf } from '../components/social-auth'
import {
  AccentLink,
  Button,
  CODE_VALUE,
  Notice,
  PageHeading,
  SavedNotice,
  useBusy,
} from '../components/ui'
import { counted, rich, said, t } from '../i18n/text'
import { currentUser } from '../lib/cms.server'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { formatDay } from '../lib/formats'
import { type FormFailure, NO_FAILURE } from '../lib/payload-errors'
import { rawOf } from '../lib/settings-fields'
import { webProvidersOf } from '../lib/social-auth.server'
import { inGroups, TWO_STEP_LEDE, TWO_STEP_PATH, TWO_STEP_TITLE } from '../lib/two-step'
import {
  confirmTwoStep,
  type QrPicture,
  qrPicture,
  renewRecoveryCodes,
  type Setup,
  startTwoStep,
  stopTwoStep,
  twoStepStatus,
} from '../lib/two-step.server'
import type { Route } from './+types/settings.two-step'

const BAD_REQUEST = 400

const FEW_CODES = 2

type Intent = 'start' | 'confirm' | 'renew' | 'stop'

interface ActionState {
  readonly intent: Intent | null
  readonly failure: FormFailure
  readonly setup: (Setup & { readonly qr: QrPicture }) | null
  readonly recoveryCodes: readonly string[] | null
}

const IDLE: ActionState = {
  intent: null,
  failure: NO_FAILURE,
  setup: null,
  recoveryCodes: null,
}

export function meta() {
  return [{ title: t('{TWO_STEP_TITLE} — Portofoliu', { TWO_STEP_TITLE: said(TWO_STEP_TITLE) }) }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const [state, user] = await Promise.all([
    twoStepStatus(cmsReader(env, request)),
    currentUser(env, request),
  ])
  const params = new URL(request.url).searchParams
  return {
    ...state,
    hasPassword: user?.hasPassword !== false,
    signInProviders: webProvidersOf(env, user?.providers ?? []),
    note: params.get('saved') === 'off' ? t('Two-step sign-in is off.') : socialNoteOf(params),
  }
}

const withPicture = (setup: Setup): ActionState['setup'] => ({ ...setup, qr: qrPicture(setup.uri) })

// The setup is not kept anywhere the browser could ask for it again, so the form carries it: a
// mistyped code must not make the member scan a new one.
const setupOf = (form: FormData): ActionState['setup'] => {
  const [secret, uri] = [rawOf(form, 'secret'), rawOf(form, 'uri')]
  return secret === '' || !uri.startsWith('otpauth://') ? null : withPicture({ secret, uri })
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  const intent = String(form.get('intent') ?? '')
  const failed = (state: Partial<ActionState>) =>
    data<ActionState>({ ...IDLE, ...state }, { status: BAD_REQUEST })

  if (intent === 'start') {
    const started = await startTwoStep(cms, form)
    return started.ok
      ? data<ActionState>({ ...IDLE, intent, setup: withPicture(started.value) })
      : failed({ intent, failure: started.failure })
  }
  if (intent === 'confirm' || intent === 'renew') {
    const made = await (intent === 'confirm' ? confirmTwoStep : renewRecoveryCodes)(cms, form)
    return made.ok
      ? data<ActionState>({ ...IDLE, intent, recoveryCodes: made.value })
      : failed({ intent, failure: made.failure, setup: setupOf(form) })
  }
  if (intent === 'stop') {
    const stopped = await stopTwoStep(cms, form)
    if (stopped.ok) {
      throw redirect(`${TWO_STEP_PATH}?saved=off`)
    }
    return failed({ intent, failure: stopped.failure })
  }
  return failed({ failure: { message: t('That form said nothing to do.'), fields: {} } })
}

// A refusal can mean that the state changed since the page loaded: a code is needed by now, or it
// was turned on elsewhere. React Router reads the page again only after an action that worked.
export const shouldRevalidate = (): boolean => true

export const ErrorBoundary = RouteErrorBoundary

function RecoveryCodes({ codes }: { codes: readonly string[] }) {
  const lines = codes.map(inGroups)
  const titleId = useId()
  return (
    <section
      aria-labelledby={titleId}
      className="space-y-4 rounded-md border border-accent/40 bg-accent-wash px-5 py-4"
    >
      <h2 id={titleId} className="font-display text-xl font-medium tracking-tightest">
        {t('Save your recovery codes')}
      </h2>
      <p className="max-w-lg text-sm leading-relaxed text-ink-soft">
        {t(
          'Each one signs you in once if you lose your phone. They are shown only now. Print them, or keep them in a password manager, not only on the phone.',
        )}
      </p>
      <ul className="grid gap-x-8 gap-y-1.5 font-mono text-sm text-ink sm:grid-cols-2">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-4" data-print="hide">
        <CopyButton value={lines.join('\n')} />
        <AccentLink to={TWO_STEP_PATH}>{t('I saved them')}</AccentLink>
      </div>
    </section>
  )
}

function ScanSetup({
  setup,
  failure,
}: {
  setup: NonNullable<ActionState['setup']>
  failure: FormFailure
}) {
  const busy = useBusy('confirm')
  const { qr } = setup
  return (
    <SettingsSection
      title={t('Scan this with your app')}
      lede={t(
        'Use any authenticator app: Google Authenticator, Microsoft Authenticator, 1Password, or the Passwords app on an iPhone.',
      )}
    >
      <svg
        role="img"
        aria-label={t('QR code for your authenticator app')}
        viewBox={`0 0 ${qr.size} ${qr.size}`}
        shapeRendering="crispEdges"
        className="h-52 w-52 rounded-md border border-hairline"
      >
        <rect width={qr.size} height={qr.size} fill="#fff" />
        <path d={qr.path} fill="#000" />
      </svg>
      <div className="max-w-lg space-y-2 text-sm leading-relaxed text-ink-soft">
        <p>
          {rich('On this same phone, <a>open your app</a>, or type this key into it:', {
            a: (inner) => (
              <a className="text-accent underline underline-offset-4" href={setup.uri}>
                {inner}
              </a>
            ),
          })}
        </p>
        <code className={`${CODE_VALUE} break-normal`}>{inGroups(setup.secret)}</code>
      </div>
      <Form method="post" className="space-y-5">
        <input type="hidden" name="intent" value="confirm" />
        <input type="hidden" name="secret" value={setup.secret} />
        <input type="hidden" name="uri" value={setup.uri} />
        <FailureNotice failure={failure} />
        <TextField
          label={t('Code from your app')}
          name="code"
          required={true}
          mono={true}
          autoComplete="one-time-code"
          hint={t(
            'Six digits. A new one appears every 30 seconds. Every other device is signed out when you finish.',
          )}
          error={failure.fields['code']}
        />
        <Button disabled={busy}>{busy ? t('Checking…') : t('Turn it on')}</Button>
      </Form>
    </SettingsSection>
  )
}

interface Proof {
  readonly hasPassword: boolean
  readonly signInProviders: Route.ComponentProps['loaderData']['signInProviders']
}

function TurnOn({ proof, failure }: { proof: Proof; failure: FormFailure }) {
  const busy = useBusy('start')
  return (
    <SettingsSection
      title={t('Turn it on')}
      lede={t(
        'You need an authenticator app on your phone. It asks for a code after your password, and after Apple or Google. Assistants and API keys you already connected keep working.',
      )}
    >
      <Form method="post" className="space-y-5">
        <input type="hidden" name="intent" value="start" />
        <FailureNotice failure={failure} />
        <ProofField
          hasPassword={proof.hasPassword}
          providers={proof.signInProviders}
          next={TWO_STEP_PATH}
          error={failure.fields['currentPassword']}
        />
        <Button disabled={busy}>{busy ? t('Starting…') : t('Start')}</Button>
      </Form>
    </SettingsSection>
  )
}

function WhileOn({
  since,
  recoveryLeft,
  codeNeeded,
  proof,
  failure,
}: {
  since: string | null
  recoveryLeft: number
  codeNeeded: boolean
  proof: Proof
  failure: FormFailure
}) {
  const [renewing, stopping] = [useBusy('renew'), useBusy('stop')]
  return (
    <SettingsSection
      title={t('It is on')}
      lede={t(
        since === null
          ? 'Every sign-in asks for a code from your app. You have {count} left.'
          : 'Since {day}. Every sign-in asks for a code from your app. You have {count} left.',
        { day: formatDay(since), count: counted(recoveryLeft, 'recovery code', 'recovery codes') },
      )}
    >
      {recoveryLeft > FEW_CODES ? null : (
        <Notice tone="warn">
          {t(
            'Without your phone and without a recovery code, you cannot sign in. Make new codes now.',
          )}
        </Notice>
      )}
      {codeNeeded ? null : (
        <Notice>
          {t(
            'You signed in with a recovery code, so this page needs no other code for the first 15 minutes.',
          )}
        </Notice>
      )}
      <p className="max-w-lg text-sm leading-relaxed text-ink-soft">
        {t(
          'New phone? Turn it off, then on again with the new one. New recovery codes replace all the old ones.',
        )}
      </p>
      <Form method="post" className="space-y-5">
        <FailureNotice failure={failure} />
        {codeNeeded || proof.hasPassword ? (
          <ProofField
            hasPassword={proof.hasPassword}
            providers={proof.signInProviders}
            next={TWO_STEP_PATH}
            error={failure.fields['currentPassword']}
          />
        ) : null}
        {codeNeeded ? (
          <TextField
            label={t('Code')}
            name="code"
            required={true}
            mono={true}
            autoComplete="one-time-code"
            hint={t('From your app, one you have not used yet, or a recovery code.')}
            error={failure.fields['code']}
          />
        ) : null}
        <div className="flex flex-wrap gap-3">
          <Button name="intent" value="renew" disabled={renewing || stopping}>
            {renewing ? t('Making…') : t('Make new recovery codes')}
          </Button>
          <Button name="intent" value="stop" variant="quiet" disabled={renewing || stopping}>
            {stopping ? t('Turning off…') : t('Turn it off')}
          </Button>
        </div>
      </Form>
    </SettingsSection>
  )
}

export default function TwoStep({ loaderData, actionData }: Route.ComponentProps) {
  const state = actionData ?? IDLE
  const proof: Proof = {
    hasPassword: loaderData.hasPassword,
    signInProviders: loaderData.signInProviders,
  }
  return (
    <div className="max-w-xl space-y-7">
      <PageHeading kicker={t('Settings')} title={said(TWO_STEP_TITLE)} />
      <p className="max-w-lg text-sm leading-relaxed text-ink-soft">{said(TWO_STEP_LEDE)}</p>
      {loaderData.note === null || state.intent !== null ? null : (
        <SavedNotice to={TWO_STEP_PATH}>{said(loaderData.note)}</SavedNotice>
      )}
      {state.recoveryCodes === null ? (
        loaderData.on ? (
          <WhileOn
            since={loaderData.since}
            recoveryLeft={loaderData.recoveryLeft}
            codeNeeded={loaderData.codeNeeded}
            proof={proof}
            failure={state.failure}
          />
        ) : state.setup === null ? (
          <TurnOn proof={proof} failure={state.failure} />
        ) : (
          <ScanSetup setup={state.setup} failure={state.failure} />
        )
      ) : (
        <RecoveryCodes codes={state.recoveryCodes} />
      )}
    </div>
  )
}
