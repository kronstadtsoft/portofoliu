import { asRecord } from './cms-json'

const ID_PATTERN = /^[1-9]\d*$/

const NOT_FOUND = 404

export function isRowId(raw: string): boolean {
  return ID_PATTERN.test(raw)
}

export function notFound(): Response {
  return new Response('Not found', { status: NOT_FOUND })
}

export function requireRowId(raw: string): string {
  if (!isRowId(raw)) {
    throw notFound()
  }
  return raw
}

export function requireRow(body: unknown): Record<string, unknown> {
  const row = asRecord(body)
  if (row === null) {
    throw notFound()
  }
  return row
}
