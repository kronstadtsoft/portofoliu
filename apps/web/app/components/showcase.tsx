import { MCP_URL } from '@portfolio/shared'
import { type KeyboardEvent, useId, useState } from 'react'
import { currentLanguage } from '../i18n/language'
import { phrase, rich, said, t } from '../i18n/text'
import { CLAUDE_DIRECTORY_LABEL, CLAUDE_DIRECTORY_URL } from '../lib/assistant'
import { currentTheme } from '../lib/theme'
import { AccentLink, KICKER, Money } from './ui'

export type ShowcaseTabId = 'net-worth' | 'holdings' | 'research' | 'claude'

/** Made by `scripts/build-showcase.ts`, named by screen, language and theme. */
const PICTURES = import.meta.glob<string>('../assets/showcase/*.webp', {
  query: '?url',
  import: 'default',
  eager: true,
})

const pictureOf = (screen: string, variant: string): string =>
  PICTURES[`../assets/showcase/${screen}-${currentLanguage()}-${variant}.webp`] ?? ''

interface ScreenTab {
  readonly id: Exclude<ShowcaseTabId, 'claude'>
  readonly label: string
  readonly caption: string
  readonly alt: string
  readonly picture: 'dashboard' | 'holdings' | 'research'
  readonly desktopWidth: number
  readonly desktopHeight: number
  readonly mobileWidth: number
  readonly mobileHeight: number
}

const SCREEN_TABS: readonly ScreenTab[] = [
  {
    id: 'net-worth',
    label: phrase('Net worth'),
    caption: phrase(
      'Total net worth in your base currency, gross assets vs debt, category breakdown, and a daily trend series.',
    ),
    alt: phrase(
      'Portofoliu Net worth screen of a sample portfolio, with the total, the day’s move, what is owed, and the split by category.',
    ),
    picture: 'dashboard',
    desktopWidth: 1600,
    desktopHeight: 1075,
    mobileWidth: 780,
    mobileHeight: 1840,
  },
  {
    id: 'holdings',
    label: phrase('Holdings'),
    caption: phrase(
      'Multi-broker and multi-currency positions grouped by account or category, including global ETFs, US/EU stocks and BVB (.RO) tickers.',
    ),
    alt: phrase(
      'Portofoliu Holdings screen of a sample portfolio, grouped by account, with the value and the weight of each holding.',
    ),
    picture: 'holdings',
    desktopWidth: 1600,
    desktopHeight: 1075,
    mobileWidth: 780,
    mobileHeight: 1440,
  },
  {
    id: 'research',
    label: phrase('Research'),
    caption: phrase(
      'Keep your thesis, DCF or multiples estimate, margin of safety, Bear/Base/Bull scenarios, buy zone, and price alerts beside each position.',
    ),
    alt: phrase(
      'Portofoliu Research note for Northwind Rail, an invented company, with its margin of safety, its expected return and its buy zone.',
    ),
    picture: 'research',
    desktopWidth: 1600,
    desktopHeight: 1175,
    mobileWidth: 780,
    mobileHeight: 1760,
  },
]

const CLAUDE_TAB = {
  id: 'claude' as const,
  label: phrase('With Claude'),
  caption: phrase(
    'Connect Claude, ChatGPT or any MCP client over OAuth 2.1 with read-only or read-write consent. It never moves money.',
  ),
}

const ALL_TABS: readonly { readonly id: ShowcaseTabId; readonly label: string }[] = [
  ...SCREEN_TABS.map(({ id, label }) => ({ id, label })),
  { id: CLAUDE_TAB.id, label: CLAUDE_TAB.label },
]

const DEMO_BUY_ZONES = [
  {
    symbol: 'NWR',
    price: 64.8,
    target: 88,
    currency: 'EUR',
    zone: phrase('In zone · 52-66'),
    inZone: true,
  },
  {
    symbol: 'MDW',
    price: 20.9,
    target: 24,
    currency: 'EUR',
    zone: phrase('Above · 15-19'),
    inZone: false,
  },
  {
    symbol: 'HRBR',
    price: 214.5,
    target: 205,
    currency: 'USD',
    zone: phrase('Above · 130-160'),
    inZone: false,
  },
] as const

