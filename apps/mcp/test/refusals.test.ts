import { describe, expect, it } from 'vitest'
import { type Answer, page, type Reply } from './fakes/cms'
import { called, textOf, toolsAnswering } from './fakes/server'

const BAD_REQUEST = 400

const validationError = (
  message: string,
  errors: readonly { message: string; path: string; label?: string }[],
): Reply => ({
  status: BAD_REQUEST,
  body: {
    errors: [{ name: 'ValidationError', message, data: { collection: 'holdings', errors } }],
  },
})

const refusing =
  (reply: Reply): Answer =>
  (call) =>
    call.method === 'GET' ? page([]) : reply

const refusalFor = async (
  reply: Reply,
  tool: string,
  args: Record<string, unknown>,
): Promise<string> => {
  const { tools } = toolsAnswering(refusing(reply))

  return textOf(await called(tools, tool, args))
}

describe('a cross-field rule is restated, not named as a field', () => {
  it('says a price-feed holding carries no manualValue, and that the amount is not the fix', async () => {
    const said = await refusalFor(
      validationError('The following field is invalid: manualValue.amount', [
        {
          message:
            'A price-feed holding must not carry a manual value. Set valuation to manual to ' +
            'value this holding by hand — switching to price-feed clears the manual value by ' +
            'itself.',
          path: 'manualValue.amount',
        },
      ]),
      'upsert_holding',
      {
        name: 'ASML',
        valuation: 'price-feed',
        symbol: 'ASML.AS',
        manualValue: { amount: 1, currency: 'EUR' },
      },
    )

    expect(said).toContain('A price-feed holding must not carry a manualValue')
    expect(said).toContain('set valuation to manual')
    expect(said).toContain('changing the amount will fail the same way')
    expect(said).not.toContain('The following field is invalid')
    expect(said).not.toContain('manualValue.amount')
  })

  it('mirrors the rule for a manual holding carrying a symbol', async () => {
    const said = await refusalFor(
      validationError('The following field is invalid: Symbol', [
        {
          message:
            'A manually valued holding must not carry a symbol. Set valuation to price-feed ' +
            'to price this holding from a feed — switching to manual clears the symbol by ' +
            'itself.',
          path: 'symbol',
          label: 'Symbol',
        },
      ]),
      'upsert_holding',
      { name: 'Flat', valuation: 'manual', symbol: 'AAPL' },
    )

    expect(said).toContain('A manually valued holding must not carry a symbol')
    expect(said).toContain('set valuation to price-feed')
    expect(said).not.toContain('The following field is invalid')
  })

  it('names both alert subjects when neither was passed', async () => {
    const said = await refusalFor(
      validationError('The following field is invalid: research', [
        {
          message: 'An alert watches something — pick a research note or a holding.',
          path: 'research',
        },
      ]),
      'manage_alert',
      { rule: 'crosses-above', threshold: 10, currency: 'EUR' },
    )

    expect(said).toContain('pass researchId or holdingId')
    expect(said).not.toContain(': research')
  })

  it('names both alert subjects when both were passed', async () => {
    const said = await refusalFor(
      validationError('The following field is invalid: holding', [
        {
          message: 'An alert watches one thing. Clear either the research note or the holding.',
          path: 'holding',
        },
      ]),
      'manage_alert',
      { researchId: 1, holdingId: 2, rule: 'enters-buy-zone' },
    )

    expect(said).toContain('never both')
    expect(said).toContain('researchId or holdingId')
  })
})

describe('a field refusal names the parameter the caller passed', () => {
  it('calls a bad account reference accountId, not Account', async () => {
    const said = await refusalFor(
      validationError('The following field is invalid: Account', [
        {
          message: 'This relationship field has an invalid relationship.',
          path: 'account',
          label: 'Account',
        },
      ]),
      'upsert_holding',
      { name: 'Gold', accountId: 99_999 },
    )

    expect(said).toContain('accountId: no record with that id exists in this ledger.')
    expect(said).not.toContain('Account:')
    expect(said).not.toContain('invalid relationship')
  })

  it('calls a bad buy zone buyZone, and keeps the rule the CMS stated', async () => {
    const said = await refusalFor(
      validationError('The following field is invalid: Buy Zone', [
        {
          message: 'The low edge of the buy zone must not sit above the high edge.',
          path: 'buyZone',
          label: 'Buy Zone',
        },
      ]),
      'record_research_note',
      { company: 'Sanofi', buyZone: { low: 90, high: 30, currency: 'EUR' } },
    )

    expect(said).toContain(
      'buyZone: The low edge of the buy zone must not sit above the high edge.',
    )
    expect(said).not.toContain('Buy Zone')
  })
})

describe('an unmapped refusal passes through verbatim', () => {
  it('surfaces a field error that names no path, rather than dropping the sentence', async () => {
    const said = await refusalFor(
      validationError('The following field is invalid: ', [
        { message: 'Something the CMS refused without naming a field.', path: '' },
      ]),
      'upsert_holding',
      { name: 'Gold' },
    )

    expect(said).toContain('Portofoliu refused this call: Something the CMS refused')
    expect(said).not.toContain('The following field is invalid')
  })

  it('keeps a quota refusal in the CMS own words, because no field is at fault', async () => {
    const quota =
      'You have reached the limit of 300 holdings on this account. Delete something you no ' +
      'longer need, or ask the owner to raise the limit.'
    const said = await refusalFor(
      { status: BAD_REQUEST, body: { errors: [{ message: quota }] } },
      'upsert_holding',
      { name: 'One more' },
    )

    expect(said).toContain(quota)
  })
})
