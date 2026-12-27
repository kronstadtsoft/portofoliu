import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { type CloudflareContext, getCloudflareContext } from '@opennextjs/cloudflare'
import { sqliteD1Adapter } from '@payloadcms/db-d1-sqlite'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { r2Storage } from '@payloadcms/storage-r2'
import { CMS_ORIGIN, IN_VALUES_PER_QUERY } from '@portfolio/shared'
import { buildConfig, type CollectionConfig } from 'payload'
import type { GetPlatformProxyOptions } from 'wrangler'
import { PASSWORD_HASH_ITERATIONS } from './auth/passwordCheck'
import { Accounts } from './collections/Accounts'
import { AlertEvents } from './collections/AlertEvents'
import { Alerts } from './collections/Alerts'
import { ApiKeys } from './collections/ApiKeys'
import { ApiKeyUsage } from './collections/ApiKeyUsage'
import { Artifacts } from './collections/Artifacts'
import { CalendarLinks } from './collections/CalendarLinks'
import { ChecklistTemplates } from './collections/ChecklistTemplates'
import { Events } from './collections/Events'
import { FxRates } from './collections/FxRates'
import { Holdings } from './collections/Holdings'
import { MarketHistory } from './collections/MarketHistory'
import { Policies } from './collections/Policies'
import { PriceFetchLog } from './collections/PriceFetchLog'
import { PriceHistory } from './collections/PriceHistory'
import { Prices } from './collections/Prices'
import { PushDevices } from './collections/PushDevices'
import { Research } from './collections/Research'
import { Snapshots } from './collections/Snapshots'
import { Tags } from './collections/Tags'
import { Transactions } from './collections/Transactions'
import { TwoStep } from './collections/TwoStep'
import { UserSettings } from './collections/UserSettings'
import { Users } from './collections/Users'
import { cloudflareEmailAdapter } from './email/cloudflare'
import { erasureLedger } from './env'
import { purgeExpiredAccounts } from './hooks/accountRetention'
import { replayErasures } from './hooks/erasureLedger'
import { marketLatest } from './marketLatest'
import { marketThin } from './marketThin'

// A bulk action in the admin list sends the selected ids as one `[in]` list, and
// `middleware.ts` refuses more than 50, so no page may show more rows than that.
//
// Document locking is off everywhere: its `payload-locked-documents` rows are one table shared
// by every tenant, so a member holding a lock on a document id could keep another account
// from editing its own row. Every write here is last-write-wins instead.
const withAdminPageCap = (collection: CollectionConfig): CollectionConfig => ({
  ...collection,
  lockDocuments: false,
  admin: {
    ...collection.admin,
    pagination: { defaultLimit: 10, limits: [10, 25, IN_VALUES_PER_QUERY] },
  },
})

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)
const realpath = (value: string) => (fs.existsSync(value) ? fs.realpathSync(value) : undefined)

const isCli = process.argv.some((value) =>
  Boolean(realpath(value)?.endsWith(path.join('payload', 'bin.js'))),
)
const isProduction = process.env['NODE_ENV'] === 'production'

const payloadSecret = process.env['PAYLOAD_SECRET']
if (!payloadSecret) {
  throw new Error('PAYLOAD_SECRET is not set')
}

// Payload does not export its logger type, so derive it from buildConfig's own
// parameter. It resolves to pino's full Logger (child/flush/bindings/msgPrefix/...), of
// which Payload only ever calls the level methods below. The `Partial` annotation
// type-checks that subset, and the widening happens in exactly one place.
type PayloadLogger = NonNullable<Parameters<typeof buildConfig>[0]['logger']>

const formatLogError = (value: unknown): unknown =>
  value instanceof Error ? { name: value.name, message: value.message } : value

const createLog = (level: string, fn: typeof console.log) => (objOrMsg: unknown, msg?: string) => {
  const fields: Record<string, unknown> =
    typeof objOrMsg === 'string' ? { msg: objOrMsg } : { ...(objOrMsg as Record<string, unknown>) }
  if ('err' in fields) {
    fields['err'] = formatLogError(fields['err'])
  }
  fn(JSON.stringify({ level, ...fields, msg: msg ?? (fields['msg'] as string | undefined) }))
}

const cloudflareLogger: Partial<PayloadLogger> = {
  level: process.env['PAYLOAD_LOG_LEVEL'] || 'info',
  trace: createLog('trace', console.debug),
  debug: createLog('debug', console.debug),
  info: createLog('info', console.log),
  warn: createLog('warn', console.warn),
  error: createLog('error', console.error),
  fatal: createLog('fatal', console.error),
  silent: () => undefined,
}

const cloudflare =
  isCli || !isProduction
    ? await getCloudflareContextFromWrangler()
    : await getCloudflareContext({ async: true })

// Payload builds the upload `url` field, the admin panel's absolute asset URLs and the
// password-reset link in outgoing mail from `serverURL`. It is the deployed custom
// domain, and `CMS_ORIGIN` in packages/shared has to stay equal to it: apps/web's
// artifact proxy only follows an upload URL whose origin it recognises. `CMS_SERVER_URL`
// exists so a local `next dev` can point all three at http://localhost:3000 instead.
const serverURL = process.env['CMS_SERVER_URL'] ?? CMS_ORIGIN

