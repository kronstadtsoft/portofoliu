import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare'
import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'

// Without this the *synchronous* `getCloudflareContext()` throws under `next dev`, and
// every caller of it fails open, so nothing complains. Guarded rather than called flat:
// `next build` loads this file too, and a second miniflare instance over the same D1
// file is the SQLITE_BUSY the `cpus: 1` note below already works around.
if (process.env['NODE_ENV'] === 'development') {
  void initOpenNextCloudflareForDev()
}

const SECURITY_HEADERS = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
]

const NO_STORE = { key: 'Cache-Control', value: 'private, no-store' }

// The admin's policy carries a per-request nonce that only src/middleware.ts can draw, and a
// header set here would replace it, so the admin is left out of this one.
const FRAME_CSP = { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" }

// The API answers JSON and stored files, never a page. src/middleware.ts sets the same values.
const API_CSP = {
  key: 'Content-Security-Policy',
  value: "default-src 'none'; sandbox; frame-ancestors 'none'",
}

const nextConfig = {
  // withPayload adds its own X-Powered-By unless this is set.
  poweredByHeader: false,

  turbopack: {
    resolveAlias: {
      'next/og': './src/noImageResponse.ts',
      'next/og.js': './src/noImageResponse.ts',
    },
  },

  // Later entries win for the same key, so the /api and /admin rules come after the global one.
  // `/_next/static` is left alone: its immutable caching is what Next's build hashes are for.
  headers: () =>
    Promise.resolve([
      { source: '/((?!_next/static|_next/image).*)', headers: SECURITY_HEADERS },
      { source: '/((?!_next/static|_next/image|admin).*)', headers: [FRAME_CSP] },
      { source: '/api/:path*', headers: [API_CSP, NO_STORE] },
      { source: '/admin/:path*', headers: [NO_STORE] },
      { source: '/admin', headers: [NO_STORE] },
    ]),

  // Collect page data with a single worker. Each worker boots its own miniflare
  // instance, and since the D1 binding is local (no `"remote": true` in wrangler.jsonc)
  // they all open the same .wrangler/state SQLite file; the build then dies out of
  // workerd with SQLITE_BUSY or SQLITE_READONLY. Still required after the (frontend)
  // page was made static — the Payload /admin and /api routes hit D1 on their own.
  // Re-tested by removing it and building three times from clean: 3/3 failed.
  experimental: {
    cpus: 1,
  },

  // `next dev` otherwise writes its own AGENTS.md and CLAUDE.md into this directory, and a
  // CLAUDE.md here is read as project instructions for everything under apps/cms.
  agentRules: false,

  // Packages with Cloudflare Workers (workerd) specific code
  // Read more: https://opennext.js.org/cloudflare/howtos/workerd
  serverExternalPackages: ['jose'],

  // @portfolio/shared is published as raw TypeScript from the workspace, so Next has to
  // compile it rather than treat it as a prebuilt node_modules dependency.
  transpilePackages: ['@portfolio/shared'],

  webpack: (webpackConfig) => {
    webpackConfig.resolve.extensionAlias = {
      '.cjs': ['.cts', '.cjs'],
      '.js': ['.ts', '.tsx', '.js', '.jsx'],
      '.mjs': ['.mts', '.mjs'],
    }

    return webpackConfig
  },
} satisfies NextConfig

export default withPayload(nextConfig, { devBundleServerPackages: false })
