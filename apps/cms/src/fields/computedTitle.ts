import type { FieldHook, TextField } from 'payload'

const isoPrefix = (value: unknown, length: number): string => {
  if (typeof value !== 'string') {
    return '?'
  }

  const parsed = new Date(value)

  return Number.isNaN(parsed.getTime()) ? '?' : parsed.toISOString().slice(0, length)
}

interface ComputedTitleOptions<TDoc> {
  build: (siblingData: Partial<TDoc>) => string
  description: string
}

const computedTitleField = <TDoc>({
  build,
  description,
}: ComputedTitleOptions<TDoc>): TextField => {
  const buildTitle: FieldHook<{ id: number | string }, string, Partial<TDoc>> = ({ siblingData }) =>
    build(siblingData)

  return {
    name: 'title',
    type: 'text',
    admin: {
      readOnly: true,
      description,
    },
    hooks: {
      beforeChange: [buildTitle],
    },
  }
}

export { computedTitleField, isoPrefix }
