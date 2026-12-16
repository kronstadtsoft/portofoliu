// The one destination a sign-up carries through its email: back to the connection request of
// the assistant that sent the person here. Anything else is dropped, so the emailed link can
// never be made to point somewhere a stranger chose.
const CONNECT_NEXT = /^\/connect\?ask=[\w.-]{1,4096}$/

const connectNext = (value: unknown): string | null =>
  typeof value === 'string' && CONNECT_NEXT.test(value) ? value : null

export { connectNext }