/** The pictures in the colours that the visitor chose, or else in those of the device. */
function ScreenPreview({ tab }: { tab: ScreenTab }) {
  const theme = currentTheme()
  const mobile = { type: 'image/webp', width: tab.mobileWidth, height: tab.mobileHeight }
  const desktop = { type: 'image/webp', width: tab.desktopWidth, height: tab.desktopHeight }
  const plain = theme === 'dark' ? 'dark' : 'light'
  const followsDevice = theme === 'system'
  return (
    <picture>
      {followsDevice ? (
        <source
          media="(max-width: 639px) and (prefers-color-scheme: dark)"
          srcSet={pictureOf(tab.picture, 'dark-mobile')}
          {...mobile}
        />
      ) : null}
      <source
        media="(max-width: 639px)"
        srcSet={pictureOf(tab.picture, `${plain}-mobile`)}
        {...mobile}
      />
      {followsDevice ? (
        <source
          media="(prefers-color-scheme: dark)"
          srcSet={pictureOf(tab.picture, 'dark')}
          {...desktop}
        />
      ) : null}
      <img
        src={pictureOf(tab.picture, plain)}
        alt={said(tab.alt)}
        width={tab.desktopWidth}
        height={tab.desktopHeight}
        decoding="async"
        fetchPriority={tab.id === 'net-worth' ? 'high' : 'auto'}
        className="block h-auto w-full"
      />
    </picture>
  )
}

