import { AuthErrorBoundary, AuthOutcome } from '../components/auth-layout'
import { AccentLink } from '../components/ui'
import { FAREWELL_NOTE } from '../lib/settings-fields'

export function meta() {
  return [{ title: 'Membership deleted — Portofoliu' }]
}

export default function Farewell() {
  return (
    <AuthOutcome
      title="The membership is gone"
      lede="It was deleted, along with everything it held."
      note={FAREWELL_NOTE}
      footer={<AccentLink to="/welcome">Back to the front page</AccentLink>}
    />
  )
}

export const ErrorBoundary = AuthErrorBoundary
