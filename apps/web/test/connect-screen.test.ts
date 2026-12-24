import { API_KEY_SCOPE_LABELS, type ApiKeyScope, type SocialProvider } from '@portfolio/shared'
import { type ComponentType, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createRoutesStub } from 'react-router'
import { describe, expect, it } from 'vitest'
import {
  ALLOW_READ_ONLY_LABEL,
  ALLOW_READ_WRITE_LABEL,
  APPROVE_LABEL,
  CLIENT_NAME_NOTE,
  CONNECT_APPROVED_TITLE,
  CONNECT_DECLINED,
  CONNECT_DECLINED_TITLE,
  CONNECT_REPLACES,
  connectApproved,
  DECLINE_LABEL,
  DESTINATION_LABEL,
  DESTINATION_NOTE,
  GRANT_ALLOWED,
  GRANT_REFUSED,
  PASSWORD_LABEL,
  SIGN_IN_AGAIN_NOTE,
  WRONG_PASSWORD,
} from '../app/lib/connect'
import Connect from '../app/routes/connect'

const EMAIL = 'bob@example.invalid'

const HOSTILE_HOST = 'https://attacker.example'

const BORROWED_NAME = 'Portofoliu Sync'

interface Asking {
  readonly clientName: string
  readonly redirectHost: string
  readonly scope: ApiKeyScope
  readonly passwordRequired: boolean
  readonly replacesConnection: boolean
}

interface LoaderData {
  readonly asking: Asking | null
  readonly email: string
  readonly hasPassword: boolean
  readonly providers: readonly SocialProvider[]
  readonly socialNote: string | null
}

const ASKING: Asking = {
  clientName: BORROWED_NAME,
  redirectHost: HOSTILE_HOST,
  scope: 'read-write',
  passwordRequired: false,
  replacesConnection: false,
}

interface Approver {
  readonly hasPassword: boolean
  readonly providers: readonly SocialProvider[]
  readonly socialNote: string | null
}

const WITH_PASSWORD: Approver = { hasPassword: true, providers: [], socialNote: null }

const screenFor = (
  asking: Asking | null,
  actionData?: unknown,
  approver: Approver = WITH_PASSWORD,
): string => {
  const Stub = createRoutesStub([
    {
      path: '/connect',
      Component: () =>
        createElement(
          Connect as unknown as ComponentType<{ loaderData: LoaderData; actionData?: unknown }>,
          { loaderData: { asking, email: EMAIL, ...approver }, actionData },
        ),
    },
  ])

  return renderToStaticMarkup(
    createElement(Stub, { initialEntries: ['/connect?ask=signed-request'] }),
  )
}

const CLASS_ATTRIBUTE = 'class="'

const classesOn = (html: string, value: string): string => {
  const opened = html.lastIndexOf(CLASS_ATTRIBUTE, html.indexOf(`>${value}`))
  if (opened === -1) {
    return ''
  }
  const from = opened + CLASS_ATTRIBUTE.length
  return html.slice(from, html.indexOf('"', from))
}

describe('what the consent screen puts in front of the member', () => {
  it('names the destination the OAuth provider verified, not only the chosen name', () => {
    const html = screenFor(ASKING)

    expect(html).toContain(DESTINATION_LABEL)
    expect(html).toContain(HOSTILE_HOST)
    expect(html).toContain(DESTINATION_NOTE)
  })

  it.each(['https://claude.ai', 'http://127.0.0.1:8787'])('prints the full origin %s', (origin) => {
    expect(screenFor({ ...ASKING, redirectHost: origin })).toContain(`>${origin}</p>`)
  })

  it('sets the destination in the same type as the client name, never a quieter one', () => {
    const html = screenFor(ASKING)

    for (const value of [BORROWED_NAME, HOSTILE_HOST]) {
      const classes = classesOn(html, value)

      expect(classes, value).toContain('font-mono')
      expect(classes, value).toContain('text-base')
    }
  })

  it('reads the destination out before it reads the account or the scope', () => {
    const html = screenFor(ASKING)

    expect(html.indexOf(HOSTILE_HOST)).toBeGreaterThan(html.indexOf(BORROWED_NAME))
    expect(html.indexOf(HOSTILE_HOST)).toBeLessThan(html.indexOf(EMAIL))
    expect(html.indexOf(HOSTILE_HOST)).toBeLessThan(
      html.indexOf(API_KEY_SCOPE_LABELS['read-write']),
    )
  })

  it('warns that the name the client gave is unchecked', () => {
    expect(screenFor(ASKING)).toContain(CLIENT_NAME_NOTE)
  })

  it('spells the asked scope out as what it may and may not do', () => {
    const html = screenFor(ASKING)

    for (const line of [...GRANT_ALLOWED['read-write'], ...GRANT_REFUSED['read-write']]) {
      expect(html).toContain(line.headline)
    }
  })

  it('offers writing as a grant only when writing was asked for', () => {
    const html = screenFor({ ...ASKING, scope: 'read' })
    const writeOnly = GRANT_ALLOWED['read-write'].filter(
      (line) => !GRANT_ALLOWED.read.includes(line),
    )

    expect(writeOnly).not.toHaveLength(0)
    for (const line of writeOnly) {
      expect(html).not.toContain(line.headline)
    }
    for (const line of GRANT_REFUSED.read) {
      expect(html).toContain(line.headline)
    }
  })

  it('shows no destination at all when there is nothing to approve', () => {
    const html = screenFor(null)

    expect(html).not.toContain(DESTINATION_LABEL)
    expect(html).not.toContain(HOSTILE_HOST)
  })
})

