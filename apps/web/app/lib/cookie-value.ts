/** What a request sends under the name of a cookie, or null. */
export function cookieValue(request: Request, wanted: string): string | null {
  for (const part of (request.headers.get('Cookie') ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=')
    if (name === wanted) {
      return rest.join('=')
    }
  }
  return null
}
