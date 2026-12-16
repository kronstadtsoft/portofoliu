import { CRAWLER_CACHE, robotsTxt } from '../lib/seo'

export function loader(): Response {
  return new Response(robotsTxt(), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': CRAWLER_CACHE },
  })
}
