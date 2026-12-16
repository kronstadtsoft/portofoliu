import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider'

declare global {
  interface Env {
    readonly DEPLOYED_COMMIT?: string
    readonly OPENAI_APPS_CHALLENGE?: string
    readonly MCP_FRONT_DOOR_SECRET?: string
    readonly MCP_CONSENT_REQUEST_SECRET?: string
    readonly MCP_GRANT_PUBLIC_KEY?: string
    readonly OAUTH_PROVIDER: OAuthHelpers
  }
}
