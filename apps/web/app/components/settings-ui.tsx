import {
  API_KEY_SCOPE_LABELS,
  API_KEY_SCOPES,
  LEDGER_UPSIDE_BASES,
  LEDGER_UPSIDE_BASIS_LABELS,
  MAX_ANCHORING_STREAK,
  MAX_API_KEY_LABEL,
  MIN_ANCHORING_STREAK,
  PASSWORD_RULE,
  type SocialProvider,
} from '@portfolio/shared'
import type { ReactNode } from 'react'
import { Form } from 'react-router'
import {
  API_KEY_LABEL_LABEL,
  API_KEY_REMOVE_NOTE,
  API_KEY_SCOPE_LABEL,
  type ApiKeyRow,
  type ApiKeySection,
  LAST_USED_NOTE,
  MCP_CONNECTION_NOTE,
  MCP_CONNECTION_TAG,
  MINTED_ONCE,
  type MintedKey,
  operationsNote,
  planNote,
  UNRECOGNISED_SCOPE_LABEL,
} from '../lib/api-keys'
import { formatStamp } from '../lib/formats'
import type { Draft } from '../lib/ledger-fields'
import type { FieldErrors } from '../lib/payload-errors'
import { CURRENCY_OPTIONS, optionsFrom, type SelectOption } from '../lib/select-options'
import {
  ANCHORING_FLAG_HINT,
  ANCHORING_FLAG_LABEL,
  ANCHORING_THRESHOLD_HINT,
  ANCHORING_THRESHOLD_LABEL,
  CURRENCY_WARNING,
  DELETION_LABEL,
  type SettingsTag,
  TAG_DELETE_NOTE,
  THRESHOLD_FIELDS,
  TIME_ZONE_HINT,
  UPSIDE_BASIS_HINT,
} from '../lib/settings-fields'
import { CheckboxField, controlClass, NumberField, SelectField, TextField } from './form'
import { PasswordField } from './password-field'
import { SignInAgain } from './social-auth'
import { Button, CODE_VALUE, HiddenUsername, KICKER, useBusy } from './ui'

const REMOVE_SUMMARY =
  "relative cursor-pointer text-xs text-ink-faint transition-colors after:absolute after:-inset-x-2 after:-inset-y-3 after:content-[''] hover:text-down"

const UPSIDE_BASIS_OPTIONS = optionsFrom(LEDGER_UPSIDE_BASES, LEDGER_UPSIDE_BASIS_LABELS)

const API_KEY_SCOPE_OPTIONS = optionsFrom(API_KEY_SCOPES, API_KEY_SCOPE_LABELS)

