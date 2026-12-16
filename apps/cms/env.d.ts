// Worker secrets, so `wrangler types` cannot see them: they are `wrangler secret put` values
// with no `vars` entry to generate from. Unlike a binding, these have to be hand-written.
// `CloudflareEnv` in cloudflare-env.d.ts is an interface, so these merge into it.
//
// A contradiction between the two files is NOT caught. Both are `.d.ts` and the base config
// sets `skipLibCheck`, which suppresses the TS2430 a conflicting member would otherwise raise,
// so a name that `wrangler types` later emits with a different type is shadowed silently.
// Adding a name here that the generator also emits is the case to avoid.
interface CloudflareEnv {
  readonly DEPLOYED_COMMIT?: string
  readonly SIGNUP_SECRET?: string
  readonly MCP_FRONT_DOOR_SECRET?: string
  readonly MCP_GRANT_PUBLIC_KEY?: string
}
