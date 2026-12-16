import { type ComponentType, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createRoutesStub } from 'react-router'
import { describe, expect, it } from 'vitest'
import Assistants from '../app/routes/assistants'
import Welcome from '../app/routes/welcome'

const render = (path: string, Component: ComponentType): string => {
  const Stub = createRoutesStub([{ path, Component }])
  return renderToStaticMarkup(createElement(Stub, { initialEntries: [path] }))
}

const HTML_ENTITIES: Readonly<Record<string, string>> = {
  '&quot;': '"',
  '&amp;': '&',
  '&#x27;': "'",
}

const textOf = (html: string): string =>
  html
    .replaceAll(/<[^>]+>/gu, ' ')
    .replaceAll(/&(?:quot|amp|#x27);/gu, (entity) => HTML_ENTITIES[entity] ?? entity)
    .replaceAll(/\s+/gu, ' ')

const DASHES = /[–—]/u

describe('/assistants', () => {
  const html = render('/assistants', Assistants)
  const text = textOf(html)

  it('gives the connector URL', () => {
    expect(text).toContain('https://mcp.portofoliu.app/mcp')
    expect(text).toContain('OAuth 2.1')
    expect(text).toContain('no key to create, copy or store')
  })

  it('sets up Claude, ChatGPT, Claude Code and Cursor', () => {
    for (const heading of ['Claude', 'ChatGPT', 'Claude Code, Cursor and other clients']) {
      expect(html).toContain(`>${heading}</h2>`)
    }
    expect(text).toContain('Add custom connector')
    expect(text).toContain('automatic registration')
    expect(text).toContain('Add custom MCP server')
    expect(text).toContain('Install')
    expect(text).toContain(
      'claude mcp add --transport http portofoliu https://mcp.portofoliu.app/mcp',
    )
    expect(text).toContain('"mcpServers"')
  })

  it('says what the assistant can read, record and delete, matching the MCP tools', () => {
    expect(text).toContain('It can read')
    expect(text).toContain('It can record')
    expect(text).toContain('A price alert, and only when you confirm it in the same request.')
    expect(text).toContain('Move money or place a trade.')
    expect(text).toContain('Reach any other member’s ledger.')
  })

  it('says how to disconnect, offers support contact, and states nothing is advice', () => {
    expect(text).toContain('Settings lists it under API keys as a connected application.')
    expect(html).toContain('href="/settings"')
    expect(html).toContain('href="mailto:contact@kronstadtsoft.ro"')
    expect(text).toContain('short description, status, value per share, scenarios and buy zone')
    expect(text).toContain('Nothing here is advice. It is a record.')
  })

  it('reaches signup, sign in and the legal pages', () => {
    for (const href of ['/signup', '/login', '/privacy', '/terms', '/assistants']) {
      expect(html, href).toContain(`href="${href}"`)
    }
  })

  it('writes no em or en dashes', () => {
    expect(text).not.toMatch(DASHES)
  })
})

describe('/welcome', () => {
  const html = render('/welcome', Welcome)
  const text = textOf(html)

  it('names more than one assistant, and links the setup page', () => {
    expect(text).toContain('Works with Claude and ChatGPT')
    expect(text).toContain('Connect Claude, ChatGPT or another assistant that supports MCP')
    expect(html).toContain('href="/assistants"')
  })

  it('says it is free and leads with signing up, with signing in beside it', () => {
    expect(text).toContain('It is free')
    const doors = [...html.matchAll(/<a[^>]*href="\/(signup|login)"[^>]*>([^<]+)<\/a>/gu)].map(
      (match) => `${match[1]}:${match[2]}`,
    )
    expect(doors.slice(0, 3)).toEqual(['login:Sign in', 'signup:Sign up free', 'login:Sign in'])
    expect(doors.filter((door) => door === 'signup:Sign up free')).toHaveLength(2)
  })

  it('labels the specimen as invented and keeps it out of the tab order', () => {
    expect(text).toContain('Specimen ledger · invented figures')
    expect(text).toContain('Every member’s ledger starts empty. This one is made up')
    const specimen = html.slice(html.indexOf('Specimen ledger'), html.indexOf('With an assistant'))
    expect(specimen).not.toMatch(/<a |<button|tabindex="0"/u)
  })

  it('shows the mortgage in the specimen as owed, a negative that adds up', () => {
    expect(text).toContain('Mortgage on the flat EUR −96,500 EUR owed')
    expect(text).toContain('Net worth 146,220 EUR')
  })

  it('says on a phone how much the folded rows hold, so the specimen adds up by eye', () => {
    expect(text).toContain('2 more holdings 19,300 EUR')
    const amount = (raw: string): number => Number(raw.replaceAll(',', '').replace('\u2212', '-'))
    const ledger = text.slice(text.indexOf('Holding Value Weight'))
    const rows = [...ledger.matchAll(/([\u2212]?[\d,]+) EUR (?:owed|[\d.]+%)/gu)].map((m) =>
      amount(m[1] ?? ''),
    )
    const phoneRows = rows.slice(0, 3)
    expect(phoneRows.reduce((sum, value) => sum + value, 19_300)).toBe(146_220)
  })

  it('promises one email and nothing more than that', () => {
    expect(text).toContain('Signing up sends you one email: the link to set your password.')
    expect(text).not.toContain('and nothing else')
  })
})
