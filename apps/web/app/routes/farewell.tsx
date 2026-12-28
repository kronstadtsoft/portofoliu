import { AuthErrorBoundary, AuthOutcome } from '../components/auth-layout'
import { AccentLink } from '../components/ui'
import { said, t } from '../i18n/text'
import { FAREWELL_NOTE } from '../lib/settings-fields'

export function meta() {
  return [{ title: t('Membership deleted — Portofoliu') }]
}

export default function Farewell() {
  return (
    <AuthOutcome
      title={t('The membership is gone')}
      lede={t('It was deleted, along with everything it held.')}
      note={said(FAREWELL_NOTE)}
      footer={<AccentLink to="/welcome">{t('Back to the front page')}</AccentLink>}
    />
  )
}

export const ErrorBoundary = AuthErrorBoundary
