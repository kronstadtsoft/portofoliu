import { WEB_ORIGIN } from '@portfolio/shared'

const WEB_HOST = new URL(WEB_ORIGIN).host

export default function HomePage() {
  return (
    <div className="home">
      <p className="wordmark">
        Portofoliu<span>.</span>
      </p>
      <p className="kicker">The record behind the app</p>
      <h1>The service entrance.</h1>
      <p className="lede">
        This origin holds the database and the API — the user accounts and the shared market data.
        Keeping a ledger happens in the app; the admin panel here is for owners.
      </p>
      <div className="actions">
        <a className="admin" href="/admin">
          Admin panel
        </a>
        <a className="away" href={WEB_ORIGIN}>
          Go to {WEB_HOST} ↗
        </a>
      </div>
      <p className="colophon">Private · Est. 2026</p>
    </div>
  )
}
