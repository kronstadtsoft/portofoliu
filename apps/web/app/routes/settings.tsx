import { SOCIAL_PROVIDER_LABELS, withinRateLimit } from '@portfolio/shared'
import { data, Form, redirect } from 'react-router'
import { CALENDAR_FEED_LEDE, CalendarFeed } from '../components/calendar-feed'
import { FailureNotice, SubmitRow } from '../components/form'
import { LanguageLinks } from '../components/language-links'
import { RouteErrorBoundary } from '../components/route-error'
import {
  ApiKeyFields,
  ApiKeyList,
  DeleteAccountFields,
  LedgerFields,
  MintedKeyNotice,
  PasswordFields,
  SettingsSection,
  type TagFailure,
  TagList,
} from '../components/settings-ui'
import { socialNoteOf } from '../components/social-auth'
import { APPEARANCE_ID, ThemeLinks } from '../components/theme-links'
import { AccentLink, Button, FormNotice, Notice, PageHeading, SavedNotice } from '../components/ui'
import { phrase, said, t } from '../i18n/text'
import { API_KEYS_LEDE, apiKeySection, apiKeyUsageQuery, type MintedKey } from '../lib/api-keys'
import {
  ASSISTANT_SECTION_CONNECTED,
  ASSISTANT_SECTION_LEDE,
  ASSISTANT_TITLE,
} from '../lib/assistant'
import { CALENDAR_LINK_ID, calendarLinkOf, feedUrl } from '../lib/calendar-feed'
import { currentUser } from '../lib/cms.server'
import { login } from '../lib/cms-auth.server'
import { listTags } from '../lib/cms-docs.server'
import { type CmsReader, cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { clearedSessionCookie, sessionCookie } from '../lib/cookies.server'
import type { Draft } from '../lib/ledger-fields'
import { log } from '../lib/log.server'
import { draftOf, type FormFailure, failureText, NO_FAILURE } from '../lib/payload-errors'
import { refreshAfterSave } from '../lib/portfolio.server'
import { requireRowId } from '../lib/row.server'
import { toSecondStep } from '../lib/second-step.server'
import { timeZoneOptions } from '../lib/select-options'
import { requireActiveUser } from '../lib/session.server'
import {
  DELETION_LEDE,
  EXPORT_LEDE,
  exportRefusal,
  isExportRefusal,
  missingSettings,
  readSettings,
  readSettingsTags,
  settingsDraft,
} from '../lib/settings-fields'
import {
  type CalendarLinkOutcome,
  changePassword,
  createCalendarLink,
  deleteAccount,
  endCalendarLink,
  mintApiKey,
  type PasswordSaved,
  removeTag,
  revokeApiKey,
  saveLedgerSettings,
  saveTag,
} from '../lib/settings-write.server'
import { webProvidersOf } from '../lib/social-auth.server'
import { TWO_STEP_LEDE, TWO_STEP_TITLE } from '../lib/two-step'
import { twoStepStatus } from '../lib/two-step.server'
import type { Route } from './+types/settings'

const BAD_REQUEST = 400

const OK = 200

const LINKS_TOO_FAST = phrase('Please wait a minute before making another link.')

const API_KEYS_QUERY = '/api/api-keys?depth=0&limit=50&sort=-createdAt'

const SAVED_COPY = {
  ledger: phrase('Saved.'),
  tag: phrase('Saved the tag.'),
  'tag-removed': phrase('Removed the tag.'),
  'api-key-removed': phrase('Removed the key.'),
  'calendar-feed-ended': phrase('The calendar link no longer works.'),
  password: phrase('Password changed. Every other device was signed out.'),
  'password-disconnected': phrase(
    'Password changed. Every other device was signed out, and your API keys, calendar link and assistant connections were removed. Create a key or reconnect an assistant when you need one again.',
  ),
  'password-partial': phrase(
    'Password changed. Every other device was signed out and your API keys and calendar link were removed, so no assistant can reach your ledger. The assistant connections themselves could not be closed just now, so an assistant may still list Portofoliu until you remove it there.',
  ),
} as const

type SavedKey = keyof typeof SAVED_COPY

type Section = 'ledger' | 'tag' | 'password' | 'account' | 'api-key' | 'calendar-feed'

interface ActionState {
  readonly section: Section | null
  readonly tagId: number | null
  readonly failure: FormFailure
  readonly draft: Draft | null
  readonly minted: MintedKey | null
  readonly feedUrl: string | null
}

const IDLE: ActionState = {
  section: null,
  tagId: null,
  failure: NO_FAILURE,
  draft: null,
  minted: null,
  feedUrl: null,
}

export function meta() {
  return [{ title: t('Settings — Portofoliu') }]
}

function exportRefusalFor(params: URLSearchParams): string | null {
  const reason = params.get('export')
  return isExportRefusal(reason) ? exportRefusal(reason) : null
}

function noticeFor(params: URLSearchParams, baseCurrency: string): string | null {
  const saved = params.get('saved')
  if (saved === null || !(saved in SAVED_COPY)) {
    return null
  }
  const copy = said(SAVED_COPY[saved as SavedKey])
  return saved === 'ledger'
    ? t('{copy} Every total is converted to {baseCurrency}.', { copy, baseCurrency })
    : copy
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const now = new Date()
  const [mine, tagDocs, keyPage, usagePage, linkPage, user, twoStep] = await Promise.all([
    cms.read('/api/user-settings/mine'),
    listTags(cms),
    cms.read(API_KEYS_QUERY),
    cms.read(apiKeyUsageQuery(now)),
    cms.read('/api/calendar-links?depth=0&limit=1'),
    currentUser(env, request),
    twoStepStatus(cms),
  ])
  const settings = readSettings(mine)
  const params = new URL(request.url).searchParams
  return {
    provisioned: settings.id !== null,
    draft: settingsDraft(settings),
    timeZone: settings.timeZone,
    timeZones: timeZoneOptions(settings.timeZone),
    tags: readSettingsTags(tagDocs),
    calendarLink: calendarLinkOf(linkPage, settings.timeZone),
    apiKeys: apiKeySection(keyPage, usagePage, user?.plan, now),
    email: user?.email ?? '',
    hasPassword: user?.hasPassword !== false,
    providers: user?.providers ?? [],
    signInProviders: webProvidersOf(env, user?.providers ?? []),
    twoStepOn: twoStep.on,
    socialNote: socialNoteOf(params),
    notice: noticeFor(params, settings.baseCurrency),
    exportRefusal: exportRefusalFor(params),
  }
}

async function tagAction(cms: CmsReader, form: FormData, removing: boolean): Promise<ActionState> {
  const id = requireRowId(String(form.get('id') ?? ''))
  const saved = removing ? await removeTag(cms, id) : await saveTag(cms, id, form)
  if (saved.ok) {
    throw redirect(`/settings?saved=${removing ? 'tag-removed' : 'tag'}`)
  }
  return {
    ...IDLE,
    section: 'tag',
    tagId: Number(id),
    failure: saved.failure,
    draft: draftOf(form),
  }
}

// Each new link sends the member an email, so only a few can be made in a minute.
async function newCalendarLink(
  env: Env,
  request: Request,
  cms: CmsReader,
): Promise<CalendarLinkOutcome> {
  const user = await requireActiveUser(env, request)
  const allowed = await withinRateLimit({
    binding: 'EXPORT_LIMITER',
    key: `calendar-link:${user.id}`,
    limiter: env.EXPORT_LIMITER,
    log,
  })
  return allowed
    ? await createCalendarLink(cms)
    : { ok: false, failure: { message: LINKS_TOO_FAST, fields: {} } }
}

// The change ends every session, this one included; signing this browser straight back in with
// the new password keeps the person where they were.
async function signedBackIn(
  env: Env,
  email: string,
  form: FormData,
  saved: PasswordSaved,
): Promise<Response> {
  const signedIn = await login(env, email, String(form.get('newPassword') ?? ''))
  if (!signedIn.ok && signedIn.kind === 'two-step') {
    return toSecondStep(
      signedIn.challenge,
      `/settings?saved=${saved}`,
      new Headers({ 'Set-Cookie': clearedSessionCookie() }),
    )
  }
  if (!signedIn.ok) {
    return redirect('/login?reset=done', { headers: { 'Set-Cookie': clearedSessionCookie() } })
  }
  return redirect(`/settings?saved=${saved}`, {
    headers: { 'Set-Cookie': sessionCookie(signedIn.token, signedIn.exp) },
  })
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env, ctx } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  const intent = String(form.get('intent') ?? '')

  if (intent === 'ledger') {
    const saved = await saveLedgerSettings(cms, form)
    if (saved.ok) {
      if (saved.baseCurrencyChanged) {
        ctx.waitUntil(refreshAfterSave(env, saved.ownerId ?? request))
      }
      throw redirect('/settings?saved=ledger')
    }
    return data<ActionState>(
      { ...IDLE, section: 'ledger', failure: saved.failure, draft: draftOf(form) },
      { status: BAD_REQUEST },
    )
  }

  if (intent === 'tag' || intent === 'tag-delete') {
    return data<ActionState>(await tagAction(cms, form, intent === 'tag-delete'), {
      status: BAD_REQUEST,
    })
  }

  if (intent === 'api-key-create') {
    const user = await currentUser(env, request)
    const minted = await mintApiKey(cms, form, user?.hasPassword !== false)
    if (minted.ok) {
      return data<ActionState>(
        { ...IDLE, section: 'api-key', minted: minted.minted },
        { status: OK },
      )
    }
    return data<ActionState>(
      { ...IDLE, section: 'api-key', failure: minted.failure },
      { status: BAD_REQUEST },
    )
  }

  if (intent === 'api-key-delete') {
    const revoked = await revokeApiKey(cms, requireRowId(String(form.get('id') ?? '')))
    if (revoked.ok) {
      throw redirect('/settings?saved=api-key-removed')
    }
    return data<ActionState>(
      { ...IDLE, section: 'api-key', failure: revoked.failure },
      { status: BAD_REQUEST },
    )
  }

  if (intent === 'calendar-feed-create') {
    const made = await newCalendarLink(env, request, cms)
    return made.ok
      ? data<ActionState>(
          {
            ...IDLE,
            section: 'calendar-feed',
            feedUrl: feedUrl(new URL(request.url).origin, made.token),
          },
          { status: OK },
        )
      : data<ActionState>(
          { ...IDLE, section: 'calendar-feed', failure: made.failure },
          { status: BAD_REQUEST },
        )
  }

  if (intent === 'calendar-feed-end') {
    const ended = await endCalendarLink(cms)
    if (ended.ok) {
      throw redirect('/settings?saved=calendar-feed-ended')
    }
    return data<ActionState>(
      { ...IDLE, section: 'calendar-feed', failure: ended.failure },
      { status: BAD_REQUEST },
    )
  }

  if (intent === 'password') {
    const user = await currentUser(env, request)
    if (user === null) {
      throw redirect('/login')
    }
    const changed = await changePassword(cms, form, user.email, user.hasPassword !== false)
    if (changed.ok) {
      throw await signedBackIn(env, user.email, form, changed.saved)
    }
    return data<ActionState>(
      { ...IDLE, section: 'password', failure: changed.failure },
      { status: BAD_REQUEST },
    )
  }

  if (intent === 'delete-account') {
    const removed = await deleteAccount(cms, await currentUser(env, request), form, env)
    if (removed.ok) {
      throw redirect('/farewell', { headers: { 'Set-Cookie': clearedSessionCookie() } })
    }
    return data<ActionState>(
      { ...IDLE, section: 'account', failure: removed.failure },
      { status: BAD_REQUEST },
    )
  }

  return data<ActionState>(
    { ...IDLE, failure: { message: t('That form said nothing to do.'), fields: {} } },
    { status: BAD_REQUEST },
  )
}

