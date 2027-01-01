import { bindings, defineConfig } from 'cf/config'

export default defineConfig(({ mode }) => {
  const dev = mode === 'development'

  return {
    worker: {
      name: 'portfolio-web',
      compatibilityDate: '2026-07-31',
      compatibilityFlags: ['nodejs_compat'],
      entrypoint: './workers/app.ts',
      // Workers Custom Domain on the `portofoliu.app` zone — the apex, so the app's own name
      // is its address. Cloudflare creates the proxied DNS record and the certificate on first
      // deploy. `WEB_ORIGIN` in packages/shared mirrors this host, as does the Turnstile
      // widget's domain allowlist (see apps/web/README.md).
      domains: ['portofoliu.app'],
      // One origin only: the session cookie is `__Host-` prefixed and therefore bound to whichever
      // host issued it, and a second entrance would quietly mint sessions on `*.workers.dev` — a
      // public suffix. `portfolio-web.<subdomain>.workers.dev` answers 404.
      workersDev: false,
      // The URLs that carry a secret, `/reset-password?token=…` from the emailed link and
      // `/feed.ics?key=…` for calendar apps, carry it in the query string, which
      // `redactQueryString` removes.
      observability: {
        enabled: true,
        // Every line the worker writes is kept. The record Cloudflare adds per request is not: it
        // holds the visitor's network address, which the privacy notice says is not kept.
        logs: { enabled: true, invocationLogs: false },
        redactQueryString: true,
        issues: { enabled: true },
      },
      // Rate limits on the anonymous auth actions and the export. The platform binding only
      // supports a 10s or a 60s window, so an hourly cap is not expressible here — see
      // "Rate limiting" in README.md for what that does and does not buy.
      env: {
        SIGNUP_LIMITER: bindings.rateLimit({
          namespace: '1001',
          simple: { limit: 2, period: 60 },
        }),
        RECOVERY_LIMITER: bindings.rateLimit({
          namespace: '1002',
          simple: { limit: 3, period: 60 },
        }),
        LOGIN_LIMITER: bindings.rateLimit({
          namespace: '1003',
          simple: { limit: 8, period: 60 },
        }),
        // Keyed by a hash of the address typed into the sign-in form. Above it the form asks for
        // the human check instead of refusing, so nobody can keep another person from signing in.
        LOGIN_ACCOUNT_LIMITER: bindings.rateLimit({
          namespace: '1006',
          simple: { limit: 10, period: 60 },
        }),
        SIGNUP_ALL_LIMITER: bindings.rateLimit({
          namespace: '1005',
          simple: { limit: 10, period: 60 },
        }),
        EXPORT_LIMITER: bindings.rateLimit({
          namespace: '1004',
          simple: { limit: 2, period: 60 },
        }),
        REFRESH_LIMITER: bindings.rateLimit({
          namespace: '1007',
          simple: { limit: 2, period: 60 },
        }),
        SEARCH_LIMITER: bindings.rateLimit({
          namespace: '1008',
          simple: { limit: 20, period: 60 },
        }),
        // `web` reads all data through the CMS worker; it holds no direct D1/R2 bindings.
        // `PRICES` is write-side only: the dashboard's refresh button asks the prices worker
        // to run, it never reads from it.
        CMS: bindings.worker({ worker: 'portfolio-cms' }),
        PRICES: bindings.worker({ worker: 'portfolio-prices' }),
        // Local dev and Playwright E2E bindings supplied via `.dev.vars`. Declared only in
        // development so production `cf deploy` does not add them to `secrets.required`.
        CMS_DEV_URL: dev ? bindings.secret() : false,
        MCP_DEV_URL: dev ? bindings.secret() : false,
        PRICES_DEV_URL: dev ? bindings.secret() : false,
        MCP_CONSENT_REQUEST_SECRET: dev ? bindings.secret() : false,
        MCP_GRANT_SIGNING_KEY: dev ? bindings.secret() : false,
        SIGNUP_SECRET: dev ? bindings.secret() : false,
        DEV_LOGIN_EMAIL: dev ? bindings.secret() : false,
        DEV_LOGIN_PASSWORD: dev ? bindings.secret() : false,
        DEV_FAKE_USER: dev ? bindings.secret() : false,
        REFRESH_TOKEN: dev ? bindings.secret() : false,
        TURNSTILE_SITE_KEY: dev ? bindings.secret() : false,
        TURNSTILE_SECRET: dev ? bindings.secret() : false,
        TURNSTILE_HOSTNAMES: dev ? bindings.secret() : false,
        GOOGLE_CLIENT_ID: dev ? bindings.secret() : false,
        GOOGLE_CLIENT_SECRET: dev ? bindings.secret() : false,
        APPLE_SERVICES_ID: dev ? bindings.secret() : false,
        APPLE_IOS_BUNDLE_ID: dev ? bindings.secret() : false,
        APPLE_TEAM_ID: dev ? bindings.secret() : false,
        APPLE_KEY_ID: dev ? bindings.secret() : false,
        APPLE_PRIVATE_KEY: dev ? bindings.secret() : false,
        OPENAI_APPS_CHALLENGE: dev ? bindings.secret() : false,
      },
    },
  }
})
