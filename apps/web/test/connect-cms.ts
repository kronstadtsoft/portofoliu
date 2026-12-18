export const USER_ID = 7

export const EMAIL = 'bob@example.invalid'

export const APPROVAL = 'a-session-approval-the-cms-sealed'

export interface ApprovalCall {
  readonly txn: unknown
  readonly currentPassword: unknown
}

export interface ConnectCms {
  readonly fetch: (url: string, init?: RequestInit) => Promise<Response>
  readonly approvals: ApprovalCall[]
  readonly askedClients: (string | null)[]
}

export interface ConnectCmsOptions {
  readonly passwordRequired?: boolean
  readonly heldClient?: string
  readonly approve?: (call: ApprovalCall) => Response
}

const approving = (): Response => Response.json({ approval: APPROVAL })

/** The CMS as /connect meets it: who is signed in, and its word on approving from this sign-in. */
export function connectCms(options: ConnectCmsOptions = {}): ConnectCms {
  const approvals: ApprovalCall[] = []
  const askedClients: (string | null)[] = []
  const approve = options.approve ?? approving
  return {
    approvals,
    askedClients,
    fetch(url, init) {
      const { pathname: path, searchParams } = new URL(url)
      if (path === '/api/api-keys/approval' && init?.method === 'POST') {
        const call = JSON.parse(String(init.body)) as ApprovalCall
        approvals.push(call)
        return Promise.resolve(approve(call))
      }
      if (path === '/api/api-keys/approval') {
        const client = searchParams.get('client')
        askedClients.push(client)
        return Promise.resolve(
          Response.json({
            passwordRequired: options.passwordRequired ?? false,
            replacesConnection: client !== null && client === options.heldClient,
          }),
        )
      }
      return Promise.resolve(
        Response.json({ user: { id: USER_ID, email: EMAIL, role: 'member', status: 'active' } }),
      )
    },
  }
}
