// Template for self-hosting. Copy it over cloudflare.config.ts and replace every placeholder:
//   cp apps/web/cloudflare.example.config.ts apps/web/cloudflare.config.ts
// The live cloudflare.config.ts beside it is the hosted instance's config, kept for its tests.
// WEB_ORIGIN in packages/shared/src/types.ts must name the same host as `domains` below.
import { bindings, defineConfig } from 'cf/config'

export default defineConfig({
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
      // All data goes through the CMS worker; `PRICES` only asks the price engine to run.
      CMS: bindings.worker({ worker: 'portfolio-cms' }),
      PRICES: bindings.worker({ worker: 'portfolio-prices' }),
    },
  },
})
