import { MEMBER_ALERT_QUOTA } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { serverWithGrant } from '../src/server'
import { type Answer, type Call, fakeCms, page, type Reply } from './fakes/cms'
import { called, jsonOf, KEY, textOf, toolsAnswering } from './fakes/server'

const rule = {
  id: 1,
  research: 2,
  rule: 'crosses-below',
  threshold: 30,
  currency: 'RON',
  active: true,
}

const event = {
  id: 4,
  alert: 1 as number | null,
  firedAt: '2026-08-07T09:00:00.000Z',
  message: 'SNN.RO crossed below RON 30.',
  price: 29.5,
  currency: 'RON',
}

const deleted = (doc: unknown): Reply => ({ body: { message: 'Deleted successfully.', doc } })

const ledgerWithOneAlert = (): Answer => {
  let alerts: readonly unknown[] = [rule]
  let events: readonly (typeof event)[] = [event]

  return (call: Call): Reply => {
    if (call.method === 'DELETE' && call.path === '/api/alerts/1') {
      alerts = []
      events = events.map((row) => ({ ...row, alert: null }))

      return deleted(rule)
    }

    return call.path === '/api/alert-events' ? page(events) : page(alerts)
  }
}

const description = () =>
  toolsAnswering(() => page([])).tools.get('delete_alert')?.description ?? ''

describe('delete_alert', () => {
  it('spends one DELETE on the alert it was given, and says the events were kept', async () => {
    const { cms, tools } = toolsAnswering(() => deleted(rule))
    const answer = jsonOf(await called(tools, 'delete_alert', { id: 1, confirm: true })) as Record<
      string,
      unknown
    >

    expect(cms.calls).toHaveLength(1)
    expect(cms.calls[0]?.method).toBe('DELETE')
    expect(cms.calls[0]?.path).toBe('/api/alerts/1')
    expect(cms.calls[0]?.body).toBeUndefined()
    expect(answer).toMatchObject({
      deleted: true,
      collection: 'alerts',
      id: 1,
      doc: { id: 1, researchId: 2, rule: 'crosses-below' },
    })
    expect(answer['note']).toContain('kept')
    expect(answer['note']).toContain('alertId null')
  })

  it('refuses without confirm, and touches nothing while refusing', async () => {
    const { cms, tools } = toolsAnswering(() => deleted(rule))
    const answer = await called(tools, 'delete_alert', { id: 1 })

    expect(answer.isError).toBe(true)
    expect(textOf(answer)).toContain('Nothing was deleted')
    expect(textOf(answer)).toContain('confirm')
    expect(textOf(answer)).toContain('manage_alert')
    expect(cms.calls).toHaveLength(0)
  })

  it('refuses an explicit confirm false the same way', async () => {
    const { cms, tools } = toolsAnswering(() => deleted(rule))
    const answer = await called(tools, 'delete_alert', { id: 1, confirm: false })

    expect(answer.isError).toBe(true)
    expect(cms.calls).toHaveLength(0)
  })

  it('is never offered to a connection approved for reading only', () => {
    const cms = fakeCms(() => page([])).fetcher
    const readOnly = serverWithGrant(cms, { key: KEY, keyId: 1, scope: 'read' })
    const readWrite = serverWithGrant(cms, { key: KEY, keyId: 1, scope: 'read-write' })

    expect(readOnly.toolInputSchemaJson('delete_alert')).toBeUndefined()
    expect(readWrite.toolInputSchemaJson('delete_alert')).not.toBeUndefined()
  })

  it('answers a foreign, unknown or already-deleted id with the 403 the CMS really sends, naming all of those causes', async () => {
    const { tools } = toolsAnswering(() => ({
      status: 403,
      body: { errors: [{ message: 'You are not allowed to perform this action.' }] },
    }))
    const answer = await called(tools, 'delete_alert', { id: 999, confirm: true })
    const text = textOf(answer)

    expect(answer.isError).toBe(true)
    expect(text).not.toContain('reading only')
    expect(text).toContain('may belong to another ledger')
    expect(text).toContain('may never have existed')
    expect(text).toContain('may already be gone')
    expect(text).toContain('read list_alerts')
    expect(text).not.toContain('no such row on this account')
  })

  it('leaves the alert deletion alone in the other tools, whose 403 is the write refusal', async () => {
    const { tools } = toolsAnswering(() => ({
      status: 403,
      body: { errors: [{ message: 'You are not allowed to perform this action.' }] },
    }))
    const text = textOf(await called(tools, 'manage_alert', { id: 1, active: false }))

    expect(text).toContain('refused this write')
    expect(text).toContain('Read the record again')
    expect(text).not.toContain('reading only')
    expect(text).not.toContain('may already be gone')
  })

  it('leaves the events standing when the rule goes — the fake stands in for the FK (alert_events.alert_id is ON DELETE SET NULL, migration 20260805_120000_alerts_buy_zones), which this test reads rather than proves', async () => {
    const { tools } = toolsAnswering(ledgerWithOneAlert())

    await called(tools, 'delete_alert', { id: 1, confirm: true })

    const listed = jsonOf(await called(tools, 'list_alerts')) as {
      alerts: { rows: readonly Record<string, unknown>[]; total: number }
      recentEvents: { rows: readonly Record<string, unknown>[] }
    }

    expect(listed.alerts.rows).toEqual([])
    expect(listed.alerts.total).toBe(0)
    expect(listed.recentEvents.rows[0]).toMatchObject({
      id: 4,
      alertId: null,
      message: 'SNN.RO crossed below RON 30.',
    })
  })
})

describe('delete_alert documentation', () => {
  it('says the row is gone rather than hidden, and names the reversible exit', () => {
    expect(description()).toContain('Deletion cannot be undone')
    expect(description()).toContain('manage_alert')
    expect(description()).toContain('active')
  })

  it('says the events outlive the rule', () => {
    expect(description()).toContain('Past events remain')
    expect(description()).toContain('alertId null')
  })

  it('says confirm is required', () => {
    expect(description()).toContain('`confirm` must be true')
  })

  it('quotes the member alert quota from the shared constant the CMS enforces', () => {
    expect(description()).toContain(`${MEMBER_ALERT_QUOTA}-alert member quota`)
  })
})
