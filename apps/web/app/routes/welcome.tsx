import { useId } from 'react'
import { Link, redirect } from 'react-router'
import { LanguageLinks } from '../components/language-links'
import { Colophon, REPOSITORY_URL, SkipLink, Wordmark } from '../components/shell'
import { ProductShowcase } from '../components/showcase'
import { AccentLink, ButtonLink, KICKER } from '../components/ui'
import { LANGUAGES } from '../i18n/language'
import { phrase, said, t } from '../i18n/text'
import { CLAUDE_DIRECTORY_URL } from '../lib/assistant'
import { categoryColor, ILLUSTRATIVE_STRIP } from '../lib/categories'
import { currentUser } from '../lib/cms.server'
import { cloudflareContext } from '../lib/context'
import { absoluteUrl, OG_IMAGE, ORGANIZATION_ID, publicPageMeta, SITE_NAME } from '../lib/seo'
import type { Route } from './+types/welcome'

const LEDE = phrase(
  'Portofoliu keeps one record of what you own and owe: shares and funds, property, gold, cash, and debts such as a mortgage. It values them in the currency you choose and keeps the research behind each holding. It is free, and no other member can see your ledger.',
)

const TITLE = phrase('Portofoliu — a free, private ledger of what you own and owe')

const DESCRIPTION = phrase(
  'Record what you own and owe in one private ledger: shares, ETFs, Bucharest-listed stocks, property, gold, cash and loans. Free. Works with Claude and ChatGPT.',
)

const REASSURANCE = phrase(
  'Signing up sends you one email: the link to set your password. There is no newsletter.',
)

const welcomeGraph = () => ({
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': ORGANIZATION_ID,
      name: 'Kronstadtsoft',
      legalName: 'Kronstadt Family Invest S.R.L.',
      url: 'https://kronstadtsoft.ro/',
    },
    {
      '@type': 'WebSite',
      '@id': `${absoluteUrl('/')}#website`,
      name: SITE_NAME,
      url: absoluteUrl('/'),
      inLanguage: LANGUAGES,
      publisher: { '@id': ORGANIZATION_ID },
    },
    {
      '@type': 'SoftwareApplication',
      '@id': `${absoluteUrl('/welcome')}#app`,
      name: SITE_NAME,
      description: said(DESCRIPTION),
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      url: absoluteUrl('/welcome'),
      image: OG_IMAGE.url,
      license: 'https://opensource.org/license/mit',
      sameAs: [
        REPOSITORY_URL,
        CLAUDE_DIRECTORY_URL,
        'https://registry.modelcontextprotocol.io/v0.1/servers/app.portofoliu%2Fportofoliu/versions/latest',
      ],
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      creator: { '@id': ORGANIZATION_ID },
      publisher: { '@id': ORGANIZATION_ID },
    },
  ],
})

const BANDS = ILLUSTRATIVE_STRIP.map((band) => ({
  label: band.label,
  width: `${band.share}%`,
  color: categoryColor(band.token),
}))

const PASSAGES = [
  {
    kicker: phrase('What it records'),
    body: phrase(
      'Shares, ETFs and funds, Bucharest-listed stocks, bonds, crypto and gold, in 14 currencies. Listed prices refresh every 15 minutes from public sources. Property, cash and debts you value by hand. A figure no refresh has confirmed is marked stale, and a holding that cannot be valued says why.',
    ),
  },
  {
    kicker: phrase('Research notes'),
    body: phrase(
      'Before you buy, write a note: a thesis, a checklist, a value per share, and the margin between that value and today’s price. Notes record your reasoning. They are not recommendations.',
    ),
  },
  {
    kicker: phrase('Claude and ChatGPT'),
    body: phrase(
      'Connect Claude, ChatGPT or another assistant that supports MCP, then tell it what you own and owe. It records holdings, debts, accounts, research notes, calendar events and price alerts for you. It reads your ledger and no other, and it cannot move money. Disconnect it in Settings at any time.',
    ),
    link: { to: '/assistants', label: phrase('How to connect an assistant') },
  },
  {
    kicker: phrase('Joining and leaving'),
    body: phrase(
      'Anyone 18 or older can join with an email address and password. No broker logins, no ads and no third-party analytics: your records are stored in the EU, and the source code is MIT open source. To leave, download a copy of everything in Settings, then delete your membership there.',
    ),
    externalLink: { href: REPOSITORY_URL, label: phrase('View the source on GitHub') },
  },
] as const