const BUTTON = /<button[^>]*value="([^"]+)"[^>]*>([^<]+)<\/button>/g

const buttonsOn = (html: string): string[][] =>
  [...html.matchAll(BUTTON)].map((match) => [match[1] ?? '', match[2] ?? ''])

describe('the answers the consent screen offers', () => {
  it('offers read and write, read only, and decline when writing was asked for', () => {
    expect(buttonsOn(screenFor(ASKING))).toEqual([
      ['approve-read-write', ALLOW_READ_WRITE_LABEL],
      ['approve-read', ALLOW_READ_ONLY_LABEL],
      ['decline', DECLINE_LABEL],
    ])
  })

  it('preselects nothing', () => {
    const html = screenFor(ASKING)

    expect(html).not.toMatch(/<input[^>]*type="radio"/)
    expect(html).not.toMatch(/\bautofocus\b|\bchecked=""/i)
  })

  it('keeps two answers when only reading was asked for', () => {
    expect(buttonsOn(screenFor({ ...ASKING, scope: 'read' }))).toEqual([
      ['approve-read', APPROVE_LABEL],
      ['decline', DECLINE_LABEL],
    ])
  })

  it('says plainly when approving replaces an earlier connection of this assistant', () => {
    expect(screenFor(ASKING)).not.toContain(CONNECT_REPLACES)
    expect(screenFor({ ...ASKING, replacesConnection: true })).toContain(CONNECT_REPLACES)
  })

  it('asks for the password only when the sign-in is old enough to need it', () => {
    expect(screenFor(ASKING)).not.toContain(PASSWORD_LABEL)
    expect(screenFor({ ...ASKING, passwordRequired: true })).toContain(PASSWORD_LABEL)
  })

  it('sends a member without a password to sign in again, and back to this request', () => {
    const html = screenFor({ ...ASKING, passwordRequired: true }, undefined, {
      hasPassword: false,
      socialNote: null,
      providers: ['apple'],
    })

    expect(html).not.toContain(PASSWORD_LABEL)
    expect(html).toContain(SIGN_IN_AGAIN_NOTE)
    expect(html).toContain('href="/auth/apple?again=1&amp;next=%2Fconnect%3Fask%3Dsigned-request"')
    expect(buttonsOn(html)).toEqual([['decline', DECLINE_LABEL]])
  })

  it('offers a password by email when no browser sign-in is left', () => {
    const html = screenFor({ ...ASKING, passwordRequired: true }, undefined, {
      hasPassword: false,
      socialNote: null,
      providers: [],
    })

    expect(html).toContain('href="/forgot-password"')
  })

  it('shows a wrong password against the field', () => {
    const html = screenFor(
      { ...ASKING, passwordRequired: true },
      { outcome: 'refused', field: WRONG_PASSWORD, message: null },
    )

    expect(html).toContain(WRONG_PASSWORD)
    expect(html).toContain(HOSTILE_HOST)
  })
})

describe('the page the consent screen ends on', () => {
  const continueTo = 'https://mcp.portofoliu.app/callback?grant=x'

  it('says the connection was approved, for which destination and scope', () => {
    const html = screenFor(ASKING, {
      outcome: 'approved',
      continueTo,
      host: HOSTILE_HOST,
      scope: 'read',
    })

    expect(html).toContain(CONNECT_APPROVED_TITLE)
    expect(html).toContain(connectApproved(HOSTILE_HOST, 'read'))
    expect(buttonsOn(html)).toEqual([])
  })

  it('says the connection was declined, even when there is nowhere to send the decline', () => {
    const html = screenFor(ASKING, { outcome: 'declined', continueTo: null })

    expect(html).toContain(CONNECT_DECLINED_TITLE)
    expect(html).toContain(CONNECT_DECLINED)
    expect(buttonsOn(html)).toEqual([])
  })
})
