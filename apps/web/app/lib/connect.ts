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
  headline: 'Read your ledger through MCP',
  detail:
    'Net worth and daily history, accounts, holdings and debts, exchange rates, research note ' +
    'summaries, price alerts and the price fetch log. (The underlying API key belongs strictly to ' +
    'your own membership.)',
}

const WRITES: GrantLine = {
  headline: 'Create and update holdings, accounts, research notes and price alerts',
  detail:
    'Only price alerts can be deleted through MCP, and only with explicit confirmation. ' +
    'Full thesis text stays in the web app.',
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

export const APPROVING_LABEL = 'Approving…'

export const DECLINE_LABEL = 'Decline'

export const REVOCATION_NOTE =
  'Approving creates a key on your membership. Settings lists it under API keys as a connected ' +
  'application. Remove that key and the connection ends at once.'

export const CONNECT_REFUSED_TITLE = 'This request cannot be read'

export const CONNECT_REFUSED =
  'Portofoliu did not sign this request, or the request is more than ' +
  `${ASK_MINUTES} minutes old. Nothing was connected and no key was created. ` +
  'Start again from the application that sent you here.'

export const CONNECT_BACK = 'Go to settings'
