import { createContext, type MiddlewareFunction, type RouterContextProvider } from 'react-router'
import { getSettings, type SettingsDoc } from './cms-docs.server'
import { cmsReader } from './cms-read.server'
import { cloudflareContext } from './context'

const memberSettingsContext = createContext<() => Promise<SettingsDoc>>()

/** Lets the loaders of one request share a single read of the member's settings, on demand. */
export const provideMemberSettings: MiddlewareFunction<Response> = ({ request, context }) => {
  const { env } = context.get(cloudflareContext)
  let read: Promise<SettingsDoc> | undefined
  context.set(memberSettingsContext, () => {
    read ??= getSettings(cmsReader(env, request))
    return read
  })
}

export async function memberTimeZone(context: Readonly<RouterContextProvider>): Promise<string> {
  return (await context.get(memberSettingsContext)()).timeZone
}
