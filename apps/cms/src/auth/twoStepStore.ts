import {
  openJson,
  RECOVERY_CODE_COUNT,
  readTwoStepCode,
  sealJson,
  sha256Hex,
  type TwoStepCode,
} from '@portfolio/shared'
import type { Payload } from 'payload'
import { matchingStep, mintRecoveryCode } from './totp'

// Each statement is one atomic write on the member's own row, for the reason sessionStore gives:
// a Payload save writes the whole row back, so two sign-ins that overlapped could each spend the
// same code, or restore one the other had spent.

const SECRET_SEAL = { salt: 'portofoliu-two-step-salt-v1', info: 'totp-secret-v1' } as const

const ATTEMPTS = 10

const WINDOW_MS = 15 * 60 * 1000

interface Statement {
  bind: (...values: unknown[]) => Statement
}

interface Answer {
  readonly meta: { readonly changes: number }
  readonly results?: readonly unknown[]
}

interface SqlClient {
  prepare: (query: string) => Statement
  batch: (statements: Statement[]) => Promise<Answer[]>
}

const run = async (payload: Payload, query: string, ...values: unknown[]): Promise<Answer> => {
  const { client } = payload.db as unknown as { client: SqlClient }
  const [answer] = await client.batch([client.prepare(query).bind(...values)])
  return answer ?? { meta: { changes: 0 } }
}

const changed = async (payload: Payload, query: string, ...values: unknown[]): Promise<boolean> =>
  (await run(payload, query, ...values)).meta.changes > 0

const START = `INSERT INTO two_step (owner_id, secret, last_step, attempts)
VALUES (?1, ?2, 0, 0)
ON CONFLICT (owner_id) DO UPDATE SET secret = ?2, last_step = 0, attempts = 0, window_started_at = NULL
WHERE confirmed_at IS NULL`

// Counted before the code is looked at, so guesses sent at the same moment are all counted.
const ATTEMPT = `UPDATE two_step SET
attempts = CASE WHEN window_started_at > ?2 THEN attempts + 1 ELSE 1 END,
window_started_at = CASE WHEN window_started_at > ?2 THEN window_started_at ELSE ?3 END
WHERE owner_id = ?1 AND (confirmed_at IS NOT NULL) = ?4
AND (window_started_at IS NULL OR window_started_at <= ?2 OR attempts < ${ATTEMPTS})
RETURNING secret, last_step, recovery_codes, attempts`

const SPEND_STEP = `UPDATE two_step SET last_step = ?2, attempts = 0, window_started_at = NULL
WHERE owner_id = ?1 AND secret = ?3 AND last_step < ?2`

const SPEND_RECOVERY = `UPDATE two_step SET recovery_codes = ?2, attempts = 0, window_started_at = NULL
WHERE owner_id = ?1 AND recovery_codes = ?3`

const CONFIRM = `UPDATE two_step SET confirmed_at = ?2, recovery_codes = ?3
WHERE owner_id = ?1 AND secret = ?4 AND confirmed_at IS NULL`

const REPLACE_RECOVERY = `UPDATE two_step SET recovery_codes = ?2
WHERE owner_id = ?1 AND confirmed_at IS NOT NULL`

const STATUS = `SELECT confirmed_at, recovery_codes FROM two_step
WHERE owner_id = ?1 AND confirmed_at IS NOT NULL`

const STOP = 'DELETE FROM two_step WHERE owner_id = ?1'

const listOf = (stored: unknown): readonly string[] => {
  try {
    const parsed: unknown = JSON.parse(String(stored ?? '[]'))
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : []
  } catch {
    return []
  }
}

export interface TwoStepStatus {
  readonly on: boolean
  readonly since: string | null
  readonly recoveryLeft: number
}

const twoStepStatus = async (payload: Payload, owner: number): Promise<TwoStepStatus> => {
  const { results } = await run(payload, STATUS, owner)
  const row = results?.[0] as { confirmed_at: string; recovery_codes: unknown } | undefined
  return row === undefined
    ? { on: false, since: null, recoveryLeft: 0 }
    : { on: true, since: row.confirmed_at, recoveryLeft: listOf(row.recovery_codes).length }
}