export function meta() {
  return [
    ...publicPageMeta({ path: '/welcome', title: said(TITLE), description: said(DESCRIPTION) }),
    { 'script:ld+json': welcomeGraph() },
  ]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const user = await currentUser(env, request).catch(() => null)
  if (user !== null && user.status === 'active') {
    throw redirect('/')
  }
  return null
}

function AllocationStrip() {
  return (
    <div className="mt-10">
      <div
        aria-hidden={true}
        className="flex h-2.5 gap-px overflow-hidden rounded-full border border-hairline bg-paper forced-color-adjust-none"
      >
        {BANDS.map((band) => (
          <div
            key={band.label}
            className="h-full"
            style={{ width: band.width, background: band.color }}
          />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
        {BANDS.map((band) => (
          <li
            key={band.label}
            className="inline-flex items-center gap-1.5 font-mono text-[11px] text-ink-faint"
          >
            <span
              aria-hidden={true}
              className="size-1.5 rounded-full forced-color-adjust-none"
              style={{ background: band.color }}
            />
            {said(band.label)}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Doors() {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <ButtonLink to="/signup">{t('Sign up free')}</ButtonLink>
        <ButtonLink to="/login" variant="quiet">
          {t('Sign in')}
        </ButtonLink>
      </div>
      <p className="mt-4 text-sm">
        <AccentLink to="/sample">{t('Look around a sample portfolio first')}</AccentLink>
      </p>
      <p className="mt-3 text-xs leading-relaxed text-ink-faint">{said(REASSURANCE)}</p>
    </div>
  )
}

const COLUMN = 'mx-auto w-full max-w-2xl px-6'

const WIDE = 'mx-auto w-full max-w-5xl px-4 sm:px-6'

export default function Welcome() {
  const mainId = useId()
  return (
    <>
      <SkipLink target={mainId} />
      <header className={`${COLUMN} flex items-center justify-between py-6`}>
        <Wordmark />
        <div className="flex items-center gap-x-6">
          <LanguageLinks />
          <Link
            to="/login"
            className="text-sm text-ink-soft underline-offset-2 transition-colors hover:text-ink hover:underline"
          >
            {t('Sign in')}
          </Link>
        </div>
      </header>

      <main id={mainId} tabIndex={-1} className="flex-1 focus:outline-none">
        <section className={`${COLUMN} pt-10 pb-12 sm:pt-20 sm:pb-14`}>
          <p className={KICKER}>
            {t('Private · Free · Open source · Works with Claude and ChatGPT')}
          </p>
          <h1 className="mt-2 font-display text-4xl font-medium leading-[1.06] tracking-tightest sm:text-5xl md:text-6xl">
            {t('A ledger of one’s own.')}
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-ink-soft">{said(LEDE)}</p>
          <div className="mt-8">
            <Doors />
          </div>
          <AllocationStrip />
        </section>

        <section aria-label={t('What a ledger looks like')} className={`${WIDE} pb-12 sm:pb-16`}>
          <ProductShowcase />
        </section>

        <section className={`${COLUMN}`}>
          <div className="grid gap-10 border-t border-hairline py-12 sm:grid-cols-2 sm:gap-8 sm:py-14">
            {PASSAGES.map((passage) => (
              <div key={passage.kicker}>
                <h2 className={KICKER}>{said(passage.kicker)}</h2>
                <p className="mt-2.5 text-sm leading-relaxed text-ink-soft">{said(passage.body)}</p>
                {'link' in passage ? (
                  <p className="mt-2.5 text-sm">
                    <AccentLink to={passage.link.to}>{said(passage.link.label)}</AccentLink>
                  </p>
                ) : null}
                {'externalLink' in passage ? (
                  <p className="mt-2.5 text-sm">
                    <AccentLink href={passage.externalLink.href} external={true}>
                      {said(passage.externalLink.label)}
                    </AccentLink>
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </section>

        <section aria-label={t('Join')} className={`${COLUMN}`}>
          <div className="border-t border-hairline py-12">
            <Doors />
          </div>
        </section>
      </main>

      {/* The page's contentinfo is the studio credit the root layout renders below this. */}
      <div className={COLUMN}>
        <div className="border-t border-hairline py-6">
          <Colophon />
        </div>
      </div>
    </>
  )
}
