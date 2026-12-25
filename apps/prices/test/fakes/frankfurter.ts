import { MS_PER_DAY, utcDay } from '@portfolio/shared'

const SIX_YEARS_OF_DAYS = 2200

/** What Frankfurter answers for a range of years: the same rates each day, up to `last`. */
export const yearsOfRates = (rates: Readonly<Record<string, number>>, last = Date.now()) => ({
  rates: Object.fromEntries(
    Array.from({ length: SIX_YEARS_OF_DAYS }, (_, back) => [
      utcDay(last - back * MS_PER_DAY),
      rates,
    ]),
  ),
})
