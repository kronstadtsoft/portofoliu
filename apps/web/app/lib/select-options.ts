import { CURRENCY_CODES, timeZoneNames } from '@portfolio/shared'

export interface SelectOption {
  readonly value: string
  readonly label: string
}

export interface AccountOption extends SelectOption {
  readonly archived: boolean
}

export interface SelectGroup {
  readonly label: string
  readonly options: readonly SelectOption[]
}

export function optionsFrom<TValue extends string>(
  values: readonly TValue[],
  labels: Record<TValue, string>,
): readonly SelectOption[] {
  return values.map((value) => ({ value, label: labels[value] }))
}

export const CURRENCY_OPTIONS: readonly SelectOption[] = CURRENCY_CODES.map((code) => ({
  value: code,
  label: code,
}))

export const UNSET_OPTION: SelectOption = { value: '', label: 'Pick one' }

export const CURRENCY_CHOICES: readonly SelectOption[] = [UNSET_OPTION, ...CURRENCY_OPTIONS]

/**
 * Built on the server and sent with the page: the browser's own zone list can differ from the
 * worker's, and two lists would not hydrate as one.
 */
export function timeZoneOptions(current: string): readonly SelectOption[] {
  const names = timeZoneNames()
  return (names.includes(current) ? names : [current, ...names]).map((zone) => ({
    value: zone,
    label: zone.replaceAll('_', ' '),
  }))
}
