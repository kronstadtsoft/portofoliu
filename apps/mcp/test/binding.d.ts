// The stand-in entrypoint vitest.config.ts binds under the test pool. It exists only there,
// so `wrangler types` never emits it and the name has to be hand-written.
// biome-ignore lint/style/noNamespace: `wrangler types` declares `Cloudflare.Env` as a namespace, so a merge into it takes the same form.
declare namespace Cloudflare {
  interface Env {
    // Optional because the declaration is global to the whole mcp program, and
    // apps/mcp/wrangler.jsonc has no `services` block. Naming it required would let src read a
    // binding the deployed worker does not have, and typecheck would agree.
    readonly MCP?: Service
  }
}
