import { Link, redirect } from 'react-router'
import { Colophon, Wordmark } from '../components/shell'
import { AccentLink, KICKER } from '../components/ui'
import { currentUser } from '../lib/cms.server'
import { cloudflareContext } from '../lib/context'
import { absoluteUrl, OG_IMAGE, ORGANIZATION_ID, publicPageMeta, SITE_NAME } from '../lib/seo'
import type { Route } from './+types/welcome'

const LEDE =
  'Portofoliu is a private record of what a household owns and owes: shares, property, gold, cash, and debts such as mortgages and loans. It keeps the research behind each holding. Every member keeps a separate ledger. You see your own records and no one else’s. Nothing is for sale. Connect an AI assistant such as Claude or ChatGPT, and it does the data entry when you ask.'

const TITLE = 'Portofoliu — a private ledger'

const DESCRIPTION =
  'A free, private record of net worth: shares, ETFs, Bucharest Stock Exchange stocks, gold, cash and debts, with the research behind them. Connects to Claude and ChatGPT.'

const WELCOME_GRAPH = {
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
      inLanguage: 'en',
      publisher: { '@id': ORGANIZATION_ID },
    },
    {
      '@type': 'SoftwareApplication',
      '@id': `${absoluteUrl('/welcome')}#app`,
      name: SITE_NAME,
      description: DESCRIPTION,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      url: absoluteUrl('/welcome'),
      image: OG_IMAGE.url,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      creator: { '@id': ORGANIZATION_ID },
      publisher: { '@id': ORGANIZATION_ID },
    },
  ],
} as const

const BANDS = [
  { label: 'Equities', width: '44%', color: 'var(--color-cat-1)' },
  { label: 'Property', width: '32%', color: 'var(--color-cat-4)' },
  { label: 'Gold', width: '14%', color: 'var(--color-cat-2)' },
  { label: 'Cash', width: '10%', color: 'var(--color-cat-6)' },
] as const

const PASSAGES = [
  {
    kicker: 'The ledger',
    body: 'Your ledger is your own, empty until you fill it. Prices refresh every 15 minutes from public sources, in the base currency you choose. A figure that no refresh has confirmed is marked stale. A holding that cannot be valued says so.',
  },
  {
    kicker: 'The research',
    body: 'A holding starts as a note: a thesis, a checklist, a value per share, and the margin between that value and today’s price. Notes belong to the member who wrote them. They are records of reasoning, not recommendations.',
  },
  {
    kicker: 'The assistant',
    body: 'Connect Claude, ChatGPT or any assistant that supports MCP to your membership, then tell it what you own and owe. It records holdings, debts, accounts, research notes and price alerts for you. It reads your ledger and no other. It cannot move money. End the connection in Settings at any time.',
    link: { to: '/assistants', label: 'How to connect an assistant' },
  },
  {
    kicker: 'The door',
    body: 'Anyone may join. Give an email address, then set a password from the link you receive. Your empty ledger is ready, and it is never a view into anyone else’s. Leaving is as simple. Settings downloads a copy of everything, and deleting the membership deletes it.',
  },
] as const

export function meta() {
  return [
    ...publicPageMeta({ path: '/welcome', title: TITLE, description: DESCRIPTION }),
    { 'script:ld+json': WELCOME_GRAPH },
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
    <div className="mt-12 sm:mt-14">
      <div
        aria-hidden={true}
        className="flex h-2.5 gap-px overflow-hidden rounded-full border border-hairline bg-paper"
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
              className="size-1.5 rounded-full"
              style={{ background: band.color }}
            />
            {band.label}
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function Welcome() {
  return (
    <main className="flex flex-1 flex-col">
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-6">
        <header className="flex items-center justify-between py-6">
          <Wordmark />
          <Link
            to="/login"
            className="text-sm text-ink-soft underline-offset-2 transition-colors hover:text-ink hover:underline"
          >
            Sign in
          </Link>
        </header>

        <section className="pt-16 pb-14 sm:pt-24 sm:pb-16">
          <p className={KICKER}>A private instrument</p>
          <h1 className="mt-2 font-display text-4xl font-medium leading-[1.06] tracking-tightest sm:text-5xl md:text-6xl">
            A ledger of one’s own.
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-ink-soft">{LEDE}</p>
          <AllocationStrip />
        </section>

        <section className="grid gap-10 border-t border-hairline py-12 sm:grid-cols-2 sm:gap-8 sm:py-14">
          {PASSAGES.map((passage) => (
            <div key={passage.kicker}>
              <h2 className={KICKER}>{passage.kicker}</h2>
              <p className="mt-2.5 text-sm leading-relaxed text-ink-soft">{passage.body}</p>
              {'link' in passage ? (
                <p className="mt-2.5 text-sm">
                  <AccentLink to={passage.link.to}>{passage.link.label}</AccentLink>
                </p>
              ) : null}
            </div>
          ))}
        </section>

        <section className="border-t border-hairline py-12">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <Link
              to="/login"
              className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent transition-all hover:opacity-90"
            >
              Sign in
            </Link>
            <span className="text-sm text-ink-soft">
              <AccentLink to="/signup">or sign up</AccentLink>
            </span>
          </div>
          <p className="mt-4 text-xs leading-relaxed text-ink-faint">
            Signing up sends one email, to the address you give, and nothing else.
          </p>
        </section>

        <footer className="mt-auto flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-t border-hairline py-6">
          <Colophon />
          <p className="text-xs text-ink-soft">Nothing here is advice — it is a record.</p>
        </footer>
      </div>
    </main>
  )
}
