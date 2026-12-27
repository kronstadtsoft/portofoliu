import { type ApiKeyScope, CONSENT_REQUEST_TTL_SECONDS } from '@portfolio/shared'

const SECONDS_PER_MINUTE = 60

const ASK_MINUTES = CONSENT_REQUEST_TTL_SECONDS / SECONDS_PER_MINUTE

export interface GrantLine {
  readonly headline: string
  readonly detail?: string
}

export const CONNECT_TITLE = 'Approve this connection?'

export const CONNECT_KICKER = 'Connection request'

export const CONNECT_LEDE =
  'An application asks to connect to your ledger. Check the two facts below before you approve.'

export const CLIENT_LABEL = 'Name it gave'

export const CLIENT_NAME_NOTE =
  'Any application can give any name, including one you trust. Portofoliu checked the address ' +
  'below, not the name.'

export const DESTINATION_LABEL = 'Checked address'

export const DESTINATION_NOTE =
  'Approving sends the key to this address and to no other. Decline if you do not know this ' +
  'address, or if it is not where you started.'

export const GRANT_LABEL = 'What you grant'

export const GRANT_ALLOWED_LABEL = 'It can'

export const GRANT_REFUSED_LABEL = 'It cannot'

const READS: GrantLine = {
  headline: 'Read your ledger',
  detail:
    'Net worth and daily history, accounts, holdings and debts, transactions, exchange rates, research notes, ' +
    'your current methodology, calendar, price alerts and the price fetch log. (The underlying API key belongs strictly to ' +
    'your own membership.)',
}

const WRITES: GrantLine = {
  headline:
    'Create and update holdings, transactions, accounts, research notes, calendar events, price alerts and allocation targets',
  detail:
    'Price alerts can be deleted, with explicit confirmation, and allocation targets can be ' +
    'removed. Nothing else is ever deleted this way.',
}

const NO_WRITES: GrantLine = { headline: 'Change or delete anything' }

const NO_REACH: GrantLine = { headline: 'Reach any other member’s ledger' }

const NO_MONEY: GrantLine = { headline: 'Move money. Nothing in Portofoliu can.' }

export const GRANT_ALLOWED: Record<ApiKeyScope, readonly GrantLine[]> = {
  read: [READS],
  'read-write': [READS, WRITES],
}

export const GRANT_REFUSED: Record<ApiKeyScope, readonly GrantLine[]> = {
  read: [NO_WRITES, NO_REACH, NO_MONEY],
  'read-write': [NO_REACH, NO_MONEY],
}

export const ACCOUNT_LABEL = 'Signed in as'

export const APPROVE_LABEL = 'Approve the connection'

export const ALLOW_READ_WRITE_LABEL = 'Allow read and write'

export const ALLOW_READ_ONLY_LABEL = 'Allow read only'

export const APPROVING_LABEL = 'Approving…'

export const DECLINE_LABEL = 'Decline'

export const DECLINING_LABEL = 'Declining…'

export const SCOPE_CHOICE_NOTE =
  'It asked to read and write. Allow read only and it can read your ledger but change nothing.'

export const PASSWORD_LABEL = 'Current password'

export const PASSWORD_NOTE =
  'You signed in more than an hour ago, so approving asks for your password.'

export const SIGN_IN_AGAIN_NOTE =
  'You signed in more than an hour ago, so approving asks you to sign in again. You come back ' +
  'to this request afterwards.'

export const PASSWORD_NEEDED = 'Type the password you use now.'

export const WRONG_PASSWORD = 'That is not the password you have now.'

export const CONNECT_UNAVAILABLE =
  'Portofoliu could not approve this connection just now. Nothing was connected. Try again in ' +
  'a moment.'

export const CONNECT_APPROVED_TITLE = 'Connection approved'

export const connectApproved = (host: string, scope: ApiKeyScope): string =>
  `Portofoliu is sending ${scope === 'read' ? 'read-only' : 'read and write'} access to ${host}. ` +
  'You can close this tab and go back to the application. Settings lists the connection under ' +
  'API keys.'

export const CONNECT_DECLINED_TITLE = 'Connection declined'

export const CONNECT_DECLINED =
  'Nothing was connected and no key was created. The application has been told. You can close ' +
  'this tab.'

export const CONNECT_REPLACES =
  'Connecting again replaces this assistant’s earlier connection. If it is still in use ' +
  'somewhere else, such as another device, that one stops working.'

export const REVOCATION_NOTE =
  'Approving creates a key on your membership. Settings lists it under API keys as a connected ' +
  'application. Remove that key and the connection ends at once.'

export const CONNECT_REFUSED_TITLE = 'This request cannot be read'

export const CONNECT_REFUSED =
  'Portofoliu did not sign this request, or the request is more than ' +
  `${ASK_MINUTES} minutes old. Nothing was connected and no key was created. ` +
  'Start again from the application that sent you here.'

export const CONNECT_BACK = 'Open Settings'
