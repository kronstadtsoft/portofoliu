import { getCloudflareContext } from '@opennextjs/cloudflare'

const afterResponse = (promise: Promise<unknown>): void => {
  try {
    getCloudflareContext().ctx.waitUntil(promise)
  } catch {
    void promise
  }
}

export { afterResponse }
