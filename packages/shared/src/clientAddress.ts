/** Set by Cloudflare's edge on public traffic; a service-binding request carries none. */
const EDGE_CLIENT_HEADER = 'CF-Connecting-IP'

/** Every address that does not parse shares this one bucket, so it is still counted. */
const UNPARSED_CLIENT = 'unparsed'

const HEXTETS = 8

const NETWORK_HEXTETS = 4

const IPV4_OCTET = /^\d{1,3}$/

const HEXTET = /^[0-9a-f]{1,4}$/

const parseIpv4 = (text: string): number[] | null => {
  const parts = text.split('.')
  if (parts.length !== 4 || !parts.every((part) => IPV4_OCTET.test(part))) {
    return null
  }
  const octets = parts.map(Number)
  return octets.every((octet) => octet <= 255) ? octets : null
}

const hextetsOf = (group: string): number[] | null => {
  if (group === '') {
    return []
  }
  const parts = group.split(':')
  const last = parts.at(-1) ?? ''
  const embedded = last.includes('.') ? parseIpv4(last) : null
  if (last.includes('.') && embedded === null) {
    return null
  }
  const hex = embedded === null ? parts : parts.slice(0, -1)
  if (!hex.every((part) => HEXTET.test(part))) {
    return null
  }
  const values = hex.map((part) => Number.parseInt(part, 16))
  if (embedded === null) {
    return values
  }
  const [a = 0, b = 0, c = 0, d = 0] = embedded
  return [...values, a * 256 + b, c * 256 + d]
}

const parseIpv6 = (text: string): number[] | null => {
  const halves = text.split('::')
  if (halves.length > 2 || (halves.length === 2 && halves[0]?.includes('.') === true)) {
    return null
  }
  const head = hextetsOf(halves[0] ?? '')
  const tail = halves.length === 2 ? hextetsOf(halves[1] ?? '') : []
  if (head === null || tail === null) {
    return null
  }
  const missing = HEXTETS - head.length - tail.length
  if (halves.length === 2 ? missing < 1 : missing !== 0) {
    return null
  }
  return [...head, ...Array.from({ length: missing }, () => 0), ...tail]
}

const isIpv4Mapped = (hextets: readonly number[]): boolean =>
  hextets.slice(0, 5).every((value) => value === 0) && hextets[5] === 0xff_ff

const ipv4Of = (high: number, low: number): string =>
  [Math.floor(high / 256), high % 256, Math.floor(low / 256), low % 256].join('.')

/**
 * The unit a per-address rate limit counts. An IPv4 client is its address. An IPv6 client is
 * its /64, because one subscriber is routinely handed a whole /64 and can rotate through it
 * freely; counting single IPv6 addresses would give that subscriber an unlimited budget. An
 * IPv4-mapped IPv6 address counts as the IPv4 it carries. Null when there is no address.
 */
const clientBucket = (address: string | null | undefined): string | null => {
  const text = address?.trim().toLowerCase() ?? ''
  if (text === '') {
    return null
  }
  if (!text.includes(':')) {
    return parseIpv4(text)?.join('.') ?? UNPARSED_CLIENT
  }
  const hextets = parseIpv6(text.split('%')[0] ?? '')
  if (hextets === null) {
    return UNPARSED_CLIENT
  }
  if (isIpv4Mapped(hextets)) {
    return ipv4Of(hextets[6] ?? 0, hextets[7] ?? 0)
  }
  const network = hextets.slice(0, NETWORK_HEXTETS).map((value) => value.toString(16))
  return `${network.join(':')}::/64`
}

/** The rate-limit bucket of the client behind a public request, or null on a first-party one. */
const clientBucketOf = (headers: Headers): string | null =>
  clientBucket(headers.get(EDGE_CLIENT_HEADER))

export { clientBucket, clientBucketOf, EDGE_CLIENT_HEADER }
