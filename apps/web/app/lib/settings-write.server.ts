import { isFeedToken, passwordProblemCodeOf, SUPPORT_ADDRESS } from '@portfolio/shared'
import { phrase, t } from '../i18n/text'
import { apiKeyBody, apiKeyProblem, type MintedKey, readMintedKey } from './api-keys'
import type { CmsUser } from './cms.server'
import { asRecord, asRelationId } from './cms-json'
import { type CmsReader, keepingDraft } from './cms-read.server'
import { type WriteResult, writeDoc } from './ledger-write.server'
import {
  type FieldErrors,
  type FormFailure,
  isRefusal,
  NO_FAILURE,
  payloadErrors,
  REFUSAL_FALLBACK,
  readFailure,
  WRITE_FALLBACK,
} from './payload-errors'
import {
  currentPasswordProblem,
  deletionProblem,
  missingSettings,
  passwordChangeProblem,
  rawOf,
  readSettings,
  settingsInput,
  tagBody,
  WRONG_CURRENT_PASSWORD,
} from './settings-fields'
import { revokeAppleTokens } from './social-auth.server'

const INVALID_CURRENT_PASSWORD = 'INVALID_CURRENT_PASSWORD'

const NO_USER_TO_DELETE = phrase(
  'This session does not name a member, so there is nothing to delete.',
)

const MINT_REFUSED = phrase('No key was created. Try again in a moment.')

const MINT_UNREADABLE = phrase(
  'A key may have been created, but the answer could not be read, so it is not shown here. Check the list below and remove any key you did not mean to keep.',
)

const deletionRefused = (): string =>
  t(
    'The membership was not deleted. Some of its data may already be gone. Write to {address} before trying again.',
    { address: SUPPORT_ADDRESS },
  )

export interface WriteOutcome {
  readonly ok: boolean
  readonly failure: FormFailure
}

export interface LedgerSettingsOutcome extends WriteOutcome {
  readonly baseCurrencyChanged: boolean
  readonly ownerId: number | null
}

export type PasswordSaved = 'password' | 'password-disconnected' | 'password-partial'

export type PasswordOutcome =
  | { readonly ok: true; readonly saved: PasswordSaved }
  | { readonly ok: false; readonly failure: FormFailure }

// Anything but a plain 'ended' or 'kept' is reported as the partial case, so the confirmation
// never claims more was ended than the CMS said.
export function passwordSaved(access: unknown): PasswordSaved {
  if (access === 'kept') {
    return 'password'
  }
  return access === 'ended' ? 'password-disconnected' : 'password-partial'
}

const DONE: WriteOutcome = { ok: true, failure: NO_FAILURE }

function refused(message: string): WriteOutcome {
  return { ok: false, failure: { message, fields: {} } }
}

function invalid(fields: FieldErrors): { readonly ok: false; readonly failure: FormFailure } {
  return { ok: false, failure: { message: null, fields } }
}

function outcomeOf(result: WriteResult): WriteOutcome {
  return result.ok ? DONE : { ok: false, failure: result.failure }
}

const UNCHANGED_LEDGER = { baseCurrencyChanged: false, ownerId: null } as const

export function saveLedgerSettings(cms: CmsReader, form: FormData): Promise<LedgerSettingsOutcome> {
  return keepingDraft(
    () => writeLedgerSettings(cms, form),
    (failure) => ({ ok: false, failure, ...UNCHANGED_LEDGER }),
  )
}

async function writeLedgerSettings(cms: CmsReader, form: FormData): Promise<LedgerSettingsOutcome> {
  const input = settingsInput(form)
  if (Object.keys(input.fields).length > 0) {
    return { ...invalid(input.fields), ...UNCHANGED_LEDGER }
  }
  const mine = await cms.read('/api/user-settings/mine')
  const previous = readSettings(mine)
  if (previous.id === null) {
    return { ...refused(missingSettings()), ...UNCHANGED_LEDGER }
  }
  const written = await writeDoc(cms, `/api/user-settings/${previous.id}`, 'PATCH', input.body)
  if (!written.ok) {
    return { ok: false, failure: written.failure, ...UNCHANGED_LEDGER }
  }
  return {
    ok: true,
    failure: NO_FAILURE,
    baseCurrencyChanged: input.body['baseCurrency'] !== previous.baseCurrency,
    ownerId: asRelationId(asRecord(mine)?.['owner']) ?? written.owner ?? null,
  }
}

export async function saveTag(cms: CmsReader, id: string, form: FormData): Promise<WriteOutcome> {
  const body = tagBody(form)
  if (body['name'] === '') {
    return invalid({ name: t('A tag needs a name.') })
  }
  return outcomeOf(await writeDoc(cms, `/api/tags/${id}`, 'PATCH', body))
}

export async function removeTag(cms: CmsReader, id: string): Promise<WriteOutcome> {
  return outcomeOf(await writeDoc(cms, `/api/tags/${id}`, 'DELETE'))
}

export type MintOutcome =
  | { readonly ok: true; readonly minted: MintedKey }
  | { readonly ok: false; readonly failure: FormFailure }

