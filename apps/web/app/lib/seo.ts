import { WEB_ORIGIN } from '@portfolio/shared'
import type { MetaDescriptor } from 'react-router'
import { CRAWLER_FILES, DISALLOWED_PREFIXES, INDEXABLE_PAGES, type IndexablePage } from './indexing'

export const SITE_NAME = 'Portofoliu'

export const OG_IMAGE = {
  url: `${WEB_ORIGIN}/og-image.png`,
  width: 1200,
  height: 630,
  alt: 'Portofoliu. A ledger of one’s own: a private record of what a household owns and owes.',
} as const

export const ORGANIZATION_ID = 'https://kronstadtsoft.ro/#organization'

export const absoluteUrl = (path: string): string => `${WEB_ORIGIN}${path}`

export function publicPageMeta({
  path,
  title,
  description,
}: {
  path: IndexablePage
  title: string
  description: string
}): MetaDescriptor[] {
  const url = absoluteUrl(path)
  return [
    { title },
    { name: 'description', content: description },
    { tagName: 'link', rel: 'canonical', href: url },
    { property: 'og:type', content: 'website' },
    { property: 'og:site_name', content: SITE_NAME },
    { property: 'og:locale', content: 'en_GB' },
    { property: 'og:url', content: url },
    { property: 'og:title', content: title },
    { property: 'og:description', content: description },
    { property: 'og:image', content: OG_IMAGE.url },
    { property: 'og:image:type', content: 'image/png' },
    { property: 'og:image:width', content: String(OG_IMAGE.width) },
    { property: 'og:image:height', content: String(OG_IMAGE.height) },
    { property: 'og:image:alt', content: OG_IMAGE.alt },
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'twitter:title', content: title },
    { name: 'twitter:description', content: description },
    { name: 'twitter:image', content: OG_IMAGE.url },
    { name: 'twitter:image:alt', content: OG_IMAGE.alt },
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
  const urls = INDEXABLE_PAGES.map(
    (path) => `  <url>\n    <loc>${absoluteUrl(path)}</loc>\n  </url>`,
  )
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n')
}

export const CRAWLER_CACHE = 'public, max-age=3600'
