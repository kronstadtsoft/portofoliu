const DESKTOP_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

const DEFAULT_TIMEOUT_MS = 10_000

type TextFetchResult =
  | { readonly ok: true; readonly body: string }
  | {
      readonly ok: false
      readonly kind: 'network' | 'http'
      readonly message: string
      readonly status: number | null
    }

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const isTimeout = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'TimeoutError'

const fetchText = async (
  url: string,
  accept: string,
  who: string,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<TextFetchResult> => {
  try {
    const response = await fetch(url, {
      headers: {
        accept,
        'accept-language': 'en-US,en;q=0.9',
        'user-agent': DESKTOP_USER_AGENT,
      },
      signal: AbortSignal.timeout(timeoutMs),
    })

    const body = await response.text()

    return response.ok
      ? { ok: true, body }
      : {
          ok: false,
          kind: 'http',
          message: `${who} answered ${response.status}`,
          status: response.status,
        }
  } catch (error) {
    const message = isTimeout(error)
      ? `${who} did not answer within ${timeoutMs} ms`
      : describeError(error)

    return { ok: false, kind: 'network', message, status: null }
  }
}

const parseJson = (body: string): unknown => {
  try {
    return JSON.parse(body) as unknown
  } catch {
    return undefined
  }
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

export type { TextFetchResult }
export { describeError, fetchText, isTimeout, parseJson, sleep }
