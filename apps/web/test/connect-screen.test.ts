import { API_KEY_SCOPE_LABELS, type ApiKeyScope } from '@portfolio/shared'
import { type ComponentType, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createRoutesStub } from 'react-router'
import { describe, expect, it } from 'vitest'
import {
  CLIENT_NAME_NOTE,
  DESTINATION_LABEL,
  DESTINATION_NOTE,
  GRANT_ALLOWED,
  GRANT_REFUSED,
} from '../app/lib/connect'
import Connect from '../app/routes/connect'

const EMAIL = 'bob@example.invalid'

const HOSTILE_HOST = 'https://attacker.example'

const BORROWED_NAME = 'Portofoliu Sync'

interface Asking {
  readonly clientName: string
  readonly redirectHost: string
  readonly scope: ApiKeyScope
}

interface LoaderData {
  readonly asking: Asking | null
  readonly email: string
}

const ASKING: Asking = {
  clientName: BORROWED_NAME,
  redirectHost: HOSTILE_HOST,
  scope: 'read-write',
}

const screenFor = (asking: Asking | null): string => {
  const Stub = createRoutesStub([
    {
      path: '/connect',
      Component: () =>
        createElement(Connect as unknown as ComponentType<{ loaderData: LoaderData }>, {
          loaderData: { asking, email: EMAIL },
        }),
    },
  ])

  return renderToStaticMarkup(createElement(Stub, { initialEntries: ['/connect'] }))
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
