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
}

export interface ConnectCmsOptions {
  readonly passwordRequired?: boolean
  readonly approve?: (call: ApprovalCall) => Response
}

const approving = (): Response => Response.json({ approval: APPROVAL })

/** The CMS as /connect meets it: who is signed in, and its word on approving from this sign-in. */
export function connectCms(options: ConnectCmsOptions = {}): ConnectCms {
  const approvals: ApprovalCall[] = []
  const approve = options.approve ?? approving
  return {
    approvals,
    fetch(url, init) {
      const path = new URL(url).pathname
      if (path === '/api/api-keys/approval' && init?.method === 'POST') {
        const call = JSON.parse(String(init.body)) as ApprovalCall
        approvals.push(call)
        return Promise.resolve(approve(call))
      }
      if (path === '/api/api-keys/approval') {
        return Promise.resolve(
          Response.json({ passwordRequired: options.passwordRequired ?? false }),
        )
      }
      return Promise.resolve(
        Response.json({ user: { id: USER_ID, email: EMAIL, role: 'member', status: 'active' } }),
      )
    },
  }
}
