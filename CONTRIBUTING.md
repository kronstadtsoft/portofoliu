# Contributing to Portofoliu

Bug reports, fixes, documentation and new price sources are welcome. This file says how to get
a change merged. By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

- **Bugs:** open an issue with the bug form. Say what you did, what you expected and what
  happened.
- **Features:** open an issue with the feature form first, so nobody spends a weekend on a pull
  request that cannot be merged.
- **Security problems:** never in an issue. Follow [`SECURITY.md`](SECURITY.md).

## Set up

Follow [Run it locally](README.md#run-it-locally) in the README. It takes a fresh clone to a
signed-in demo ledger with no Cloudflare account. Read the README of the worker you are changing
(`apps/*/README.md`) before you change it. Each one holds the constraints that make the obvious
change wrong.

## Checks

Run these before you push. CI runs the same ones on every pull request.

```bash
pnpm check        # Biome lint and format; warnings are errors (pnpm check:fix applies fixes)
pnpm typecheck
pnpm test
pnpm types        # regenerates committed types; CI fails if this changes a file
pnpm build
```

`pnpm types` reads `PAYLOAD_SECRET` from `apps/cms/.env`, which the local setup writes. If it
changes a committed file (after you changed a `wrangler.jsonc` or a Payload collection, say),
commit the change; CI fails on drift. Run it before `pnpm build`: once `apps/cms/.open-next/`
exists, it writes an extra entry that CI does not reproduce.

The Playwright suite (`pnpm test:e2e`) runs against the local stack from the README. CI runs it
on every pull request and every push to `main`, beside the `ci` job and split over two runners;
running the specs that cover your change locally gives faster feedback.

## Pull requests

- **One change per pull request**, branched from `main`, with a title that says what changes.
- **Explain why** in the description, and say how you tested it.
- **A text on the website comes in English and Romanian.** See "Two languages" in
  [`docs/architecture.md`](docs/architecture.md#two-languages). If you do not speak Romanian, say so
  in the pull request.
- **Tests come with the change.** A bug fix carries the test that would have caught it.
- **Migrations:** create them with `pnpm --filter cms run payload migrate:create` and read the
  [migration rules](docs/operations.md#migration-rules) first. D1 differs from local SQLite in
  ways that only show up in production.
- **Shared vocabularies** (currencies, holding kinds, collection slugs) live in
  `packages/shared`. Change them there, not in one app.
- **Tenancy is not negotiable.** Read the multi-tenancy notes in
  [`apps/cms/README.md`](apps/cms/README.md) before you touch access control, hooks or anything
  that reads another member's rows. Do not weaken a security control to make a test pass.
- **Comments explain constraints**, not what the code does. Put the reasoning for a change in
  the commit message, and a decision that would be expensive to reverse in an
  [ADR](docs/adr/README.md).
- **Docs follow code.** If you change behaviour, update the README or `docs/` page that
  describes it.
- **No secrets, no personal data** in code, tests, fixtures or screenshots. A real secret that
  reaches GitHub is compromised, even on a branch you delete: tell us, and rotate it before you
  remove it.
- **No new third-party analytics, trackers or external scripts.** The privacy notice promises
  there are none.

### The checklist at the bottom of the template

The pull request template ends with a short checklist. Keep its lines as they are, because a
check reads them. For an outside contributor they mean:

- **Checked at commit:** the short SHA of the last commit you checked (`git rev-parse --short
  HEAD`). Update it when you push again.
- **Simplified:** you reread the whole diff and removed what the change does not need.
- **Code reviewed:** you reviewed your own diff, or someone else did. Write who, and what you
  fixed. A maintainer reviews it again.
- **Verified in a real flow:** you used the changed behaviour as a user would, on the local
  stack. Write what you did and what you saw.

A maintainer reviews every pull request. CI must be green before a merge. Every merge to `main`
deploys to the hosted service, so we may ask for changes that seem small.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