/** Keeps a new secret, not yet in use. False when two-step sign-in is already on. */
const startTwoStep = async (payload: Payload, owner: number, secret: string): Promise<boolean> =>
  changed(payload, START, owner, await sealJson(payload.secret, SECRET_SEAL, { secret }))

export type CodeOutcome =
  | {
      readonly kind: 'accepted'
      readonly used: TwoStepCode['kind']
      readonly recoveryLeft: number
      /** The stored secret the code was checked against. */
      readonly sealed: string
    }
  | { readonly kind: 'wrong'; readonly last: boolean }
  | { readonly kind: 'too-many' }

interface Attempted {
  readonly secret: string
  readonly recovery_codes: string | null
  readonly attempts: number
}

const spendCode = async (
  payload: Payload,
  owner: number,
  row: Attempted,
  code: TwoStepCode,
  now: Date,
): Promise<boolean> => {
  if (code.kind === 'recovery') {
    const digest = await sha256Hex(code.code)
    const codes = listOf(row.recovery_codes)
    return (
      codes.includes(digest) &&
      (await changed(
        payload,
        SPEND_RECOVERY,
        owner,
        JSON.stringify(codes.filter((item) => item !== digest)),
        row.recovery_codes,
      ))
    )
  }
  const opened = await openJson(payload.secret, SECRET_SEAL, row.secret)
  if (typeof opened?.['secret'] !== 'string') {
    // The signing secret was rotated. A recovery code still works, since it is only a digest.
    payload.logger.error({ msg: 'a two-step secret does not open', userId: owner })
    return false
  }
  const step = await matchingStep(opened['secret'], code.code, now)
  return step !== null && (await changed(payload, SPEND_STEP, owner, step, row.secret))
}

/**
 * Checks a code and spends it: each works once. `pending` is the setup, where only the app's own
 * code counts, since the recovery codes do not exist yet.
 */
const checkCode = async (
  payload: Payload,
  owner: number,
  typed: string,
  { pending = false, now = new Date() }: { readonly pending?: boolean; readonly now?: Date } = {},
): Promise<CodeOutcome> => {
  const { results } = await run(
    payload,
    ATTEMPT,
    owner,
    new Date(now.getTime() - WINDOW_MS).toISOString(),
    now.toISOString(),
    pending ? 0 : 1,
  )
  const row = results?.[0] as Attempted | undefined
  if (row === undefined) {
    return { kind: 'too-many' }
  }
  const code = readTwoStepCode(typed)
  if (code === null || !(await spendCode(payload, owner, row, code, now))) {
    return { kind: 'wrong', last: row.attempts >= ATTEMPTS }
  }
  const left = listOf(row.recovery_codes).length
  return {
    kind: 'accepted',
    used: code.kind,
    recoveryLeft: code.kind === 'recovery' ? left - 1 : left,
    sealed: row.secret,
  }
}

const mintRecoveryCodes = async (): Promise<{
  readonly codes: readonly string[]
  readonly stored: string
}> => {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, mintRecoveryCode)
  return { codes, stored: JSON.stringify(await Promise.all(codes.map(sha256Hex))) }
}

/** Turns it on for the secret that was just checked, and answers the codes shown only once. */
const confirmTwoStep = async (
  payload: Payload,
  owner: number,
  sealed: string,
  now: Date = new Date(),
): Promise<readonly string[] | null> => {
  const { codes, stored } = await mintRecoveryCodes()
  return (await changed(payload, CONFIRM, owner, now.toISOString(), stored, sealed)) ? codes : null
}

const replaceRecoveryCodes = async (
  payload: Payload,
  owner: number,
): Promise<readonly string[] | null> => {
  const { codes, stored } = await mintRecoveryCodes()
  return (await changed(payload, REPLACE_RECOVERY, owner, stored)) ? codes : null
}

const stopTwoStep = (payload: Payload, owner: number): Promise<boolean> =>
  changed(payload, STOP, owner)

export {
  ATTEMPTS,
  checkCode,
  confirmTwoStep,
  replaceRecoveryCodes,
  startTwoStep,
  stopTwoStep,
  twoStepStatus,
  WINDOW_MS,
}
