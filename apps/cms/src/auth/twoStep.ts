import { addDataAndFileToRequest, type Endpoint, type PayloadRequest } from 'payload'
import { sendNotice } from '../email/send'
import type { Email } from '../email/templates'
import { recoveryReplacedEmail, twoStepOffEmail, twoStepOnEmail } from '../email/templates'
import { answer } from './changePassword'
import { currentPasswordOf, unprovenRefusal } from './currentPassword'
import { BAD_REQUEST, CONFLICT, refusal, signedInMember } from './mintKey'
import { usersSessionStore } from './sessionStore'
import { mintTotpSecret, otpauthUri } from './totp'
import { tooManyCodes, wrongCode } from './twoStepChallenge'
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

type Member = Exclude<ReturnType<typeof signedInMember>, Response>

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

/** Checks and spends a code, or throws the refusal the member sees. Answers the row it was for. */
const provenByCode = async (
  req: PayloadRequest,
  member: Member,
  pending: boolean,
): Promise<string> => {
  const outcome = await checkCode(req.payload, member.id, typedCode(req), { pending })
  if (outcome.kind === 'accepted') {
    return outcome.sealed
  }
  throw outcome.kind === 'wrong' ? wrongCode(BAD_REQUEST) : tooManyCodes()
}

const status = memberEndpoint('get', '/status', async (req, member) =>
  answer(await twoStepStatus(req.payload, member.id), OK),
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
  const recoveryCodes = await confirmTwoStep(req.payload, member.id, sealed)
  if (recoveryCodes === null) {
    return refusal(START_AGAIN, CONFLICT)
  }
  // A session that began without the second step, on a device that is not this one, ends here.
  await usersSessionStore.revoke({
    payload: req.payload,
    userId: member.id,
    except: String((member as { _sid?: unknown })._sid ?? ''),
  })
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
    if (!(await twoStepStatus(req.payload, member.id)).on) {
      return refusal(NOT_ON, CONFLICT)
    }
    const unproven = await unprovenRefusal(req, member, {
      password: currentPasswordOf(req.data),
      before,
    })
    if (unproven !== null) {
      return unproven
    }
    await provenByCode(req, member, false)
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
