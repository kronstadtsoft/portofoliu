import { encode } from 'uqr'
import { phrase } from '../i18n/text'
import { asNumber, asRecord, asText } from './cms-json'
import type { CmsReader } from './cms-read.server'
import { type FormFailure, readFailure } from './payload-errors'
import { rawOf } from './settings-fields'
import { refusedCurrentPassword, WRONG_CURRENT } from './settings-write.server'
import type { TwoStepState } from './two-step'

const REFUSED = phrase('Nothing was changed. Try again in a moment.')

const UNREADABLE = phrase(
  'The answer could not be read. Open this page again to see whether two-step sign-in is on.',
)

const MISSING_CODE = phrase('Enter the code from your app.')

/** Whether two-step sign-in is on, and how many recovery codes are left. */
export async function twoStepStatus(cms: CmsReader): Promise<TwoStepState> {
  const body = asRecord(await cms.read('/api/two-step/status'))
  return {
    on: body?.['on'] === true,
    since: asText(body?.['since']),
    recoveryLeft: asNumber(body?.['recoveryLeft']) ?? 0,
    codeNeeded: body?.['codeNeeded'] !== false,
  }
}

export interface Setup {
  readonly secret: string
  readonly uri: string
}

type Outcome<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly failure: FormFailure }

const refused = (failure: FormFailure): { readonly ok: false; readonly failure: FormFailure } => ({
  ok: false,
  failure,
})

async function send(
  cms: CmsReader,
  path: string,
  body: Record<string, string>,
): Promise<Outcome<Record<string, unknown>>> {
  const response = await cms.fetch(`/api/two-step/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (await refusedCurrentPassword(response)) {
    return refused(WRONG_CURRENT)
  }
  if (!response.ok) {
    return refused(await readFailure(response, REFUSED))
  }
  const value = asRecord(await response.json().catch(() => null))
  return value === null ? refused({ message: UNREADABLE, fields: {} }) : { ok: true, value }
}

// The page leaves the field out where the server needs no code.
const codeMissing = (form: FormData): boolean =>
  form.has('code') && rawOf(form, 'code').trim() === ''

const noCode = refused({ message: null, fields: { code: MISSING_CODE } })

function recoveryCodesOf(sent: Outcome<Record<string, unknown>>): Outcome<readonly string[]> {
  if (!sent.ok) {
    return sent
  }
  const codes = sent.value['recoveryCodes']
  return Array.isArray(codes) && codes.every((code) => typeof code === 'string')
    ? { ok: true, value: codes }
    : refused({ message: UNREADABLE, fields: {} })
}

export async function startTwoStep(cms: CmsReader, form: FormData): Promise<Outcome<Setup>> {
  const sent = await send(cms, 'start', { currentPassword: rawOf(form, 'currentPassword') })
  if (!sent.ok) {
    return sent
  }
  const [secret, uri] = [asText(sent.value['secret']), asText(sent.value['uri'])]
  return secret === null || uri === null
    ? refused({ message: UNREADABLE, fields: {} })
    : { ok: true, value: { secret, uri } }
}

export async function confirmTwoStep(
  cms: CmsReader,
  form: FormData,
): Promise<Outcome<readonly string[]>> {
  return codeMissing(form)
    ? noCode
    : recoveryCodesOf(await send(cms, 'confirm', { code: rawOf(form, 'code') }))
}

const withProof = (form: FormData) => ({
  code: rawOf(form, 'code'),
  currentPassword: rawOf(form, 'currentPassword'),
})

export async function stopTwoStep(cms: CmsReader, form: FormData): Promise<Outcome<unknown>> {
  return codeMissing(form) ? noCode : await send(cms, 'stop', withProof(form))
}

export async function renewRecoveryCodes(
  cms: CmsReader,
  form: FormData,
): Promise<Outcome<readonly string[]>> {
  return codeMissing(form)
    ? noCode
    : recoveryCodesOf(await send(cms, 'recovery-codes', withProof(form)))
}

export interface QrPicture {
  readonly size: number
  readonly path: string
}

/** The dark squares of a QR code as one SVG path, a unit to a square. */
export function qrPicture(text: string): QrPicture {
  const { data, size } = encode(text, { border: 4, ecc: 'M' })
  const path = data
    .flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : [])))
    .join('')
  return { size, path }
}
