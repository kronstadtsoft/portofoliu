// Template for self-hosting. Copy it over cloudflare.config.ts and replace every placeholder:
//   cp apps/web/cloudflare.example.config.ts apps/web/cloudflare.config.ts
// The live cloudflare.config.ts beside it is the hosted instance's config, kept for its tests.
// WEB_ORIGIN in packages/shared/src/types.ts must name the same host as `domains` below.
import { bindings, defineConfig } from 'cf/config'

export default defineConfig(({ mode }) => {
  const dev = mode === 'development'

  return {
    worker: {
      name: 'portfolio-web',
      compatibilityDate: '2026-07-31',
      compatibilityFlags: ['nodejs_compat'],
      entrypoint: './workers/app.ts',
      // A Workers Custom Domain on a zone in your Cloudflare account. Cloudflare creates the DNS
      // record and the certificate on the first deploy.
      domains: ['app.example.com'],
      // One origin only: the session cookie is `__Host-` prefixed and bound to the host above.
      workersDev: false,
      // Sampled because Workers Logs ingest request URLs, and a password-reset link carries its
      // token in the query string on the first request.
      observability: {
        enabled: true,
        headSamplingRate: 0.01,
        redactQueryString: true,
      },
      // Rate limit namespace ids are numbers you choose, unique within your account.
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
        // All data goes through the CMS worker; `PRICES` only asks the price engine to run.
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
