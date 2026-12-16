import { LLMS_TXT } from '../lib/llms'
import { CRAWLER_CACHE } from '../lib/seo'

export function loader(): Response {
  return new Response(LLMS_TXT, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': CRAWLER_CACHE },
  })
}
