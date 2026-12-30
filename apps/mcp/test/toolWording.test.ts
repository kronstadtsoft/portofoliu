import { MEMBER_ALERT_QUOTA } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { fakeCms, page } from './fakes/cms'
import { grantedServer, KEY, recordingTools } from './fakes/server'

// What an assistant reads before it writes to a ledger or reports a figure from one. Each phrase
// steers a write or the reading of an amount; the rest of the wording is free to change.
const TOOL_PHRASES: Readonly<Record<string, readonly string[]>> = {
  upsert_account: [
    'closes every open holding',
    'removes both assets and debts from current totals',
    'closedHoldings',
    'Unarchiving does not reopen anything',
    'no holding may be attached to it',
  ],
  upsert_holding: [
    'No amount on a holding may be negative',
    'Switching `valuation` clears the unused field',
    'history survive the switch',
    'An archived account holds no open positions',
    '`closedAt` may not be cleared',
    'delisted-unvalued',
    '"lifecycle": "delisted"',
    '"amount": 0',
  ],
  import_holdings: [
    'Call it first without `planKey`',
    'nothing is saved',
    'only once they agree',
    'Quantities are totals, never changes',
    'left as they are',
  ],
  import_transactions: [
    'Call it first without `planKey`',
    'nothing is saved',
    'only once they agree',
    'quantities and costs do not change',
    'never split one day',
    'order of the statement',
    'use record_transaction',
  ],
  set_allocation_targets: [
    'must come from the member',
    'replaces the whole earlier set',
    '`targets: null` to remove',
    'buys and sells nothing',
  ],
  manage_alert: ['Omit `id` to create', 'pass it to update'],
  delete_alert: [
    'Deletion cannot be undone',
    'manage_alert',
    'active',
    'Past events remain',
    'alertId null',
    '`confirm` must be true',
    `${MEMBER_ALERT_QUOTA}-alert member quota`,
  ],
  portfolio_summary: [
    '`grossAssets` is everything owned',
    '`totalLiabilities` is everything owed as a positive number',
    '`netWorth` is the first minus the second',
    'share of ',
    'gross assets',
    '`sharePct` null',
    'delisted-unvalued',
    'never as stale',
  ],
  list_holdings: [
    'A liability is a debt',
    'native value is 60000 EUR',
    'recorded as a positive balance',
    '`lifecycle`',
    'delisted-unvalued',
    '`suspended`',
  ],
  net_worth_history: ['gross assets less liabilities'],
  list_alerts: ['deactivated'],
  list_research: ['get_research_note'],
  list_price_log: [
    'log of price refresh attempts',
    'Unchanged quotes may leave no entry',
    'holdings and research notes',
    'delisted',
    'may stop receiving updates',
  ],
}

const ARGUMENT_PHRASES: Readonly<Record<string, readonly string[]>> = {
  'upsert_holding.kind': [
    'money owed',
    'positive',
    'subtracted from net worth',
    '"kind": "liability"',
    '"amount": 60000',
    '`valuation: price-feed` on kind liability is refused',
  ],
  'upsert_holding.lifecycle': [
    'never from how a fetch behaved',
    'A source being down is not a delisting',
    'Delisted stops the stored quote counting toward net worth',
  ],
  'upsert_holding.valuation': [
    'mode switch',
    '{"id": 12, "valuation": "price-feed", "symbol": "VOD.L"}',
    '{"id": 12, "valuation": "manual", "manualValue": {"amount": 140000, "currency": "EUR"}}',
  ],
  'upsert_holding.symbol': ['null clears it', 'it is left'],
  'upsert_holding.manualValue': ['null clears it', 'it is left'],
  'manage_alert.active': ['Defaults to true'],
  'manage_alert.cooldownHours': ['168', 'one week'],
}

describe('what the tools tell an assistant', () => {
  const tools = recordingTools('read-write')
  const server = grantedServer(fakeCms(() => page([])).fetcher, {
    key: KEY,
    keyId: 1,
    scope: 'read-write',
  })

  it.each(Object.entries(TOOL_PHRASES))('%s says what its call does', (name, phrases) => {
    const said = tools.get(name)?.description ?? ''

    expect(phrases.filter((phrase) => !said.includes(phrase))).toEqual([])
  })

  it.each(Object.entries(ARGUMENT_PHRASES))('%s says how to fill it in', (path, phrases) => {
    const [tool = '', argument = ''] = path.split('.')
    const { properties } = server.toolInputSchemaJson(tool) as {
      properties: Record<string, { description?: string }>
    }
    const said = properties[argument]?.description ?? ''

    expect(phrases.filter((phrase) => !said.includes(phrase))).toEqual([])
  })

  it('never calls a paused alert deleted', () => {
    expect(tools.get('manage_alert')?.description).not.toContain('deleted')
    expect(tools.get('list_alerts')?.description).not.toContain('deleted')
  })
})
