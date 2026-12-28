import { CURRENCY_CODES, timeZoneNames } from '@portfolio/shared'
import { phrase } from '../i18n/text'

export interface SelectOption {
  readonly value: string
  readonly label: string
  /** Whether the member wrote the label, which then stays as written in every language. */
  readonly own?: true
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

export const UNSET_OPTION: SelectOption = { value: '', label: phrase('Pick one') }

export const CURRENCY_CHOICES: readonly SelectOption[] = [UNSET_OPTION, ...CURRENCY_OPTIONS]

/** The current names of zones the runtime still lists under an older spelling. */
const RENAMED_ZONES: Readonly<Record<string, string>> = {
  'Africa/Asmera': 'Africa/Asmara',
  'America/Godthab': 'America/Nuuk',
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Europe/Kiev': 'Europe/Kyiv',
  'Pacific/Enderbury': 'Pacific/Kanton',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'Pacific/Truk': 'Pacific/Chuuk',
}

/**
 * Built on the server and sent with the page: the browser's own zone list can differ from the
 * worker's, and two lists would not hydrate as one.
 */
export function timeZoneOptions(current: string): readonly SelectOption[] {
  const options = timeZoneNames()
    .map((zone) => ({ value: zone, label: (RENAMED_ZONES[zone] ?? zone).replaceAll('_', ' ') }))
    .sort(
      (a, b) =>
        Number(b.value === 'UTC') - Number(a.value === 'UTC') || a.label.localeCompare(b.label),
    )

  return options.some((option) => option.value === current)
    ? options
    : [{ value: current, label: current }, ...options]
}
