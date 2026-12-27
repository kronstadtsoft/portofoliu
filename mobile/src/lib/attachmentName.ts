/** The name of a downloaded file: the one in UTF-8 when there is one, since the other has no diacritics. */
export function attachmentName(disposition: string): string | null {
  const exact = /filename\*=UTF-8''([^;\s]+)/i.exec(disposition)?.[1]
  if (exact !== undefined) {
    try {
      return decodeURIComponent(exact)
    } catch {
      // Not encoded as it says, so the plain name has to do.
    }
  }
  return /filename="([^"]+)"/.exec(disposition)?.[1] ?? null
}
