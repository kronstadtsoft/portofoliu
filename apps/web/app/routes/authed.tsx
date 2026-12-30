import { Outlet } from 'react-router'
import { AmountsProvider } from '../components/amounts'
import { Shell } from '../components/shell'
import { cloudflareContext } from '../lib/context'
import { hidesAmounts } from '../lib/cookies.server'
import { provideMemberSettings } from '../lib/member-settings.server'
import { refuseSampleWrites, SAMPLE_VIEWER, showsSample } from '../lib/sample/session.server'
import { requireActiveUser } from '../lib/session.server'
import type { Route } from './+types/authed'

export const middleware: Route.MiddlewareFunction[] = [refuseSampleWrites, provideMemberSettings]

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const sample = showsSample(request)
  const { email, role } = sample ? SAMPLE_VIEWER : await requireActiveUser(env, request)
  return { email, role, sample, hidesAmounts: hidesAmounts(request) }
}

export default function Authed({ loaderData }: Route.ComponentProps) {
  return (
    <AmountsProvider initiallyHidden={loaderData.hidesAmounts}>
      <Shell email={loaderData.email} role={loaderData.role} sample={loaderData.sample}>
        <Outlet />
      </Shell>
    </AmountsProvider>
  )
}
