import type { MetaDescriptor } from 'react-router'
import { describe, expect, it } from 'vitest'
import {
  CRAWLER_FILES,
  INDEXABLE_PAGES,
  markUnindexed,
  NOINDEX,
  ROBOTS_TAG_HEADER,
} from '../app/lib/indexing'
import { OG_IMAGE } from '../app/lib/seo'
import { meta as assistantsMeta } from '../app/routes/assistants'
import { meta as privacyMeta } from '../app/routes/privacy'
import { meta as termsMeta } from '../app/routes/terms'
import { meta as welcomeMeta } from '../app/routes/welcome'

const ORIGIN = 'https://portofoliu.app'

type Descriptor = Record<string, unknown>

const asList = (descriptors: MetaDescriptor[]): Descriptor[] => descriptors as Descriptor[]

const contentOf = (list: Descriptor[], key: 'name' | 'property', value: string): unknown =>
  list.find((descriptor) => descriptor[key] === value)?.['content']

const canonicalOf = (list: Descriptor[]): unknown =>
  list.find(
    (descriptor) => descriptor['tagName'] === 'link' && descriptor['rel'] === 'canonical',
  )?.['href']

const PUBLIC_META = [
  ['/welcome', welcomeMeta],
  ['/assistants', assistantsMeta],
  ['/privacy', privacyMeta],
  ['/terms', termsMeta],
] as const

describe('meta on the public pages', () => {
  it.each(PUBLIC_META)('%s may be indexed and names itself canonical', (path, meta) => {
    const list = asList(meta())

    expect(contentOf(list, 'name', 'robots')).toBeUndefined()
    expect(canonicalOf(list)).toBe(`${ORIGIN}${path}`)
  })

  it.each(PUBLIC_META)('%s carries Open Graph and a large Twitter card', (path, meta) => {
    const list = asList(meta())
    const title = list.find((descriptor) => 'title' in descriptor)?.['title']

    expect(typeof title).toBe('string')
    expect(contentOf(list, 'name', 'description')).toEqual(expect.any(String))
    expect(contentOf(list, 'property', 'og:type')).toBe('website')
    expect(contentOf(list, 'property', 'og:site_name')).toBe('Portofoliu')
    expect(contentOf(list, 'property', 'og:url')).toBe(`${ORIGIN}${path}`)
    expect(contentOf(list, 'property', 'og:title')).toBe(title)
    expect(contentOf(list, 'property', 'og:description')).toBe(
      contentOf(list, 'name', 'description'),
    )
    expect(contentOf(list, 'property', 'og:image')).toBe(`${ORIGIN}/og-image.png`)
    expect(contentOf(list, 'property', 'og:image:width')).toBe('1200')
    expect(contentOf(list, 'property', 'og:image:height')).toBe('630')
    expect(contentOf(list, 'property', 'og:image:alt')).toBe(OG_IMAGE.alt)
    expect(contentOf(list, 'name', 'twitter:card')).toBe('summary_large_image')
    expect(contentOf(list, 'name', 'twitter:image')).toBe(`${ORIGIN}/og-image.png`)
  })
})

describe('structured data on /welcome', () => {
  const ldOf = (): { '@context': string; '@graph': Descriptor[] } => {
    const ld = asList(welcomeMeta()).find((descriptor) => 'script:ld+json' in descriptor)?.[
      'script:ld+json'
    ] as { '@context': string; '@graph': Descriptor[] }
    return ld
  }

  const ofType = (type: string): Descriptor | undefined =>
    ldOf()['@graph'].find((node) => node['@type'] === type)

  it('speaks schema.org', () => {
    expect(ldOf()['@context']).toBe('https://schema.org')
  })

  it('describes the application, free, by Kronstadtsoft', () => {
    expect(ofType('SoftwareApplication')).toMatchObject({
      name: 'Portofoliu',
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      url: `${ORIGIN}/welcome`,
      image: `${ORIGIN}/og-image.png`,
      license: 'https://opensource.org/license/mit',
      sameAs: [
        'https://github.com/kronstadtsoft/portofoliu',
        'https://claude.ai/directory/connectors/portofoliu',
        'https://registry.modelcontextprotocol.io/v0.1/servers/app.portofoliu%2Fportofoliu/versions/latest',
      ],
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      creator: { '@id': 'https://kronstadtsoft.ro/#organization' },
      publisher: { '@id': 'https://kronstadtsoft.ro/#organization' },
    })
  })

  it('names the organization the application points at', () => {
    expect(ofType('Organization')).toEqual({
      '@type': 'Organization',
      '@id': 'https://kronstadtsoft.ro/#organization',
      name: 'Kronstadtsoft',
      legalName: 'Kronstadt Family Invest S.R.L.',
      url: 'https://kronstadtsoft.ro/',
    })
  })

  it('names the site', () => {
    expect(ofType('WebSite')).toMatchObject({ name: 'Portofoliu', url: `${ORIGIN}/` })
  })

  it('survives a JSON round trip unchanged', () => {
    const graph = ldOf()['@graph']
    expect(JSON.parse(JSON.stringify(graph))).toEqual(graph)
  })
})

describe('the X-Robots-Tag the worker adds', () => {
  const tagFor = (path: string, status = 200, location = '/welcome'): string | null =>
    markUnindexed(
      new Request(`${ORIGIN}${path}`),
      new Response(null, {
        status,
        headers: status >= 300 && status < 400 ? { Location: location } : {},
      }),
    ).headers.get(ROBOTS_TAG_HEADER)

  it('leaves the public pages and the crawler files indexable', () => {
    for (const path of [...INDEXABLE_PAGES, ...CRAWLER_FILES]) {
      expect(tagFor(path), path).toBeNull()
    }
  })

  it('keeps the auth screens and the signed-in app out of the index', () => {
    for (const path of [
      '/login',
      '/signup',
      '/verify',
      '/forgot-password',
      '/reset-password',
      '/settings',
      '/settings/export',
      '/accounts',
      '/holdings/7/edit',
      '/research',
      '/calendar',
      '/assistant',
      '/connect',
      '/no-such-page',
    ]) {
      expect(tagFor(path), path).toBe(NOINDEX)
      expect(tagFor(path, 302), `${path} redirected`).toBe(NOINDEX)
    }
  })

  it('lets a crawler follow the bare address only to /welcome, and hides other root redirects and the dashboard', () => {
    expect(tagFor('/', 302, '/welcome')).toBeNull()
    expect(tagFor('/', 302, `${ORIGIN}/welcome`)).toBeNull()
    expect(tagFor('/', 302, '/login?ended=expired')).toBe(NOINDEX)
    expect(tagFor('/', 302, '/account-suspended')).toBe(NOINDEX)
    expect(tagFor('/', 302, 'https://evil.example/welcome')).toBe(NOINDEX)
    expect(tagFor('/', 200)).toBe(NOINDEX)
  })

  it('ignores the query string', () => {
    expect(tagFor('/welcome?utm_source=x')).toBeNull()
    expect(tagFor('/login?next=%2F')).toBe(NOINDEX)
  })
})
