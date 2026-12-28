import { WEB_ORIGIN } from '@portfolio/shared'
import type { MetaDescriptor } from 'react-router'
import { currentLanguage, LANGUAGE_PARAM } from '../i18n/language'
import { phrase, said } from '../i18n/text'
import { CRAWLER_FILES, DISALLOWED_PREFIXES, INDEXABLE_PAGES, type IndexablePage } from './indexing'

export const SITE_NAME = 'Portofoliu'

export const OG_IMAGE = {
  url: `${WEB_ORIGIN}/og-image.png`,
  width: 1200,
  height: 630,
  alt: phrase('Portofoliu. A ledger of one’s own: a private record of what you own and owe.'),
} as const

export const ORGANIZATION_ID = 'https://kronstadtsoft.ro/#organization'

export const absoluteUrl = (path: string): string => `${WEB_ORIGIN}${path}`

/** The public pages that also exist in Romanian. The legal ones are in English only. */
const TRANSLATED: ReadonlySet<IndexablePage> = new Set(['/welcome', '/assistants'])

const inRomanian = (path: IndexablePage): string => `${absoluteUrl(path)}?${LANGUAGE_PARAM}=ro`

/** A plain address answers in the language of the visitor, so a search engine needs a second one. */
const alternates = (path: IndexablePage): MetaDescriptor[] =>
  TRANSLATED.has(path)
    ? [
        ['en', absoluteUrl(path)],
        ['ro', inRomanian(path)],
        ['x-default', absoluteUrl(path)],
      ].map(([hrefLang, href]) => ({ tagName: 'link', rel: 'alternate', hrefLang, href }))
    : []

export function publicPageMeta({
  path,
  title,
  description,
}: {
  path: IndexablePage
  title: string
  description: string
}): MetaDescriptor[] {
  const romanian = currentLanguage() === 'ro' && TRANSLATED.has(path)
  const url = romanian ? inRomanian(path) : absoluteUrl(path)
  return [
    { title },
    { name: 'description', content: description },
    { tagName: 'link', rel: 'canonical', href: url },
    ...alternates(path),
    { property: 'og:type', content: 'website' },
    { property: 'og:site_name', content: SITE_NAME },
    { property: 'og:locale', content: romanian ? 'ro_RO' : 'en_GB' },
    { property: 'og:url', content: url },
    { property: 'og:title', content: title },
    { property: 'og:description', content: description },
    { property: 'og:image', content: OG_IMAGE.url },
    { property: 'og:image:type', content: 'image/png' },
    { property: 'og:image:width', content: String(OG_IMAGE.width) },
    { property: 'og:image:height', content: String(OG_IMAGE.height) },
    { property: 'og:image:alt', content: said(OG_IMAGE.alt) },
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'twitter:title', content: title },
    { name: 'twitter:description', content: description },
    { name: 'twitter:image', content: OG_IMAGE.url },
    { name: 'twitter:image:alt', content: said(OG_IMAGE.alt) },
  ]
}

export function robotsTxt(): string {
  const lines = [
    'User-agent: *',
    ...[...INDEXABLE_PAGES, ...CRAWLER_FILES].map((path) => `Allow: ${path}`),
    ...DISALLOWED_PREFIXES.map((path) => `Disallow: ${path}`),
    '',
    `Sitemap: ${absoluteUrl('/sitemap.xml')}`,
  ]
  return `${lines.join('\n')}\n`
}

export function sitemapXml(): string {
  const urls = INDEXABLE_PAGES.flatMap((path) =>
    TRANSLATED.has(path) ? [absoluteUrl(path), inRomanian(path)] : [absoluteUrl(path)],
  ).map((url) => `  <url>\n    <loc>${url}</loc>\n  </url>`)
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n')
}

export const CRAWLER_CACHE = 'public, max-age=3600'
