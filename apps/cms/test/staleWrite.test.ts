import { CURRENT_UPDATED_AT, EXPECTED_UPDATED_AT_HEADER } from '@portfolio/shared'
import { APIError, type PayloadRequest } from 'payload'
import { describe, expect, it } from 'vitest'
import { Accounts } from '../src/collections/Accounts'
import { ChecklistTemplates } from '../src/collections/ChecklistTemplates'
import { Events } from '../src/collections/Events'
import { Holdings } from '../src/collections/Holdings'
import { Policies } from '../src/collections/Policies'
import { Research } from '../src/collections/Research'
import { refuseStaleWrite, STALE_WRITE } from '../src/hooks/staleWrite'

const OPENED = '2026-12-17T09:00:00.000Z'

const SAVED_SINCE = '2026-12-17T09:05:00.000Z'

type HookArgs = Parameters<typeof refuseStaleWrite>[0]

const run = (
  operation: 'create' | 'update',
  expected: string | null,
  stored: string | undefined,
  route: Record<string, unknown> = { collection: 'holdings', id: '1' },
): unknown => {
  const headers = new Headers()
  if (expected !== null) {
    headers.set(EXPECTED_UPDATED_AT_HEADER, expected)
  }
  return refuseStaleWrite({
    collection: { slug: 'holdings' },
    data: { name: 'draft' },
    operation,
    originalDoc: stored === undefined ? undefined : { id: 1, updatedAt: stored },
    req: { context: {}, headers, routeParams: route } as unknown as PayloadRequest,
  } as unknown as HookArgs)
}

describe('refuseStaleWrite', () => {
  it('lets an update through when the row is still the version the form opened', () => {
    expect(run('update', OPENED, OPENED)).toEqual({ name: 'draft' })
  })

  it('refuses with 409 and the current stamp when the row was saved since', () => {
    let caught: unknown
    try {
      run('update', OPENED, SAVED_SINCE)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(APIError)
    const refusal = caught as APIError
    expect(refusal.status).toBe(409)
    expect(refusal.message).toBe(STALE_WRITE)
    expect(refusal.data).toEqual({ [CURRENT_UPDATED_AT]: SAVED_SINCE })
  })

  it('does not check a write that names no version: the price run, MCP and the admin', () => {
    expect(run('update', null, SAVED_SINCE)).toEqual({ name: 'draft' })
  })

  it('checks only the row the request names, not rows its hooks write along the way', () => {
    expect(run('update', OPENED, SAVED_SINCE, { collection: 'accounts', id: '1' })).toEqual({
      name: 'draft',
    })
    expect(run('update', OPENED, SAVED_SINCE, { collection: 'holdings', id: '2' })).toEqual({
      name: 'draft',
    })
    expect(run('update', OPENED, SAVED_SINCE, {})).toEqual({ name: 'draft' })
  })

  it('does not check a create', () => {
    expect(run('create', OPENED, undefined)).toEqual({ name: 'draft' })
  })
})

describe('every collection an editor saves', () => {
  it.each([Accounts, ChecklistTemplates, Events, Holdings, Policies, Research])(
    '$slug runs the check right after the owner is settled',
    (collection) => {
      const hooks = collection.hooks?.beforeValidate ?? []
      expect(hooks.indexOf(refuseStaleWrite)).toBe(1)
    },
  )
})
