import { WEB_ORIGIN } from '@portfolio/shared'

const WEB_HOST = new URL(WEB_ORIGIN).host

export function BeforeDashboard() {
  return (
    <div className="pat-lede pat-lede--dashboard">
      <p className="pat-colophon">The record behind the app</p>
      <p>
        Roles and suspensions live under System · Users; prices and FX arrive on their own from the
        cron worker. To keep a ledger rather than administer one, use{' '}
        <a href={WEB_ORIGIN}>{WEB_HOST}</a>.
      </p>
    </div>
  )
}
