const DESKTOP_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

const DEFAULT_TIMEOUT_MS = 10_000

const DEFAULT_ACCEPT_LANGUAGE = 'en-US,en;q=0.9'

interface FetchTextOptions {
  readonly signal?: AbortSignal | undefined
  readonly acceptLanguage?: string | undefined
}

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
  (error instanceof DOMException || error instanceof Error) && error.name === 'TimeoutError'

const fetchText = async (
  url: string,
  accept: string,
  who: string,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  options?: FetchTextOptions,
): Promise<TextFetchResult> => {
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const signal =
    options?.signal === undefined ? timeoutSignal : AbortSignal.any([timeoutSignal, options.signal])

  try {
    const response = await fetch(url, {
      headers: {
        accept,
        'accept-language': options?.acceptLanguage ?? DEFAULT_ACCEPT_LANGUAGE,
        'user-agent': DESKTOP_USER_AGENT,
      },
      signal,
    })

    if (!response.ok) {
      try {
        await response.body?.cancel()
      } catch {
        // Cancelling an already-closed or synthetic response body is best-effort.
      }

      return {
        ok: false,
        kind: 'http',
        message: `${who} answered ${response.status}`,
        status: response.status,
      }
    }

    const body = await response.text()

    return { ok: true, body }
  } catch (error) {
    const externalAbort = options?.signal?.aborted === true
    const message =
      !externalAbort && isTimeout(error)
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

export type { FetchTextOptions, TextFetchResult }
export { describeError, fetchText, isTimeout, parseJson, sleep }
