import { RouterContextProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { sessionState } from '../app/lib/cms.server'
import { CMS_UNAVAILABLE } from '../app/lib/cms-read'
import { cmsReader, NO_ANSWER, SIGNED_OUT } from '../app/lib/cms-read.server'
import { cloudflareContext } from '../app/lib/context'
import { writeDoc } from '../app/lib/ledger-write.server'
import { requireActiveUser } from '../app/lib/session.server'
import { action as editAccount } from '../app/routes/accounts.$id.edit'
import { action as newAccount } from '../app/routes/accounts.new'
import { action as editEvent } from '../app/routes/calendar.$id.edit'
import { action as newEvent } from '../app/routes/calendar.new'
import { action as editHolding } from '../app/routes/holdings.$id.edit'
import { action as newHolding } from '../app/routes/holdings.new'
import { action as editPolicy } from '../app/routes/policy.$id.edit'
import { action as research } from '../app/routes/research.$id'
import { action as editResearch } from '../app/routes/research.$id.edit'
import { action as newResearch } from '../app/routes/research.new'
import { action as settings } from '../app/routes/settings'
import { action as editTemplate } from '../app/routes/templates.$id.edit'
import { action as newTemplate } from '../app/routes/templates.new'

const USER = { id: 7, email: 'member@app.invalid', role: 'member', status: 'active' }

type Answer = Response | Error

function envAnswering(answer: (path: string) => Answer, calls: string[] = []): Env {
  return {
    SIGNUP_SECRET: 'front-door-secret',
    CMS: {
      fetch: (url: string) => {
        const path = new URL(url).pathname
        calls.push(path)
        const result = answer(path)
        return result instanceof Error ? Promise.reject(result) : Promise.resolve(result)
      },
    },
  } as unknown as Env
}

const HOLDING = {
  name: 'Gold',
  kind: 'commodity',
  valuation: 'manual',
  'manualValue.amount': '10',
  'manualValue.currency': 'EUR',
}

const SETTINGS = {
  intent: 'ledger',
  baseCurrency: 'EUR',
  priceStaleAfterMinutes: '60',
  fxStaleAfterHours: '24',
  manualValueStaleAfterDays: '30',
  anchoringStreakThreshold: '3',
  timeZone: 'Europe/Bucharest',
}

const RULE = { rule: 'crosses-below', threshold: '10', currency: 'EUR' }

function withSession(path = '/holdings', init: RequestInit = {}): Request {
  return new Request(`https://app.invalid${path}`, {
    ...init,
    headers: { Cookie: '__Host-payload-token=session-token', ...init.headers },
  })
}

function thrownBy(run: () => Promise<unknown>): Promise<Response | null> {
  return run().then(
    () => null,
    (error: unknown) => (error instanceof Response ? error : null),
  )
}

describe('the session state', () => {
  it.each([
    ['a user', () => Response.json({ user: USER }), 'user'],
    ['no user', () => Response.json({ user: null }), 'anonymous'],
    ['a 401', () => new Response('', { status: 401 }), 'anonymous'],
    ['a 503', () => new Response('', { status: 503 }), 'unavailable'],
    ['a 500', () => new Response('', { status: 500 }), 'unavailable'],
    ['a failed fetch', () => new TypeError('network'), 'unavailable'],
    ['a timeout', () => new DOMException('timed out', 'TimeoutError'), 'unavailable'],
  ])('is read from %s', async (_name, answer, kind) => {
    const state = await sessionState(envAnswering(answer), withSession())
    expect(state.kind).toBe(kind)
  })
})

describe('a page whose cms is unavailable', () => {
  it('shows the outage and keeps the session cookie', async () => {
    const env = envAnswering(() => new Response('', { status: 503 }))

    const thrown = await thrownBy(() => requireActiveUser(env, withSession()))

    expect(thrown?.status).toBe(503)
    expect(await thrown?.text()).toBe(CMS_UNAVAILABLE)
    expect(thrown?.headers.get('Set-Cookie')).toBeNull()
    expect(thrown?.headers.get('Location')).toBeNull()
  })
})

describe('a page whose session has ended', () => {
  it('goes to the sign-in form with the note, and clears the cookie', async () => {
    const env = envAnswering(() => Response.json({ user: null }))

    const thrown = await thrownBy(() => requireActiveUser(env, withSession()))

    expect(thrown?.headers.get('Location')).toBe('/login?ended=expired&next=%2Fholdings')
    expect(thrown?.headers.get('Set-Cookie')).toContain('Max-Age=0')
  })

  it('sends a visitor with no cookie to the form without the note', async () => {
    const env = envAnswering(() => Response.json({ user: null }))

    const thrown = await thrownBy(() =>
      requireActiveUser(env, new Request('https://app.invalid/holdings')),
    )

    expect(thrown?.headers.get('Location')).toBe('/login?next=%2Fholdings')
  })
})

// Each form a member can type into, and what its answer must hand back. The forms that stay on
// the page as they are (a logged update, an alert rule, the settings) return the message only.
// Last comes what the form says when the CMS cannot read the session: its own refusal, or that it
// did not answer, for a form that reads a row before it writes.
const FORMS: readonly (readonly [
  path: string,
  action: unknown,
  fields: Record<string, string>,
  kept: readonly string[],
  unreadable: string,
])[] = [
  [
    '/accounts/new',
    newAccount,
    { name: 'Broker', notes: 'With care' },
    ['With care'],
    'Unavailable.',
  ],
  [
    '/accounts/7/edit',
    editAccount,
    { name: 'Broker', notes: 'With care' },
    ['With care'],
    'Unavailable.',
  ],
  [
    '/calendar/new',
    newEvent,
    { title: 'AGM', date: '2026-12-01', kind: 'other' },
    ['AGM'],
    'Unavailable.',
  ],
  [
    '/calendar/7/edit',
    editEvent,
    { title: 'AGM', date: '2026-12-01', kind: 'other' },
    ['AGM'],
    'Unavailable.',
  ],
  ['/holdings/new', newHolding, HOLDING, ['Gold'], 'Unavailable.'],
  ['/holdings/7/edit', editHolding, HOLDING, ['Gold'], NO_ANSWER],
  ['/holdings/7/edit', editHolding, { intent: 'alert-threshold', ...RULE }, [], NO_ANSWER],
  ['/policy/7/edit', editPolicy, { title: 'Rules', body: 'Never sell' }, ['Never sell'], NO_ANSWER],
  [
    '/research/new',
    newResearch,
    { company: 'ASML', tags: '3' },
    ['ASML', '"tagIds":[3]'],
    NO_ANSWER,
  ],
  [
    '/research/7/edit',
    editResearch,
    { company: 'ASML', tags: '3' },
    ['ASML', '"tagIds":[3]'],
    NO_ANSWER,
  ],
  ['/research/7', research, { intent: 'update', date: '2026-12-01', note: 'Up' }, [], NO_ANSWER],
  ['/research/7', research, { intent: 'alert-threshold', ...RULE }, [], NO_ANSWER],
  ['/settings', settings, SETTINGS, [], NO_ANSWER],
  ['/templates/new', newTemplate, { name: 'Moat' }, ['Moat'], 'Unavailable.'],
  ['/templates/7/edit', editTemplate, { name: 'Moat' }, ['Moat'], 'Unavailable.'],
]

describe('a form submitted after the session ended', () => {
  it('fails the write with the signed-out note instead of redirecting', async () => {
    const env = envAnswering(() => new Response('{}', { status: 401 }))
    const cms = cmsReader(env, withSession('/accounts/new', { method: 'POST' }))

    const result = await writeDoc(cms, '/api/accounts', 'POST', {})

    expect(result.ok).toBe(false)
    expect(result.failure.message).toBe(SIGNED_OUT)
  })

  const withoutCookie = (path: string, init: RequestInit) =>
    new Request(`https://app.invalid${path}`, init)

  const submit = async (
    [path, action, fields]: (typeof FORMS)[number],
    build: (path: string, init: RequestInit) => Request,
    answer: () => Answer,
  ): Promise<{ status: number | undefined; shown: string }> => {
    const context = new RouterContextProvider()
    context.set(cloudflareContext, { env: envAnswering(answer), ctx: {} as ExecutionContext })
    const request = build(path, { method: 'POST', body: new URLSearchParams(fields) })
    const result = await (action as (args: unknown) => Promise<unknown>)({
      request,
      params: { id: '7' },
      context,
      url: new URL(request.url),
      pattern: path,
    })
    const { data, init } = result as { data: unknown; init: ResponseInit }
    return { shown: JSON.stringify(data), status: init.status }
  }

  describe.each(FORMS)('at %s', (...typed) => {
    const [, , , kept, unreadable] = typed
    const lost = () => new Response('{}', { status: 401 })

    it.each([
      ['the cms no longer knows the session', withSession, lost, SIGNED_OUT],
      ['the cookie is gone', withoutCookie, lost, SIGNED_OUT],
      ['the cms does not answer', withSession, () => new TypeError('network'), NO_ANSWER],
      [
        'the cms cannot read the session',
        withSession,
        () => Response.json({ errors: [{ message: 'Unavailable.' }] }, { status: 503 }),
        unreadable,
      ],
    ])('keeps what was typed when %s', async (_name, build, answer, message) => {
      const { shown, status } = await submit(typed, build, answer)
      expect(status).toBe(400)
      expect(shown).toContain(message)
      for (const text of kept) {
        expect(shown).toContain(text)
      }
    })
  })
})
