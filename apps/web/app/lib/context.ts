import { createContext } from 'react-router'

export interface CloudflareBindings {
  readonly env: Env
  readonly ctx: ExecutionContext
}

export const cloudflareContext = createContext<CloudflareBindings>()
