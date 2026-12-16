import { WEB_ORIGIN } from '@portfolio/shared'

const WEB_HOST = new URL(WEB_ORIGIN).host

export function BeforeLogin() {
  return (
    <div className="pat-lede">
      <h1 className="pat-display pat-lede__title">Admin</h1>
      <p>
        The side of Portofoliu that holds the schema, the user accounts and the shared market data —
        not a ledger itself. Only an owner gets in here.
      </p>
      <p>
        Day-to-day work — holdings, research, the calendar — happens in the app. If you came for
        your own records, sign in at <a href={WEB_ORIGIN}>{WEB_HOST}</a> instead.
      </p>
    </div>
  )
}