// `cors` is who may call the REST API from a browser; `csrf` is whose Origin may carry a
// Payload cookie. Only the admin on this origin does either: apps/web reaches the CMS over the
// service binding and names `CMS_ORIGIN` as its Origin. Sanitisation appends `serverURL` to
// `csrf`, which keeps Payload's Origin check on even when the list below is empty.
const devOrigins = isProduction ? [] : ['http://localhost:3000']

export default buildConfig({
  serverURL,
  auth: {
    // Cloudflare Workers enforces a hard 100,000-iteration ceiling on PBKDF2 across both
    // WebCrypto and node:crypto, rejecting Payload's 600,000 default with NotSupportedError in
    // production even though local miniflare accepts it.
    passwordHashIterations: PASSWORD_HASH_ITERATIONS,
  },
  cors: { origins: [serverURL, ...devOrigins] },
  csrf: devOrigins,
  endpoints: [replayErasures(erasureLedger), purgeExpiredAccounts, marketLatest, marketThin],
  email: cloudflareEmailAdapter({
    binding: () => cloudflare.env.EMAIL,
    defaultFromAddress: 'no-reply@portofoliu.app',
    defaultFromName: 'Portofoliu',
  }),
  admin: {
    // The default would load each admin's Gravatar, which sends a hash of their address away.
    avatar: 'default',
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname),
    },
    meta: {
      titleSuffix: '— Portofoliu',
      description: 'The record behind Portofoliu: user accounts and market data.',
      icons: [{ rel: 'icon', type: 'image/svg+xml', url: '/favicon.svg' }],
      defaultOGImageType: 'off',
    },
    components: {
      graphics: {
        Logo: '/components/Logo#Logo',
        Icon: '/components/Icon#Icon',
      },
      beforeLogin: ['/components/BeforeLogin#BeforeLogin'],
      afterLogin: ['/components/AfterLogin#AfterLogin'],
      beforeDashboard: ['/components/BeforeDashboard#BeforeDashboard'],
    },
  },
  // Ordered to match the admin nav groups: Portfolio, Market data, Research, Planning,
  // System. Every collection sets `admin.group`, so this only fixes the order inside
  // each group.
  //
  // No globals. `settings` was one until multi-tenancy: a Payload global is a single
  // document by definition, so per-account thresholds moved to the `user-settings`
  // collection. Its D1 table is deliberately left in place — dropping it would be DDL
  // for no gain, and the tenancy migration reads it to seed the owner's first row.
  collections: [
    Accounts,
    Holdings,
    Snapshots,
    Prices,
    FxRates,
    MarketHistory,
    PriceHistory,
    PriceFetchLog,
    Tags,
    Research,
    ChecklistTemplates,
    Artifacts,
    Policies,
    Alerts,
    AlertEvents,
    Events,
    UserSettings,
    ApiKeys,
    ApiKeyUsage,
    CalendarLinks,
    TwoStep,
    PushDevices,
    Transactions,
    Users,
  ].map(withAdminPageCap),
  i18n: {
    translations: {
      en: {
        authentication: {
          login: 'Sign in',
          forgotPasswordQuestion: 'Forgotten your password?',
        },
      },
    },
  },
  editor: lexicalEditor(),
  secret: payloadSecret,
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  // `push: false` is not optional here. Left on (the dev default), the adapter diffs the
  // config against the *live* schema on every dev boot and rebuilds any table whose DDL
  // disagrees — which is every table where this repo deliberately enforces a constraint in
  // Payload instead of in DDL (`accounts.type`, `holdings.kind`, and now every `owner`
  // column). The rebuild is the `__new_x`/copy/drop/rename shape that
  // docs/operations.md forbids, and it fails outright against live foreign keys:
  // `DROP TABLE accounts` trips `NOT NULL constraint failed: _holdings_v.version_account_id`.
  // Committed migrations are the source of truth for the local schema as well as the
  // remote one.
  db: sqliteD1Adapter({
    binding: cloudflare.env.D1,
    push: false,
  }),
  graphQL: {
    disable: true,
  },
  // Spread rather than `logger: isProduction ? x : undefined` so the key is absent
  // (not present-and-undefined) under exactOptionalPropertyTypes.
  ...(isProduction ? { logger: cloudflareLogger as PayloadLogger } : {}),
  plugins: [
    r2Storage({
      bucket: cloudflare.env.R2,
      collections: { artifacts: true },
      // clientUploads stays off: payloadcms/payload#15910 — silent upload failures on R2
    }),
  ],
})

function getCloudflareContextFromWrangler(): Promise<CloudflareContext> {
  const env = process.env['CLOUDFLARE_ENV']
  // The specifier is assembled at runtime so no bundler can see the literal 'wrangler':
  // `webpackIgnore` covers Next's webpack pass, and the `.replaceAll` hides it from
  // esbuild, which @opennextjs/cloudflare runs over the server bundle and which has no
  // equivalent escape hatch. wrangler is a Node-only dev dependency and must never be
  // pulled into the Worker bundle.
  return import(/* webpackIgnore: true */ `${'__wrangler'.replaceAll('_', '')}`).then(
    ({ getPlatformProxy }) =>
      getPlatformProxy({
        // Conditional spread: `environment: undefined` is not assignable under
        // exactOptionalPropertyTypes, and wrangler treats absent as "top-level env".
        ...(env ? { environment: env } : {}),
        // Remote bindings only for the migration-only `remote` env (deploy:database) —
        // every other run, including production builds, uses the local miniflare D1
        // seeded from src/migrations.
        remoteBindings: env === 'remote',
      } satisfies GetPlatformProxyOptions),
  )
}
