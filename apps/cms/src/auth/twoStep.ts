import { addDataAndFileToRequest, type Endpoint, type PayloadRequest } from 'payload'
import { sendNotice } from '../email/send'
import type { Email } from '../email/templates'
import { recoveryReplacedEmail, twoStepOffEmail, twoStepOnEmail } from '../email/templates'
import { answer } from './changePassword'
import { currentPasswordOf, unprovenRefusal } from './currentPassword'
import { BAD_REQUEST, CONFLICT, refusal, signedInMember } from './mintKey'
import { mintTotpSecret, otpauthUri } from './totp'
import { tooManyCodes, wrongCode } from './twoStepChallenge'
import { noticeOfWrongCodes } from './twoStepNotice'
import {
  checkCode,
  confirmTwoStep,
  replaceRecoveryCodes,
  startTwoStep,
  stopTwoStep,
  twoStepStatus,
} from './twoStepStore'

const ALREADY_ON = 'Two-step sign-in is already on.'

const NOT_ON = 'Two-step sign-in is not on.'

const START_AGAIN = 'That setup was replaced by a newer one. Start again.'

const OK = 200

const CODE_NEEDED = 'Type a code from your app, or a recovery code.'

type Member = Exclude<ReturnType<typeof signedInMember>, Response>

const sessionOf = (member: Member): string => String((member as { _sid?: unknown })._sid ?? '')

const typedCode = (req: PayloadRequest): string => {
  const code = (req.data as { code?: unknown } | undefined)?.code
  return typeof code === 'string' ? code : ''
}

const memberEndpoint = (
  method: 'get' | 'post',
  path: string,
  act: (req: PayloadRequest, member: Member) => Promise<Response>,
): Endpoint => ({
  path,
  method,
  handler: async (req) => {
    const member = signedInMember(req)
    if (member instanceof Response) {
      return member
    }
    if (method === 'post') {
      await addDataAndFileToRequest(req)
    }
    return act(req, member)
  },
})

/**
 * Checks and spends a code, or throws the refusal the member sees. Answers the secret it was for, or
 * null when there is no longer one to check against.
 */
const provenByCode = async (
  req: PayloadRequest,
  member: Member,
  pending: boolean,
): Promise<string | null> => {
  const outcome = await checkCode(req.payload, member.id, typedCode(req), { pending })
  if (outcome.kind === 'accepted') {
    return outcome.sealed
  }
  if (outcome.kind === 'gone') {
    return null
  }
  if (outcome.kind === 'wrong' && outcome.last && !pending) {
    noticeOfWrongCodes(req, member, 'settings')
  }
  throw outcome.kind === 'wrong' ? wrongCode(BAD_REQUEST) : tooManyCodes()
}

const status = memberEndpoint('get', '/status', async (req, member) =>
  answer(await twoStepStatus(req.payload, member.id, sessionOf(member)), OK),
)

const start = memberEndpoint('post', '/start', async (req, member) => {
  const unproven = await unprovenRefusal(req, member, {
    password: currentPasswordOf(req.data),
    before: 'turning on two-step sign-in',
  })
  if (unproven !== null) {
    return unproven
  }
  const secret = mintTotpSecret()
  return (await startTwoStep(req.payload, member.id, secret))
    ? answer({ secret, uri: otpauthUri(secret, member.email) }, OK)
    : refusal(ALREADY_ON, CONFLICT)
})

const confirm = memberEndpoint('post', '/confirm', async (req, member) => {
  if ((await twoStepStatus(req.payload, member.id)).on) {
    return refusal(ALREADY_ON, CONFLICT)
  }
  const sealed = await provenByCode(req, member, true)
  const recoveryCodes =
    sealed === null
      ? null
      : await confirmTwoStep(req.payload, member.id, { sealed, sid: sessionOf(member) })
  if (recoveryCodes === null) {
    return refusal(START_AGAIN, CONFLICT)
  }
  sendNotice(req, member.email, twoStepOnEmail({ user: member }))
  return answer({ recoveryCodes }, OK)
})

const whileOn = (
  path: string,
  before: string,
  act: (req: PayloadRequest, member: Member) => Promise<Response>,
  email: (args: { readonly user: unknown }) => Email,
): Endpoint =>
  memberEndpoint('post', path, async (req, member) => {
    const { on, codeNeeded } = await twoStepStatus(req.payload, member.id, sessionOf(member))
    if (!on) {
      return refusal(NOT_ON, CONFLICT)
    }
    // A recovery code just stood in for the whole sign-in. Without a password, the only other proof
    // is a new sign-in, which would ask for a code this member may no longer have.
    const unproven =
      !codeNeeded && member.hasPassword === false
        ? null
        : await unprovenRefusal(req, member, { password: currentPasswordOf(req.data), before })
    if (unproven !== null) {
      return unproven
    }
    // Not counted as a guess: the page that sent it did not know yet that a code was needed.
    if (codeNeeded && typedCode(req).trim() === '') {
      return refusal(CODE_NEEDED, BAD_REQUEST)
    }
    if (codeNeeded && (await provenByCode(req, member, false)) === null) {
      return refusal(NOT_ON, CONFLICT)
    }
    const done = await act(req, member)
    if (done.ok) {
      sendNotice(req, member.email, email({ user: member }))
    }
    return done
  })

const stop = whileOn(
  '/stop',
  'turning off two-step sign-in',
  async (req, member) => {
    await stopTwoStep(req.payload, member.id)
    return answer({ ok: true }, OK)
  },
  twoStepOffEmail,
)

const renewRecoveryCodes = whileOn(
  '/recovery-codes',
  'making new recovery codes',
  async (req, member) => {
    const recoveryCodes = await replaceRecoveryCodes(req.payload, member.id)
    return recoveryCodes === null ? refusal(NOT_ON, CONFLICT) : answer({ recoveryCodes }, OK)
  },
  recoveryReplacedEmail,
)

export { confirm, renewRecoveryCodes, start, status, stop }