function ClaudePreview() {
  return (
    <div className="bg-surface px-5 py-6 sm:px-8 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-4">
        <p className="text-xs font-medium text-ink-soft">
          {t('Claude · Portofoliu connector (read-only scope)')}
        </p>
        <code className="rounded border border-hairline bg-paper px-2.5 py-1 font-mono text-[11px] text-ink-faint">
          {MCP_URL.replace('https://', '')}
        </code>
      </div>

      <div className="mt-5 space-y-5">
        <div className="ml-auto max-w-xl rounded-lg border border-hairline bg-paper px-4 py-3 text-sm leading-relaxed text-ink">
          {t(
            'What is my net worth in EUR after debt, and are any of my researched stocks in their buy zone?',
          )}
        </div>

        <div className="inline-flex max-w-full items-baseline gap-2 rounded-md border border-hairline bg-paper px-3 py-1.5 font-mono text-xs text-ink-soft">
          <span className="shrink-0 font-semibold text-accent" aria-hidden="true">
            ✓
          </span>
          <span>{t('Called portfolio_summary · list_research')}</span>
        </div>

        <div className="space-y-4 text-sm leading-relaxed text-ink">
          <p>
            {rich(
              'Your net worth is <b>200,785 EUR</b> (<span>275,285 EUR</span> gross assets minus the <span2>74,500 EUR</span2> you owe). All 8 holdings are valued. One value is old: the apartment’s, last confirmed on 16 May.',
              {
                b: (inner) => <strong className="tnum font-mono font-medium">{inner}</strong>,
                span: (inner) => <span className="tnum font-mono">{inner}</span>,
                span2: (inner) => <span className="tnum font-mono">{inner}</span>,
              },
            )}
          </p>

          <div className="overflow-x-auto rounded-md border border-hairline bg-paper">
            <table className="w-full border-collapse text-left font-mono text-xs">
              <thead>
                <tr className="border-b border-hairline text-[10px] uppercase tracking-[0.14em] text-ink-faint">
                  <th className="px-2.5 py-2.5 font-medium sm:px-3.5">{t('Symbol')}</th>
                  <th className="px-2.5 py-2.5 font-medium sm:px-3.5">{t('Price')}</th>
                  <th className="px-3.5 py-2.5 font-medium max-sm:hidden">{t('Target')}</th>
                  <th className="px-2.5 py-2.5 text-right font-medium sm:px-3.5">
                    {t('Buy zone')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {DEMO_BUY_ZONES.map((row) => (
                  <tr key={row.symbol}>
                    <td className="px-2.5 py-2.5 font-medium text-ink sm:px-3.5">{row.symbol}</td>
                    <td className="tnum px-2.5 py-2.5 text-ink-soft sm:px-3.5">
                      <Money amount={row.price} currency={row.currency} market={true} />
                    </td>
                    <td className="tnum px-3.5 py-2.5 text-ink-soft max-sm:hidden">
                      <Money amount={row.target} currency={row.currency} market={true} />
                    </td>
                    <td className="px-2.5 py-2.5 text-right sm:px-3.5">
                      {row.inZone ? (
                        <span className="inline-block whitespace-nowrap rounded-full bg-accent-wash px-2 py-0.5 text-[11px] font-medium text-accent sm:px-2.5">
                          {said(row.zone)}
                        </span>
                      ) : (
                        <span className="whitespace-nowrap text-ink-faint">{said(row.zone)}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-ink-soft">
            {rich(
              '<b>Northwind Rail</b> (26.4% margin of safety) is inside your saved buy zone. <b2>Meadow Foods</b2> is 10.0% above the upper edge of its zone, and Harbor Software is 34.1% above.',
              {
                b: (inner) => <strong className="font-medium text-ink">{inner}</strong>,
                b2: (inner) => <strong className="font-medium text-ink">{inner}</strong>,
              },
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-hairline pt-4 text-sm">
          <AccentLink href={CLAUDE_DIRECTORY_URL} external={true}>
            {said(CLAUDE_DIRECTORY_LABEL)}
          </AccentLink>
          <AccentLink to="/assistants">{t('ChatGPT, Claude Code and Cursor setup')}</AccentLink>
        </div>
      </div>
    </div>
  )
}

export function ProductShowcase() {
  const [active, setActive] = useState<ShowcaseTabId>('net-worth')
  const baseId = useId()

  const activeScreen = SCREEN_TABS.find((tab) => tab.id === active)
  const activeCaption = activeScreen?.caption ?? CLAUDE_TAB.caption

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex = -1
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % ALL_TABS.length
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + ALL_TABS.length) % ALL_TABS.length
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = ALL_TABS.length - 1
    }
    if (nextIndex === -1) {
      return
    }
    event.preventDefault()
    const nextTab = ALL_TABS[nextIndex]
    if (nextTab === undefined) {
      return
    }
    setActive(nextTab.id)
    const button = document.getElementById(`${baseId}-tab-${nextTab.id}`)
    button?.focus()
  }

  return (
    <figure aria-labelledby={`${baseId}-caption`}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p className={KICKER}>{t('Inside the ledger · invented demo figures')}</p>
        <div
          role="tablist"
          aria-label={t('Product screens')}
          className="flex flex-wrap items-center gap-0.5 rounded-lg border border-hairline bg-surface p-1 sm:gap-1"
        >
          {ALL_TABS.map((tab, index) => {
            const selected = active === tab.id
            return (
              <button
                key={tab.id}
                id={`${baseId}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`${baseId}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActive(tab.id)}
                onKeyDown={(event) => handleKeyDown(event, index)}
                className={`rounded-md px-2.5 py-1.5 text-[13px] transition-colors sm:px-3 sm:text-sm ${
                  selected
                    ? 'bg-accent-wash font-medium text-accent'
                    : 'text-ink-soft hover:bg-accent-wash/60 hover:text-ink'
                }`}
              >
                {said(tab.label)}
              </button>
            )
          })}
        </div>
      </div>

      <div
        id={`${baseId}-panel`}
        role="tabpanel"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: WAI-ARIA tabpanel with non-focusable image content stays reachable by keyboard
        tabIndex={0}
        aria-labelledby={`${baseId}-tab-${active}`}
        className="mt-4 overflow-hidden rounded-lg border border-hairline bg-surface shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {activeScreen === undefined ? <ClaudePreview /> : <ScreenPreview tab={activeScreen} />}
      </div>

      <figcaption
        id={`${baseId}-caption`}
        className="mt-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-xs leading-relaxed text-ink-faint"
      >
        <span>{said(activeCaption)}</span>
        <span>{t('Every member’s ledger starts empty. Demo figures are invented.')}</span>
      </figcaption>
    </figure>
  )
}
