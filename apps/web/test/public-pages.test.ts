import { type ComponentType, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createRoutesStub } from 'react-router'
import { describe, expect, it } from 'vitest'
import {
  AssistantExchange,
  PHONE_ROWS,
  SPECIMEN_ETF,
  SPECIMEN_ROWS,
  Specimen,
} from '../app/components/specimen'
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

const WHOLE = new Intl.NumberFormat('en-IE', { maximumFractionDigits: 0 })

const CENTS = new Intl.NumberFormat('en-IE', { minimumFractionDigits: 2 })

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
    expect(text).toContain('the thesis, bull and bear case, status, value per share, scenarios')
    expect(text).toContain('Nothing here is financial advice. It is a record.')
  })

  it('lets a keyboard reach and name each code block that may scroll sideways', () => {
    for (const label of ['Claude Code command', 'Cursor configuration']) {
      expect(html).toContain(`<section aria-label="${label}" tabindex="0"`)
    }
  })

  it('offers reading only when an assistant asks to write, and uses the current ChatGPT menu', () => {
    expect(text).toContain('allow reading only, or decline')
    expect(text).not.toContain('asks for one of the two')
    expect(text).not.toContain('Plugins')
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

  it('labels the product showcase as invented demo figures and offers all four views', () => {
    expect(text).toContain('Inside the ledger · invented demo figures')
    expect(text).toContain('Every member’s ledger starts empty. Demo figures are invented.')
    expect(html.match(/role="tab"/gu)).toHaveLength(4)
    expect(html).toContain('role="tabpanel" tabindex="0"')
    for (const label of ['Net worth', 'Holdings', 'Research', 'With Claude']) {
      expect(text).toContain(label)
    }
    expect(html).toContain('<picture>')
    expect(html).toContain('(prefers-color-scheme: dark)')
  })

  it('writes no em or en dashes in the landing page body', () => {
    expect(text).not.toMatch(DASHES)
  })

  it('puts the skip link and the banner before main, and the colophon after it', () => {
    const main = html.indexOf('<main')
    const end = html.indexOf('</main>')
    expect(html.indexOf('Skip to content')).toBeLessThan(main)
    expect(html.indexOf('<header')).toBeLessThan(main)
    expect(html.indexOf('Nothing here is financial advice')).toBeGreaterThan(end)
    expect(html.slice(main, end)).not.toMatch(/<header|<footer/u)
  })

  it('promises one email and nothing more than that', () => {
    expect(text).toContain('Signing up sends you one email: the link to set your password.')
    expect(text).not.toContain('and nothing else')
  })
})

describe('Specimen component (used on /design)', () => {
  const html = renderToStaticMarkup(
    createElement('div', null, createElement(Specimen), createElement(AssistantExchange)),
  )
  const text = textOf(html)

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
    const signed = (row: (typeof SPECIMEN_ROWS)[number]): number =>
      row.kind === 'liability' ? -row.value : row.value
    const folded = SPECIMEN_ROWS.slice(PHONE_ROWS)
    const foldedNet = folded.reduce((sum, row) => sum + signed(row), 0)
    const shown = SPECIMEN_ROWS.slice(0, PHONE_ROWS).reduce((sum, row) => sum + signed(row), 0)

    expect(text).toContain(`${folded.length} more holdings ${WHOLE.format(foldedNet)} EUR`)
    expect(text).toContain(`Net worth ${WHOLE.format(shown + foldedNet)} EUR`)
  })

  it('has the assistant report the same position the ledger shows', () => {
    const etf = SPECIMEN_ROWS.find((row) => row.name === SPECIMEN_ETF.name)
    const value = SPECIMEN_ETF.units * SPECIMEN_ETF.price

    expect(etf?.value).toBe(value)
    expect(text).toContain(`${SPECIMEN_ETF.name} EUR ${WHOLE.format(value)} EUR`)
    expect(text).toContain(`Updated ${SPECIMEN_ETF.name} to ${SPECIMEN_ETF.units} units.`)
    expect(text).toContain(`that is ${CENTS.format(value)} EUR`)
  })
})