export const ErrorBoundary = RouteErrorBoundary

export default function Settings({ loaderData, actionData }: Route.ComponentProps) {
  const state = actionData ?? IDLE
  const ledger = state.section === 'ledger' ? state.failure : NO_FAILURE
  const password = state.section === 'password' ? state.failure : NO_FAILURE
  const account = state.section === 'account' ? state.failure : NO_FAILURE
  const apiKey = state.section === 'api-key' ? state.failure : NO_FAILURE
  const minted = state.section === 'api-key' ? state.minted : null
  const draft = (state.section === 'ledger' ? state.draft : null) ?? loaderData.draft
  const refusedTag: TagFailure | null =
    state.section === 'tag' && state.tagId !== null
      ? {
          id: state.tagId,
          draft: state.draft,
          message: state.failure.fields['name'] ?? (failureText(state.failure, '') || undefined),
        }
      : null

  return (
    <div className="max-w-xl space-y-7">
      <PageHeading kicker={t('Your membership')} title={t('Settings')} />

      {loaderData.socialNote === null ? null : (
        <SavedNotice to="/settings">{loaderData.socialNote}</SavedNotice>
      )}
      {loaderData.notice === null || state.section !== null ? null : (
        <SavedNotice to="/settings">{loaderData.notice}</SavedNotice>
      )}

      <SettingsSection
        title={t('Language')}
        lede={t('The language of this website in this browser. The phone app has its own.')}
      >
        <LanguageLinks className="text-sm" />
      </SettingsSection>

      <SettingsSection
        title={t('Appearance')}
        lede={t('Light or dark colours for this website in this browser.')}
      >
        <ThemeLinks id={APPEARANCE_ID} className="text-sm" />
      </SettingsSection>

      <SettingsSection
        title={t('Valuation')}
        lede={t(
          'The currency every total is converted into, and how long a figure stays believable.',
        )}
      >
        {loaderData.provisioned ? (
          <Form method="post" className="space-y-5">
            <input type="hidden" name="intent" value="ledger" />
            <FailureNotice failure={ledger} />
            <LedgerFields draft={draft} errors={ledger.fields} timeZones={loaderData.timeZones} />
            <div className="border-t border-hairline pt-5">
              <Button>{t('Save valuation settings')}</Button>
            </div>
          </Form>
        ) : (
          <Notice title={t('Nothing to change yet')}>{missingSettings()}</Notice>
        )}
      </SettingsSection>

      <SettingsSection
        title={t('Tags')}
        lede={t('The labels on research notes. Renaming one renames it everywhere it is used.')}
      >
        <TagList tags={loaderData.tags} refused={refusedTag} />
      </SettingsSection>

      <SettingsSection
        title={t('Checklists')}
        lede={t(
          'The templates a research note answers. A note copies one when it is attached, so editing a template never rewrites a note already written.',
        )}
      >
        <p className="text-sm text-ink-soft">
          <AccentLink to="/templates">{t('Manage checklist templates')}</AccentLink>
        </p>
      </SettingsSection>

      <SettingsSection
        title={t('Security')}
        lede={
          loaderData.hasPassword
            ? t('Changing the password signs out every other device. This one stays signed in.')
            : t(
                'You signed in with Apple or Google. You can also set a password below to sign in with email.',
              )
        }
      >
        {loaderData.providers.length > 0 ? (
          <div className="mb-5 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
            <span className="font-mono uppercase tracking-wider text-ink-faint">
              {t('Connected:')}
            </span>
            {loaderData.providers.map((provider) => (
              <span
                key={provider}
                className="rounded-full border border-hairline bg-paper px-2.5 py-0.5 font-medium text-ink"
              >
                {SOCIAL_PROVIDER_LABELS[provider]}
              </span>
            ))}
          </div>
        ) : null}
        <Form key={loaderData.notice ?? 'password'} method="post" className="space-y-5">
          <input type="hidden" name="intent" value="password" />
          <FailureNotice failure={password} />
          <PasswordFields
            email={loaderData.email}
            errors={password.fields}
            hasPassword={loaderData.hasPassword}
            reauthProviders={loaderData.signInProviders}
          />
          <SubmitRow
            label={loaderData.hasPassword ? t('Change password') : t('Set password')}
            busyLabel={loaderData.hasPassword ? t('Changing…') : t('Setting…')}
            cancelTo="/"
            intent="password"
          />
        </Form>
      </SettingsSection>

      <SettingsSection title={said(TWO_STEP_TITLE)} lede={said(TWO_STEP_LEDE)}>
        <p className="text-sm text-ink-soft">
          <AccentLink to="/settings/two-step">
            {loaderData.twoStepOn ? t('It is on. Manage it') : t('It is off. Turn it on')}
          </AccentLink>
        </p>
      </SettingsSection>

      <SettingsSection title={t('Your assistant')} lede={said(ASSISTANT_SECTION_LEDE)}>
        <p className="text-sm text-ink-soft">
          <AccentLink to="/assistant">{said(ASSISTANT_TITLE)}</AccentLink>
        </p>
        {loaderData.apiKeys.connected ? (
          <p className="text-sm text-ink-soft">{said(ASSISTANT_SECTION_CONNECTED)}</p>
        ) : null}
      </SettingsSection>

      <SettingsSection title={t('API keys')} lede={said(API_KEYS_LEDE)}>
        {minted === null ? null : <MintedKeyNotice minted={minted} />}
        <Form method="post" className="space-y-5">
          <input type="hidden" name="intent" value="api-key-create" />
          <FailureNotice failure={apiKey} />
          <ApiKeyFields
            errors={apiKey.fields}
            hasPassword={loaderData.hasPassword}
            reauthProviders={loaderData.signInProviders}
          />
        </Form>
        <ApiKeyList section={loaderData.apiKeys} timeZone={loaderData.timeZone} />
      </SettingsSection>

      <SettingsSection
        id={CALENDAR_LINK_ID}
        title={t('Calendar link')}
        lede={said(CALENDAR_FEED_LEDE)}
      >
        <CalendarFeed
          url={state.feedUrl}
          link={loaderData.calendarLink}
          failure={state.section === 'calendar-feed' ? state.failure : NO_FAILURE}
        />
      </SettingsSection>

      <SettingsSection title={t('Download your data')} lede={said(EXPORT_LEDE)}>
        <FormNotice message={loaderData.exportRefusal} />
        <form method="post" action="/settings/export">
          <Button variant="quiet">{t('Download my data')}</Button>
        </form>
      </SettingsSection>

      <SettingsSection title={t('Delete this membership')} lede={said(DELETION_LEDE)}>
        <Form method="post" className="space-y-5">
          <input type="hidden" name="intent" value="delete-account" />
          <FailureNotice failure={account} />
          <DeleteAccountFields
            email={loaderData.email}
            errors={account.fields}
            hasPassword={loaderData.hasPassword}
            reauthProviders={loaderData.signInProviders}
          />
        </Form>
      </SettingsSection>
    </div>
  )
}
