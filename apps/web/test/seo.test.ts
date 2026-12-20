import type { RouteConfigEntry } from '@react-router/dev/routes'
import { describe, expect, it } from 'vitest'
import {
  CRAWLABLE_NOINDEX_PREFIXES,
  CRAWLER_FILES,
  DISALLOWED_PREFIXES,
  INDEXABLE_PAGES,
} from '../app/lib/indexing'
import routes from '../app/routes'
import { loader as llmsLoader } from '../app/routes/llms'
import { loader as robotsLoader } from '../app/routes/robots'
import { loader as sitemapLoader } from '../app/routes/sitemap'

const ORIGIN = 'https://portofoliu.app'

const DASHES = /[–—]/u

const flattenPaths = (entries: readonly RouteConfigEntry[], parent = ''): string[] =>
  entries.flatMap((entry) => {
    const own = entry.index === true ? parent || '/' : `${parent}/${entry.path ?? ''}`
    const here = entry.path === undefined && entry.index !== true ? [] : [own.replace('//', '/')]
    return [...here, ...flattenPaths(entry.children ?? [], entry.path === undefined ? parent : own)]
  })

const ROUTE_PATHS = flattenPaths(routes)

interface Rule {
  readonly allow: boolean
  readonly path: string
}

const rulesOf = (robots: string): Rule[] =>
  robots
    .split('\n')
    .map((line) => line.split(': '))
    .filter(([field]) => field === 'Allow' || field === 'Disallow')
    .map(([field, path]) => ({ allow: field === 'Allow', path: path ?? '' }))

const crawlable = (rules: readonly Rule[], path: string): boolean => {
  const matching = rules.filter((rule) => path.startsWith(rule.path))
  if (matching.length === 0) {
    return true
  }
  const longest = Math.max(...matching.map((rule) => rule.path.length))
  return matching.some((rule) => rule.path.length === longest && rule.allow)
}

const firstMatchCrawlable = (rules: readonly Rule[], path: string): boolean =>
  rules.find((rule) => path.startsWith(rule.path))?.allow ?? true

const robotsBody = async (): Promise<string> => robotsLoader().text()

describe('GET /robots.txt', () => {
  it('answers plain text that names the sitemap', async () => {
    const response = robotsLoader()

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(await response.text()).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`)
  })

  it('opens every public page and crawler file, by either reading of the rules', async () => {
    const rules = rulesOf(await robotsBody())

    for (const path of ['/', ...INDEXABLE_PAGES, ...CRAWLER_FILES, '/og-image.png']) {
      expect(crawlable(rules, path), path).toBe(true)
      expect(firstMatchCrawlable(rules, path), path).toBe(true)
    }
  })

  it('closes every authenticated or internal route while letting crawlers read noindex on public auth screens', async () => {
    const rules = rulesOf(await robotsBody())
    const open = new Set<string>(['/', ...INDEXABLE_PAGES, ...CRAWLER_FILES])
    const isCrawlableNoindex = (path: string): boolean =>
      CRAWLABLE_NOINDEX_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
    const crawlableAuth = ROUTE_PATHS.filter((path) => isCrawlableNoindex(path))
    const closed = ROUTE_PATHS.filter((path) => !open.has(path) && !isCrawlableNoindex(path))

    expect(crawlableAuth).toContain('/login')
    expect(crawlableAuth).toContain('/signup')
    expect(closed).toContain('/settings/export')
    for (const path of crawlableAuth) {
      const sample = path.replaceAll(/:[a-z]+/gu, '42')
      expect(crawlable(rules, sample), sample).toBe(true)
      expect(firstMatchCrawlable(rules, sample), sample).toBe(true)
    }
    for (const path of closed) {
      const sample = path.replaceAll(/:[a-z]+/gu, '42')
      expect(crawlable(rules, sample), sample).toBe(false)
      expect(firstMatchCrawlable(rules, sample), sample).toBe(false)
    }
  })

  it('keeps the signed-in /assistant apart from the public /assistants', async () => {
    const rules = rulesOf(await robotsBody())

    expect(crawlable(rules, '/assistant')).toBe(false)
    expect(crawlable(rules, '/assistants')).toBe(true)
    expect(firstMatchCrawlable(rules, '/assistants')).toBe(true)
  })

  it('names only paths that exist', () => {
    for (const prefix of DISALLOWED_PREFIXES) {
      expect(
        ROUTE_PATHS.some((path) => path === prefix || path.startsWith(`${prefix}/`)),
        prefix,
      ).toBe(true)
    }
  })
})

describe('GET /sitemap.xml', () => {
  it('lists exactly the four public pages as absolute URLs', async () => {
    const response = sitemapLoader()
    const body = await response.text()

    expect(response.headers.get('content-type')).toBe('application/xml; charset=utf-8')
    expect(body.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n')).toBe(true)
    expect(body).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')
    expect([...body.matchAll(/<loc>([^<]+)<\/loc>/gu)].map((match) => match[1])).toEqual([
      `${ORIGIN}/welcome`,
      `${ORIGIN}/assistants`,
      `${ORIGIN}/privacy`,
      `${ORIGIN}/terms`,
    ])
    expect(body.trimEnd().endsWith('</urlset>')).toBe(true)
    expect(body.match(/<url>/gu)).toHaveLength(body.match(/<\/url>/gu)?.length ?? 0)
  })
})

describe('GET /llms.txt', () => {
  it('opens with the title and a one-line summary, as the format asks', async () => {
    const response = llmsLoader()
    const lines = (await response.text()).split('\n')

    expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8')
    expect(lines[0]).toBe('# Portofoliu')
    expect(lines[2]?.startsWith('> ')).toBe(true)
  })

  it('states the facts an assistant should repeat', async () => {
    const body = await llmsLoader().text()

    for (const fact of [
      'https://mcp.portofoliu.app/mcp',
      'https://claude.ai/directory/connectors/portofoliu',
      'https://github.com/kronstadtsoft/portofoliu',
      'Claude',
      'ChatGPT',
      'Bucharest Stock Exchange',
      'gold',
      'base currency',
      'Debts',
      'checklists',
      'Price alerts',
      'European Union',
      'Cloudflare D1 and R2',
      'no advertising, analytics or tracking',
      'download a copy of everything',
      'removes live records and documents at once',
      'encrypted backups age out',
      'contact@kronstadtsoft.ro',
      'not financial advice',
      'cannot move money',
      'https://kronstadtsoft.ro/',
      `${ORIGIN}/assistants`,
    ]) {
      expect(body, fact).toContain(fact)
    }
  })

  it('writes no em or en dashes', async () => {
    expect(await llmsLoader().text()).not.toMatch(DASHES)
  })
})