async function readMinted(response: Response): Promise<MintedKey | null> {
  try {
    return readMintedKey(await response.json())
  } catch {
    return null
  }
}

export async function refusedCurrentPassword(response: Response): Promise<boolean> {
  if (response.status !== 400) {
    return false
  }
  const body = asRecord(
    await response
      .clone()
      .json()
      .catch(() => null),
  )
  return body?.['code'] === INVALID_CURRENT_PASSWORD
}

export const WRONG_CURRENT: FormFailure = {
  message: null,
  fields: { currentPassword: WRONG_CURRENT_PASSWORD },
}

export async function mintApiKey(
  cms: CmsReader,
  form: FormData,
  hasPassword = true,
): Promise<MintOutcome> {
  const problem = { ...apiKeyProblem(form), ...(hasPassword ? currentPasswordProblem(form) : {}) }
  if (Object.keys(problem).length > 0) {
    return { ok: false, failure: { message: null, fields: problem } }
  }
  const response = await cms.fetch('/api/api-keys/mint', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...apiKeyBody(form), currentPassword: rawOf(form, 'currentPassword') }),
  })
  if (await refusedCurrentPassword(response)) {
    return { ok: false, failure: WRONG_CURRENT }
  }
  if (!response.ok) {
    return { ok: false, failure: await readFailure(response, MINT_REFUSED) }
  }
  const minted = await readMinted(response)
  return minted === null
    ? { ok: false, failure: { message: MINT_UNREADABLE, fields: {} } }
    : { ok: true, minted }
}

export async function revokeApiKey(cms: CmsReader, id: string): Promise<WriteOutcome> {
  return outcomeOf(await writeDoc(cms, `/api/api-keys/${id}`, 'DELETE'))
}

export type CalendarLinkOutcome =
  | { readonly ok: true; readonly token: string }
  | { readonly ok: false; readonly failure: FormFailure }

/** Makes a new calendar link and returns its secret, which ends the link before it. */
export async function createCalendarLink(cms: CmsReader): Promise<CalendarLinkOutcome> {
  const response = await cms.fetch('/api/calendar-links/mint', { method: 'POST' })
  if (!response.ok) {
    return { ok: false, failure: await readFailure(response, WRITE_FALLBACK) }
  }
  const token = asRecord(await response.json().catch(() => null))?.['token']
  return isFeedToken(token)
    ? { ok: true, token }
    : { ok: false, failure: { message: WRITE_FALLBACK, fields: {} } }
}

export async function endCalendarLink(cms: CmsReader): Promise<WriteOutcome> {
  return outcomeOf(await writeDoc(cms, '/api/calendar-links/end', 'POST'))
}

export async function changePassword(
  cms: CmsReader,
  form: FormData,
  email: string,
  hasPassword = true,
): Promise<PasswordOutcome> {
  const problem = passwordChangeProblem(form, email, hasPassword)
  if (Object.keys(problem).length > 0) {
    return invalid(problem)
  }
  const response = await cms.fetch('/api/users/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      currentPassword: hasPassword ? rawOf(form, 'currentPassword') : '',
      newPassword: rawOf(form, 'newPassword'),
      disconnect: form.get('disconnect') === 'true',
    }),
  })
  const body = asRecord(await response.json().catch(() => null))
  if (response.ok && body?.['ok'] === true) {
    return { ok: true, saved: passwordSaved(body['access']) }
  }
  if (body?.['code'] === INVALID_CURRENT_PASSWORD) {
    return { ok: false, failure: WRONG_CURRENT }
  }
  const failure = payloadErrors(body, isRefusal(response) ? REFUSAL_FALLBACK : WRITE_FALLBACK)
  return failure.message !== null && passwordProblemCodeOf(failure.message) !== null
    ? invalid({ newPassword: failure.message })
    : { ok: false, failure }
}

export async function deleteAccount(
  cms: CmsReader,
  user: CmsUser | null,
  form: FormData,
  env?: Env,
): Promise<WriteOutcome> {
  if (user === null) {
    return refused(NO_USER_TO_DELETE)
  }
  const requirePassword = user.hasPassword !== false
  const problem = deletionProblem(form, user.email, requirePassword)
  if (Object.keys(problem).length > 0) {
    return invalid(problem)
  }
  const response = await cms.fetch('/api/users/delete-membership', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      currentPassword: requirePassword ? rawOf(form, 'currentPassword') : '',
    }),
  })
  if (await refusedCurrentPassword(response)) {
    return { ok: false, failure: WRONG_CURRENT }
  }
  if (!response.ok) {
    return { ok: false, failure: await readFailure(response, deletionRefused()) }
  }
  if (env !== undefined) {
    const body = asRecord(await response.json().catch(() => null))
    const rawTokens = body?.['appleRevocationTokens']
    if (Array.isArray(rawTokens)) {
      const tokens = rawTokens.filter((entry): entry is string => typeof entry === 'string')
      await revokeAppleTokens(env, tokens)
    }
  }
  return DONE
}
