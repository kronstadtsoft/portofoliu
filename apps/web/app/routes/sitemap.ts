import { CRAWLER_CACHE, sitemapXml } from '../lib/seo'

export function loader(): Response {
  return new Response(sitemapXml(), {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': CRAWLER_CACHE },
  })
}
