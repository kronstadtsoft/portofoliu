const STRICT_TRANSPORT_HEADER = 'Strict-Transport-Security'

const STRICT_TRANSPORT = 'max-age=63072000; includeSubDomains; preload'

const SWITCHING_PROTOCOLS = 101

/** The response with HSTS set; a fetched response's headers are immutable, so it is copied. */
const withStrictTransport = (response: Response): Response => {
  if (response.status === SWITCHING_PROTOCOLS) {
    return response
  }
  const copy = new Response(response.body, response)
  copy.headers.set(STRICT_TRANSPORT_HEADER, STRICT_TRANSPORT)
  return copy
}

export { STRICT_TRANSPORT, STRICT_TRANSPORT_HEADER, withStrictTransport }
