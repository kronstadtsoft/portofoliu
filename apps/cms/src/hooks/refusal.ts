interface FieldRefusal {
  /** What the words of a named refusal have to mention, such as a currency. */
  readonly about?: string | undefined
  /** Names the refusal for the phone app, which says it in the member's language. */
  readonly code?: string
  readonly message: string
  readonly path: string
}

export type { FieldRefusal }
