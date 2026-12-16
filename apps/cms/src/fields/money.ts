import type { Field, NamedGroupField } from 'payload'
import { currencyField } from './options'

type MoneyFieldOptions = Omit<NamedGroupField, 'fields' | 'hooks' | 'type' | 'validate'> & {
  amountName?: string
  extraFields?: readonly Field[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const emptied = (fields: readonly Field[]): Record<string, null> =>
  Object.fromEntries(fields.flatMap((field) => ('name' in field ? [[field.name, null]] : [])))

const moneyField = ({
  amountName = 'amount',
  extraFields = [],
  ...rest
}: MoneyFieldOptions): NamedGroupField => {
  const fields: Field[] = [
    {
      name: amountName,
      type: 'number',
    },
    currencyField({ name: 'currency' }),
    ...extraFields,
    {
      name: 'asOf',
      type: 'date',
    },
  ]
  const cleared = emptied(fields)

  return {
    type: 'group',
    fields,
    hooks: {
      beforeValidate: [({ value }) => (value === null ? { ...cleared } : value)],
    },
    validate: (value) => {
      if (!isRecord(value)) {
        return true
      }

      const amount = value[amountName]
      const currency = value['currency']

      if (typeof amount === 'number' && typeof currency !== 'string') {
        return `${amountName} is set but currency is empty — an amount without a currency cannot be converted or totalled.`
      }

      return true
    },
    ...rest,
  }
}

export { moneyField }
