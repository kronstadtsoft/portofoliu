import { CURRENCY_CODES, type CurrencyCode } from '@portfolio/shared'
import type { Option, SelectField } from 'payload'

type CurrencyFieldOptions = Omit<
  SelectField,
  'defaultValue' | 'hasMany' | 'options' | 'type' | 'validate'
> & {
  defaultValue?: CurrencyCode
}

const toOptions = <TValue extends string>(
  values: readonly TValue[],
  labels: Record<TValue, string>,
): Option[] => values.map((value) => ({ label: labels[value], value }))

const CURRENCY_OPTIONS: Option[] = CURRENCY_CODES.map((value) => ({ label: value, value }))

const currencyField = (options: CurrencyFieldOptions): SelectField => ({
  type: 'select',
  options: CURRENCY_OPTIONS,
  ...options,
})

export { currencyField, toOptions }
