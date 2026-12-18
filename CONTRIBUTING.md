# Contributing to Portofoliu

Thank you for helping. Bug reports, fixes, documentation and new price sources are all welcome.

## Before you start

- **Bugs:** open an issue with the steps to reproduce, what you expected and what happened.
- **Features:** open an issue to discuss the idea first, so nobody spends a weekend on a pull
  request that cannot be merged.
- **Security problems:** never in an issue. Follow [`SECURITY.md`](SECURITY.md).

## Local setup

You need Node 22 or later, pnpm (the exact version is pinned by `packageManager` in
`package.json`; `corepack enable` picks it up) and [Bun](https://bun.sh). You do **not** need a
Cloudflare account: everything runs on local miniflare.

```bash
pnpm install
```

The apps read their local secrets from files that are gitignored. Generate fresh random values;
never reuse a production secret locally.

| File | Holds | Created from |
| ---- | ----- | ------------ |
| `apps/cms/.env` and `apps/cms/.dev.vars` | `PAYLOAD_SECRET`, `SIGNUP_SECRET`, `MCP_FRONT_DOOR_SECRET`, `MCP_GRANT_PUBLIC_KEY` | the `.example` files beside them |
| `apps/web/.dev.vars` | `CMS_DEV_URL`, `SIGNUP_SECRET`, MCP consent keys, dev login, Turnstile test keys | [`apps/web/README.md`](apps/web/README.md#local-development) |
| `apps/mcp/dev/.dev.vars` | `MCP_FRONT_DOOR_SECRET`, MCP consent keys | `apps/mcp/dev/.dev.vars.example` |
| `apps/prices/.dev.vars` | `AGENT_API_KEY`, `REFRESH_TOKEN`, `ADMIN_TOKEN` | [`apps/prices/README.md`](apps/prices/README.md#bindings-and-secrets) |

The step-by-step procedure, including which values must match across files, is in
[`apps/cms/README.md`](apps/cms/README.md#local-development). Then build the local database and
a sample ledger:

```bash
pnpm --filter cms run payload migrate
OWNER_EMAIL=you@example.com OWNER_PASSWORD=<a long password> \
  pnpm --filter cms run payload run scripts/create-first-owner.ts
pnpm dev                       # in one terminal
bun run scripts/seed.ts        # in another, once the CMS answers on localhost:3000
```

The web app is on <http://localhost:5173> and the CMS admin on <http://localhost:3000/admin>.

## Checks

Run these before you push. CI runs the same ones on every pull request.

```bash
pnpm types        # regenerate committed generated files; commit any change it makes
pnpm check        # Biome lint and format, warnings are errors (pnpm check:fix applies fixes)
pnpm typecheck
pnpm test
pnpm build
```

The Playwright suite (`pnpm test:e2e`) needs the local stack from the setup above. CI runs it
on every push to `main`.

## Pull requests

- **One change per pull request**, branched from `main`, with a title that says what changes.
- **Explain why** in the description, and say how you tested it.
- **Tests come with the change.** A bug fix carries the test that would have caught it.
- **Migrations:** create them with `pnpm --filter cms run payload migrate:create` and read the
  [migration rules](docs/operations.md#migration-rules) first. D1 differs from local SQLite in
  ways that only show up in production.
- **Shared vocabularies** (currencies, holding kinds, collection slugs) live in
  `packages/shared`. Change them there, not per app.
- **Docs follow code.** If you change behaviour, update the README or `docs/` page that
  describes it.
- **No secrets, no personal data** in code, tests, fixtures or screenshots.
- **No new third-party analytics, trackers or external scripts.** The privacy notice promises
  there are none.

A maintainer reviews every pull request. CI must be green before a merge, and every merge to
`main` deploys to production, so we may ask for changes that seem small.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
