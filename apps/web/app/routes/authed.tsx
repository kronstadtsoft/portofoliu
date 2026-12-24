import { Outlet } from 'react-router'
import { AmountsProvider } from '../components/amounts'
import { Shell } from '../components/shell'
import { cloudflareContext } from '../lib/context'
import { hidesAmounts } from '../lib/cookies.server'
import { provideMemberSettings } from '../lib/member-settings.server'
import { requireActiveUser } from '../lib/session.server'
import type { Route } from './+types/authed'

export const middleware: Route.MiddlewareFunction[] = [provideMemberSettings]

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const user = await requireActiveUser(env, request)
  return { email: user.email, role: user.role, hidesAmounts: hidesAmounts(request) }
}

export default function Authed({ loaderData }: Route.ComponentProps) {
  return (
    <AmountsProvider initiallyHidden={loaderData.hidesAmounts}>
      <Shell email={loaderData.email} role={loaderData.role}>
        <Outlet />
      </Shell>
    </AmountsProvider>
  )
}
