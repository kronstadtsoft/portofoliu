export function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }
  return value as Record<string, unknown>
}

export function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? (value as readonly unknown[]) : []
}

export function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

export function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function asRelationId(value: unknown): number | null {
  return asNumber(value) ?? asNumber(asRecord(value)?.['id'])
}

export function asFlag(value: unknown): boolean {
  return value === true
}

export function docsOf(body: unknown): readonly Record<string, unknown>[] {
  return asArray(asRecord(body)?.['docs']).flatMap((entry) => {
    const doc = asRecord(entry)
    return doc === null ? [] : [doc]
  })
}

export function query(params: Record<string, string>): string {
  return new URLSearchParams(params).toString()
}
