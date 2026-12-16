import { Outlet } from 'react-router'
import { Shell } from '../components/shell'
import { cloudflareContext } from '../lib/context'
import { requireActiveUser } from '../lib/session.server'
import type { Route } from './+types/authed'

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const user = await requireActiveUser(env, request)
  return { email: user.email, role: user.role }
}

export default function Authed({ loaderData }: Route.ComponentProps) {
  return (
    <Shell email={loaderData.email} role={loaderData.role}>
      <Outlet />
    </Shell>
  )
}