export function SettingsSection({
  id,
  title,
  lede,
  children,
}: {
  id?: string
  title: string
  lede: string
  children: ReactNode
}) {
  return (
    <section id={id} className="border-t border-hairline pt-7">
      <h2 className="font-display text-xl font-medium tracking-tightest">{title}</h2>
      <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-ink-soft">{lede}</p>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  )
}

export function LedgerFields({
  draft,
  errors,
  timeZones,
}: {
  draft: Draft
  errors: FieldErrors
  timeZones: readonly SelectOption[]
}) {
  return (
    <>
      <SelectField
        label="Base currency"
        name="baseCurrency"
        options={CURRENCY_OPTIONS}
        defaultValue={draft['baseCurrency']}
        hint={CURRENCY_WARNING}
        error={errors['baseCurrency']}
      />
      {THRESHOLD_FIELDS.map((field) => (
        <NumberField
          key={field.name}
          label={field.label}
          name={field.name}
          step="1"
          min={1}
          defaultValue={draft[field.name]}
          hint={field.hint}
          error={errors[field.name]}
        />
      ))}
      <SelectField
        label="Upside basis"
        name="ledgerUpsideBasis"
        options={UPSIDE_BASIS_OPTIONS}
        defaultValue={draft['ledgerUpsideBasis']}
        hint={UPSIDE_BASIS_HINT}
        error={errors['ledgerUpsideBasis']}
      />
      <SelectField
        label="Time zone"
        name="timeZone"
        options={timeZones}
        defaultValue={draft['timeZone']}
        hint={TIME_ZONE_HINT}
        error={errors['timeZone']}
      />
      <ResearchFields draft={draft} errors={errors} />
    </>
  )
}

function ResearchFields({ draft, errors }: { draft: Draft; errors: FieldErrors }) {
  return (
    <fieldset className="space-y-5 border-0 border-t border-hairline p-0 pt-5">
      <legend className={`px-0 ${KICKER}`}>Research</legend>
      <NumberField
        label={ANCHORING_THRESHOLD_LABEL}
        name="anchoringStreakThreshold"
        step="1"
        min={MIN_ANCHORING_STREAK}
        max={MAX_ANCHORING_STREAK}
        defaultValue={draft['anchoringStreakThreshold']}
        hint={ANCHORING_THRESHOLD_HINT}
        error={errors['anchoringStreakThreshold']}
      />
      <CheckboxField
        label={ANCHORING_FLAG_LABEL}
        name="anchoringFlagEnabled"
        defaultChecked={draft['anchoringFlagEnabled'] === 'true'}
        hint={ANCHORING_FLAG_HINT}
      />
    </fieldset>
  )
}

export interface TagFailure {
  readonly id: number
  readonly draft: Draft | null
  readonly message: string | undefined
}

function TagRow({ tag, refused }: { tag: SettingsTag; refused: TagFailure | null }) {
  const error = refused === null ? undefined : refused.message
  const typed = refused === null ? null : refused.draft
  const name = typed?.['name'] ?? tag.name
  const color = typed?.['color'] ?? tag.color
  return (
    <li className="border-b border-hairline py-3.5 last:border-b-0">
      <div className="flex flex-wrap items-center gap-3">
        <Form method="post" className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
          <input type="hidden" name="intent" value="tag" />
          <input type="hidden" name="id" value={tag.id} />
          <input
            id={`tag-color-${tag.id}`}
            name="color"
            type="color"
            defaultValue={color}
            aria-label={`Colour — ${tag.name}`}
            className="size-8 shrink-0 cursor-pointer rounded-md border border-hairline bg-surface p-1"
          />
          <input
            id={`tag-name-${tag.id}`}
            name="name"
            type="text"
            required={true}
            defaultValue={name}
            aria-label={`Name — ${tag.name}`}
            aria-invalid={error === undefined ? undefined : true}
            className={controlClass(error !== undefined, 'min-w-40 flex-1')}
          />
          <Button variant="quiet">Save</Button>
        </Form>
        <details className="shrink-0">
          <summary className={REMOVE_SUMMARY}>Remove</summary>
          <div className="mt-2.5 space-y-2.5">
            <p className="max-w-sm text-xs leading-relaxed text-ink-soft">{TAG_DELETE_NOTE}</p>
            <Form method="post">
              <input type="hidden" name="intent" value="tag-delete" />
              <input type="hidden" name="id" value={tag.id} />
              <Button variant="quiet" className="text-down hover:border-down">
                Yes, remove {tag.name}
              </Button>
            </Form>
          </div>
        </details>
      </div>
      {error === undefined ? null : <p className="mt-1.5 text-xs text-down">{error}</p>}
    </li>
  )
}

export function TagList({
  tags,
  refused,
}: {
  tags: readonly SettingsTag[]
  refused: TagFailure | null
}) {
  if (tags.length === 0) {
    return (
      <p className="text-sm text-ink-faint">
        No tags yet. They are created from a research note, and appear here once one exists.
      </p>
    )
  }
  return (
    <ul>
      {tags.map((tag) => (
        <TagRow key={tag.id} tag={tag} refused={refused?.id === tag.id ? refused : null} />
      ))}
    </ul>
  )
}

export function MintedKeyNotice({ minted }: { minted: MintedKey }) {
  return (
    <div className="rounded-md border border-accent/40 bg-accent-wash px-5 py-4">
      <p className={`mb-2 ${KICKER}`}>
        {minted.label} — {API_KEY_SCOPE_LABELS[minted.scope]}
      </p>
      <code className={CODE_VALUE}>{minted.key}</code>
      <p className="mt-2.5 max-w-lg text-xs leading-relaxed text-ink-soft">{MINTED_ONCE}</p>
    </div>
  )
}

const FRESH_SIGN_IN_NOTE =
  'You sign in with Apple or Google, so no password is needed. Confirm with a new sign-in ' +
  'first, then finish here within five minutes.'

/** What proves it is the member: the password, or a new sign-in for one who has none. */
export function ProofField({
  hasPassword,
  providers,
  next = '/settings',
  hint,
  error,
}: {
  hasPassword: boolean
  providers: readonly SocialProvider[]
  /** The page a member who signs in again comes back to. */
  next?: string
  hint?: string
  error: string | undefined
}) {
  return hasPassword ? (
    <PasswordField
      label="Current password"
      name="currentPassword"
      autoComplete="current-password"
      hint={hint}
      error={error}
    />
  ) : (
    <SignInAgain providers={providers} next={next}>
      {FRESH_SIGN_IN_NOTE}
    </SignInAgain>
  )
}

export function ApiKeyFields({
  errors,
  hasPassword,
  reauthProviders,
}: {
  errors: FieldErrors
  hasPassword: boolean
  reauthProviders: readonly SocialProvider[]
}) {
  const busy = useBusy('api-key-create')
  return (
    <>
      <TextField
        label={API_KEY_LABEL_LABEL}
        name="label"
        required={true}
        placeholder="Laptop scripts"
        hint={`A name only you see. It tells you which key to remove later. At most ${MAX_API_KEY_LABEL} characters.`}
        error={errors['label']}
      />
      <SelectField
        label={API_KEY_SCOPE_LABEL}
        name="scope"
        options={API_KEY_SCOPE_OPTIONS}
        defaultValue="read"
        hint="A read-only key is refused every write. Neither scope reaches another member’s ledger."
        error={errors['scope']}
      />
      <ProofField
        hasPassword={hasPassword}
        providers={reauthProviders}
        hint="A new key can read your ledger, so it takes your password."
        error={errors['currentPassword']}
      />
      <div className="border-t border-hairline pt-5">
        <Button disabled={busy}>{busy ? 'Creating…' : 'Create a key'}</Button>
      </div>
    </>
  )
}

function ApiKeyRowItem({ apiKey, timeZone }: { apiKey: ApiKeyRow; timeZone: string }) {
  const lastUsed = formatStamp(apiKey.lastUsedAt, timeZone)
  return (
    <li className="border-b border-hairline py-3.5 last:border-b-0">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-ink">
            {apiKey.label}
            <span className="ml-2 text-xs text-ink-faint">
              {apiKey.scope === null
                ? UNRECOGNISED_SCOPE_LABEL
                : API_KEY_SCOPE_LABELS[apiKey.scope]}
            </span>
          </p>
          {apiKey.connection ? (
            <p className="mt-1 text-xs text-accent">{MCP_CONNECTION_TAG}</p>
          ) : null}
          <p className="mt-1 font-mono text-xs text-ink-faint">{apiKey.keyPrefix}…</p>
          <p className="mt-1 text-xs text-ink-soft">
            {lastUsed === null ? 'Never used' : `Last used ${lastUsed}`}
            <span className="text-ink-faint"> · {operationsNote(apiKey.operationsToday)}</span>
          </p>
        </div>
        <details className="shrink-0">
          <summary className={REMOVE_SUMMARY}>Remove</summary>
          <div className="mt-2.5 space-y-2.5">
            <p className="max-w-sm text-xs leading-relaxed text-ink-soft">{API_KEY_REMOVE_NOTE}</p>
            <Form method="post">
              <input type="hidden" name="intent" value="api-key-delete" />
              <input type="hidden" name="id" value={apiKey.id} />
              <Button variant="quiet" className="text-down hover:border-down">
                Yes, remove {apiKey.label}
              </Button>
            </Form>
          </div>
        </details>
      </div>
    </li>
  )
}

export function ApiKeyList({ section, timeZone }: { section: ApiKeySection; timeZone: string }) {
  return (
    <div className="space-y-2.5">
      {section.keys.length === 0 ? (
        <p className="text-sm text-ink-faint">
          No keys yet. A key lets a program use your ledger without your password.
        </p>
      ) : (
        <ul>
          {section.keys.map((apiKey) => (
            <ApiKeyRowItem key={apiKey.id} apiKey={apiKey} timeZone={timeZone} />
          ))}
        </ul>
      )}
      {section.connected ? (
        <p className="max-w-lg text-xs leading-relaxed text-ink-soft">{MCP_CONNECTION_NOTE}</p>
      ) : null}
      <p className="max-w-lg text-xs leading-relaxed text-ink-faint">
        {planNote(section.plan, section.operationsToday)}
      </p>
      <p className="max-w-lg text-xs leading-relaxed text-ink-faint">{LAST_USED_NOTE}</p>
    </div>
  )
}

export function DeleteAccountFields({
  email,
  errors,
  hasPassword,
  reauthProviders,
}: {
  email: string
  errors: FieldErrors
  hasPassword: boolean
  reauthProviders: readonly SocialProvider[]
}) {
  const busy = useBusy('delete-account')
  return (
    <>
      <TextField
        label={DELETION_LABEL}
        name="confirmEmail"
        type="email"
        autoComplete="off"
        required={true}
        hint={`Type ${email} to confirm.`}
        error={errors['confirmEmail']}
      />
      <ProofField
        hasPassword={hasPassword}
        providers={reauthProviders}
        error={errors['currentPassword']}
      />
      <div className="border-t border-hairline pt-5">
        <Button variant="quiet" disabled={busy} className="text-down hover:border-down">
          {busy ? 'Deleting…' : 'Delete this membership'}
        </Button>
      </div>
    </>
  )
}

export function PasswordFields({
  email,
  errors,
  hasPassword,
  reauthProviders,
}: {
  email: string
  errors: FieldErrors
  hasPassword: boolean
  reauthProviders: readonly SocialProvider[]
}) {
  return (
    <>
      <HiddenUsername value={email} />
      <ProofField
        hasPassword={hasPassword}
        providers={reauthProviders}
        error={errors['currentPassword']}
      />
      <PasswordField
        label="New password"
        name="newPassword"
        autoComplete="new-password"
        hint={PASSWORD_RULE}
        rule={{ email }}
        error={errors['newPassword']}
      />
      <PasswordField
        label="Repeat the new password"
        name="confirmation"
        autoComplete="new-password"
        matches="newPassword"
        error={errors['confirmation']}
      />
      <CheckboxField
        label="Also disconnect assistants, API keys and the calendar link"
        name="disconnect"
        defaultChecked={true}
        hint="Recommended if you think someone else knew the old password. Every other device is signed out either way."
      />
    </>
  )
}
