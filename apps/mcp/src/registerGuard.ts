const MAX_REGISTER_BODY_BYTES = 16 * 1024

const MAX_REGISTERED_CLIENT_NAME = 120

const PAYLOAD_TOO_LARGE = 413

const UNPRINTABLE = /[\p{Cc}\p{Cf}]/gu

const WHITESPACE_RUN = /\s+/gu

const ALLOWED_REGISTER_FIELDS: ReadonlySet<string> = new Set([
  'redirect_uris',
  'client_name',
  'token_endpoint_auth_method',
  'token_endpoint_auth_methods_supported',
  'grant_types',
  'response_types',
  'client_uri',
  'logo_uri',
  'policy_uri',
  'tos_uri',
  'contacts',
])

const cleanRegisteredName = (raw: string): string =>
  raw
    .replaceAll(UNPRINTABLE, ' ')
    .replaceAll(WHITESPACE_RUN, ' ')
    .trim()
    .slice(0, MAX_REGISTERED_CLIENT_NAME)
    .trim()

const payloadTooLargeResponse = (origin: string | null): Response =>
  new Response(
    JSON.stringify({
      error: 'invalid_request',
      error_description: 'Client registration payload exceeds the 16 KiB limit.',
    }),
    {
      status: PAYLOAD_TOO_LARGE,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}),
      },
    },
  )

const readBoundedBytes = async (
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<Uint8Array | null> => {
  if (body === null) {
    return new Uint8Array(0)
  }

  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()

      if (done) {
        break
      }

      if (value !== undefined) {
        total += value.byteLength

        if (total > maxBytes) {
          await reader.cancel()

          return null
        }

        chunks.push(value)
      }
    }
  } finally {
    reader.releaseLock()
  }

  const merged = new Uint8Array(total)
  let offset = 0

  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }

  return merged
}

const sanitizeRegisterJson = (rawText: string): string => {
  let parsed: unknown

  try {
    parsed = JSON.parse(rawText)
  } catch {
    return rawText
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return rawText
  }

  const cleaned: Record<string, unknown> = {}

  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (ALLOWED_REGISTER_FIELDS.has(key)) {
      if (key === 'client_name' && typeof value === 'string') {
        const bounded = cleanRegisteredName(value)

        if (bounded !== '') {
          cleaned[key] = bounded
        }
      } else {
        cleaned[key] = value
      }
    }
  }

  return JSON.stringify(cleaned)
}

const guardRegisterRequest = async (request: Request): Promise<Request | Response> => {
  const { pathname } = new URL(request.url)

  if (pathname !== '/register' || request.method !== 'POST') {
    return request
  }

  const origin = request.headers.get('Origin')
  const declaredLength = request.headers.get('Content-Length')

  if (declaredLength !== null) {
    const parsedLength = Number.parseInt(declaredLength, 10)

    if (Number.isFinite(parsedLength) && parsedLength > MAX_REGISTER_BODY_BYTES) {
      return payloadTooLargeResponse(origin)
    }
  }

  const bytes = await readBoundedBytes(request.body, MAX_REGISTER_BODY_BYTES)

  if (bytes === null) {
    return payloadTooLargeResponse(origin)
  }

  const sanitized = sanitizeRegisterJson(new TextDecoder().decode(bytes))
  const encoded = new TextEncoder().encode(sanitized)
  const headers = new Headers(request.headers)

  headers.set('content-length', String(encoded.byteLength))

  return new Request(request.url, {
    method: request.method,
    headers,
    body: encoded,
  })
}

export { guardRegisterRequest, MAX_REGISTER_BODY_BYTES, MAX_REGISTERED_CLIENT_NAME }
