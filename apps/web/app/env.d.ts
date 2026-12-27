declare global {
  interface Env {
    readonly DEPLOYED_COMMIT?: string
    readonly OPENAI_APPS_CHALLENGE?: string
    readonly SIGNUP_SECRET?: string
    readonly MCP_CONSENT_REQUEST_SECRET?: string
    readonly MCP_GRANT_SIGNING_KEY?: string
    readonly CMS_DEV_URL?: string
    readonly DEV_FAKE_USER?: string
    readonly REFRESH_TOKEN?: string
    readonly PRICES_DEV_URL?: string
    readonly PUSH_PLATFORMS?: string
    readonly DEV_LOGIN_EMAIL?: string
    readonly DEV_LOGIN_PASSWORD?: string
    readonly TURNSTILE_SITE_KEY?: string
    readonly TURNSTILE_SECRET?: string
    readonly TURNSTILE_HOSTNAMES?: string
    readonly GOOGLE_CLIENT_ID?: string
    readonly GOOGLE_CLIENT_SECRET?: string
    readonly APPLE_SERVICES_ID?: string
    readonly APPLE_IOS_BUNDLE_ID?: string
    readonly APPLE_TEAM_ID?: string
    readonly APPLE_KEY_ID?: string
    readonly APPLE_PRIVATE_KEY?: string
  }
}

export {}
