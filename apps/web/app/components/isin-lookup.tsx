import { counted, t } from '../i18n/text'
import {
  type AskedIsins,
  askedValue,
  FIND_SYMBOLS,
  ISIN_ASKED,
  type IsinLookup,
  onlyListing,
} from '../lib/isin-lookup'
import { Button, Notice, useBusy } from './ui'

/** What is known of the symbol of one row: the listing just found, or why there is none yet. */
export function ListingNote({
  lookup,
  asked,
  isin,
  symbol,
}: {
  lookup: IsinLookup | null
  asked: AskedIsins
  isin: string | null
  symbol: string
}) {
  const only = onlyListing(lookup, isin)
  if (only !== null) {
    return only.symbol === symbol ? (
      <p className="mt-1 text-xs text-ink-soft">
        {t('Found: {listing}', {
          listing: [only.name, only.exchange].filter(Boolean).join(', '),
        })}
      </p>
    ) : null
  }
  const symbols = asked.get(isin ?? '')
  return symbols === undefined || symbol !== '' ? null : (
    <p className="mt-1 text-xs text-flag-ink">
      {symbols.length === 0
        ? t('No listing found for this ISIN. Type the symbol.')
        : t('Several listings: {symbols}. Type the one you hold.', { symbols: symbols.join(', ') })}
    </p>
  )
}

function leftText(stopped: IsinLookup['stopped'], count: string): string {
  switch (stopped) {
    case 'reread':
      return t(
        'The rows are read from other columns now. Check them, then press “Find symbols by ISIN” again.',
      )
    case 'unavailable':
      return t('Yahoo Finance did not answer for {count}. Try again, or type them yourself.', {
        count,
      })
    default:
      return t('Still to look up: {count}. Wait a minute and press the button again.', { count })
  }
}

/** Above the rows: how far the last press came. */
export function LookupNotice({ lookup }: { lookup: IsinLookup | null }) {
  if (lookup === null) {
    return null
  }
  const { listings, left, stopped } = lookup
  const found = [...listings.keys()].filter((isin) => onlyListing(lookup, isin) !== null).length
  return (
    <div role="status">
      <Notice tone={stopped === null ? 'quiet' : 'warn'}>
        {found > 0
          ? t('Symbols found: {found}. Check that each one is the listing you hold.', { found })
          : stopped === null
            ? t('No new symbol was found.')
            : null}{' '}
        {left === 0 ? null : leftText(stopped, counted(left, 'ISIN', 'ISINs'))}
      </Notice>
    </div>
  )
}

/**
 * Keep it after another submit button: the first one of a form is what Enter presses, and these
 * codes leave the app only when the member asks for it.
 */
export function FindSymbolsButton({
  asked,
  toFind,
}: {
  asked: AskedIsins
  toFind: readonly string[]
}) {
  const busy = useBusy()
  return (
    <>
      {[...asked].map((entry) => (
        <input key={entry[0]} type="hidden" name={ISIN_ASKED} value={askedValue(entry)} />
      ))}
      {toFind.length === 0 ? null : (
        <Button variant="quiet" name="intent" value={FIND_SYMBOLS} disabled={busy}>
          {t('Find symbols by ISIN')}
        </Button>
      )}
    </>
  )
}
