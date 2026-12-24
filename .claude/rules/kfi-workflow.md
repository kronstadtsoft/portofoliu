<!--
  GENERATED FILE — DO NOT EDIT HERE.
  Source: kronstadtsoft/rules · rules/kfi-workflow.md · rule set v3.9.0
  Change the source there and run: bun run scripts/apply.ts --target <this repo>
  A local edit fails the drift check in CI and is reverted by the next sync.
-->

# How work moves at Kronstadtsoft

**In force from 11 August 2026.** This rule set was written on 10 August 2026 and commences the
next day, so it applies to work planned under it and not to work already started. Branches open
on 10 August keep their names; every branch from 11 August complies.

**Ticket scope narrowed on 27 September 2026.** From that date, a Linear ticket is required only
for client work. The Administrator made this decision. Branches opened before that date keep
their names.

The rules apply to every repository. An exception is a decision; record it.

## Ticket → branch → PR → merge

The pull request is the review record. The merge is the approval. Every change needs both.

**Client work needs a Linear ticket first.** Client work is:

- any change in a repository whose work profile is `customer-engagement` in
  `internal/qms/repos.json` (today: `rezervari`, `rezervari-ancuta-bucur`, `cj-salaj-gis`,
  `screeningtb` and `anca-zanfirache`);
- any change made under a customer agreement, in any other repository.

The ticket holds the acceptance criteria and the authoriser.

**Other work needs no ticket.** This is internal operations, owned products, experiments and
services in use. The pull request is the record. Use a ticket when the work spans several pull
requests or needs follow-up.

1. **Client work: create the ticket first.** No ticket, no branch. Fold small work into a ticket
   that exists.
2. **Name the branch.** For client work, start the branch name with the ticket, in Linear's own
   format: `alexandruadam/kfi-42-short-slug`. This name links the PR to the issue and moves the
   issue to `In Review`. Copy the name from the issue; do not type it. For other work, use a
   short descriptive name, for example `alexandruadam/fix-biome-excludes`. If other work has a
   ticket, use the ticket's branch name. In a `customer-engagement` repository, the required
   check `pr-checklist` fails a pull request whose branch name does not start with the ticket
   (`kfi-<n>`, with or without a `name/` prefix). Exempt: the QMS record branches (`qms/`), the
   rule set syncs (`rules/sync-<version>`), releases (`release/`), and the `renovate/` and
   `dependabot/` branches of a pull request that the bot opened.
3. **Open a pull request for every change.** Never push to `main`. GitHub refuses a direct push
   through a branch-protection ruleset with no bypass actors, on every repo. The local
   `pre-push` hook refuses it a second earlier. GitHub refuses a force-push to `main` and
   deletion of `main` the same way.
4. **Merge with squash only.** The merge is the approval. Squash is the only method enabled, so
   every commit on `main` carries `(#N)` and maps to exactly one pull request. Write the squash
   subject as the change's real summary. The subject is the permanent record, not the branch's
   commit list. The merge button works only when the required checks are green. Production
   repositories also require the branch to be current with `main`.
5. **Turn on auto-merge when you open the pull request.** Do not wait for CI. GitHub merges the
   pull request when the required checks pass.

## Delivery tiers

**In force from 29 October 2026.** The Administrator made this decision on that date.

The tier sets the merge and release controls. The work profile in `internal/qms/repos.json`
sets the tier.

| Tier | Work profile | Repositories today |
|---|---|---|
| Production | `customer-engagement` or `service-in-use` | `rezervari`, `rezervari-ancuta-bucur`, `kronstadtsoft`, `cj-salaj-gis`, `screeningtb`, `anca-zanfirache` |
| Build | any other profile, or no entry | all others |

The list follows `internal/qms/repos.json`. The repository property `delivery-tier` (`production`
or `build`) carries the tier to GitHub; a scheduled workflow in `internal` sets it from
`repos.json` each day. The organisation ruleset "Production checks" applies to each repository
whose property is `production`.

**Production.**

- The required check `ci-required` passes only when every CI job passed, browser (e2e) tests
  included, on every pull request.
- The branch must be current with `main` before merge.
- An agent may merge after the required checks pass.
- The release needs green checks, e2e included, on the tagged commit.
- A live client site or system: the agent asks the Administrator before it creates the release tag,
  deploys, or merges a change that itself deploys to production. It acts only after a yes in that
  conversation. This applies in each tier.
- `kronstadtsoft`: the agent creates the release tag and deploys without asking.

**Release approval. In force from 23 December 2026.** The Administrator made this decision on that
date. It replaces the rule that only a person creates the release tag.

**Build.**

- Required checks on a pull request are the fast checks only: install, static checks, unit
  tests and build. Browser (e2e) tests are not required on a pull request. The tier ruleset adds
  no required check to a Build repository.
- The branch does not need to be current with `main`.
- An agent may merge after the required checks pass.
- Browser (e2e) tests run on `main` after merge. One run covers all merges since the last run.
- When a check on `main` fails, the agent fixes it with a new pull request, or reverts the
  pull request that caused the failure.
- Deploy only a `main` commit with green checks, e2e included.

## Pre-PR checklist

**In force from 30 October 2026.** The Administrator made this decision on that date.

Every pull request, in both tiers and from every author, carries the checklist from
`.github/pull_request_template.md`:

1. **Simplified.** Run the `simplify` skill once on the whole branch diff.
2. **Code reviewed.** Review the branch diff on Opus at medium effort (the `code-review` skill; a
   non-Opus session delegates the review to Opus). When Opus is not available or reports a usage
   limit, delegate a read-only review to Gemini 4 Neon as the `ship` skill describes; in an
   environment where neither Opus nor Neon can run, stop and ask the owner. Do not wait for quota.
   Fix each confirmed finding, or give a one-line reason for a dismissed finding.
3. **Verified in a real flow.** Exercise the changed behaviour as a user would, and write what
   you ran and the result.

Write the short SHA of the head commit in `Checked at commit`, then tick the boxes. The
`ship` skill (plugin `kronstadtsoft-ship`) runs the steps and fills the checklist.

**Opus review by default. In force from 9 December 2026.** The Administrator made this decision on
that date: Opus at medium effort replaces Codex as the default reviewer in step 2, with Gemini 4
Neon as the fallback.

**Merge and deploy without asking. In force from 1 November 2026.** The Administrator made this decision on that date. When the author ticks the three
boxes, the agent does not ask the owner before the merge or the deploy, except for a live client
site or system. Auto-merge is on from
when the pull request opens. After the merge, the agent deploys by the repository's deploy path:

- Build tier: deploy a `main` commit when its checks are green, e2e included.
- A live client site or system, in each tier: ask the Administrator before the release tag or the
  deploy. See "Delivery tiers".

The required check `pr-checklist` fails until every box is ticked, each result is written, and
`Checked at commit` is the head commit. A new commit makes the check fail again: check the new
commits, then update the checklist. A tick is the author's statement. GitHub keeps the edit
history of the PR body as the record of who ticked each box and when.

**Public repositories (today: `biome-config`).** A public repository cannot use the check
action, which is in a private repository. There the `pr-checklist` job skips and is not
required. The checklist still applies: the author fills it in before the merge. The
Administrator made this decision on 30 October 2026.

**Renovate's dependency updates. In force from 1 December 2026.** The Administrator made this
decision on that date. A pull request that `kronstadtsoft-renovate[bot]` opens on a `renovate/`
branch carries no checklist: no person writes it, and CI checks it. `pr-checklist` passes it
when Renovate sent the event. A person who pushes onto the branch, or edits the pull request,
fills in the checklist as for any other pull request. Renovate merges by itself only in the
build-tier repositories that `kronstadtsoft/renovate` lists, once every check is green. A
person merges the rest.

**Release-bot upgrade pull requests (`kfi-erp-release[bot]`).** The 1 December 2026 Renovate
decision applies to the release-bot upgrade pull requests that `kfi-erp-release[bot]` opens on
`kronstadt-erp-` branches in `kfi-erp`: no person writes them, and CI checks them.
`pr-checklist` passes them when `kfi-erp-release[bot]` sent the event; a person who pushes onto
the branch, or edits the pull request, fills in the checklist as for any other pull request.
The Administrator approved the `kfi-erp-release` GitHub App on 10 December 2026.

## Commits

Write commit subjects in the present tense, imperative. Explain why, not what; the diff shows
what. Keep the first line under approximately 70 characters. Then add a blank line and the
reasoning, if the change needs any. Do not put the ticket number in the subject; the branch
carries it.

## Architecture decision records

Write an ADR at `docs/adr/NNN-kebab-title.md` in the repo the decision affects.

Write one when:

- You choose between architectures, frameworks, platforms, or providers.
- The decision has a legal, regulatory, or accessibility consequence.
- A later reversal would be expensive.
- The decision supersedes an earlier ADR.

Do not write one for an implementation choice inside an already-decided architecture.

**Supersede, never edit.** An accepted ADR is a record. Record a changed decision in a new ADR.
Mark the old ADR `Superseded by ADR-NNN`; do not rewrite it.

The format is `docs/adr/000-template.md` in each repo.

## Where things get written down

| It is… | It goes in |
|---|---|
| A decision about the architecture | An ADR in that repo |
| A rule for how we work everywhere | `kronstadtsoft/rules`, then synced — never edited in place downstream |
| Something true only of this codebase | That repo's `CLAUDE.md` |
| A procedure you invoke | A skill in `kronstadtsoft/skills` |
| Evidence that something happened | The controlled source record; monthly snapshots add retention protection |

## Two errors that break the chain

**Do not edit a vendored rules file.** Files under `.claude/rules/` are generated. Change the
source in `kronstadtsoft/rules` and run the sync. The next sync reverts a local edit, and the
drift check fails until then.

**Do not start client work without the ticket open.** The ticket holds the acceptance criteria
and the authoriser. Work ticketed after the fact records the outcome, not the requirement.

## Enforcement is in GitHub

**In force from 6 December 2026.** The Administrator made this decision on that date: we work
with several agents and with people, so a rule binds through GitHub, not through the hooks of one
agent's tools.

GitHub is the authority for each rule above:

- The organisation ruleset "Protected default branch" refuses a direct push, a force-push and
  the deletion of `main`.
- The required check `pr-checklist` fails a pull request without the checklist, and a client-work
  pull request whose branch does not name its ticket.
- The required check `secret-scan` fails a pull request in a private repository whose diff adds a
  secret (see `kfi-secrets.md` for the mandatory rotation procedure).
- One job, `secret-scan`, runs the secret scan, `sast` and `rule set drift` for a commit; `sast`
  only for a pull request. On a pull request, the last two show as skipped when they passed there.
  When one did not pass, its own job starts, runs the check again and reports the result. On a
  push, `sast` also shows as skipped, but it did not run.
- The check `sast` runs pinned Opengrep (Semgrep-compatible `opengrep-rules`) on the changed source
  files of a pull request in a private repository, failing on new `ERROR`-severity findings (skipping
  docs-only diffs and non-code repositories; ISO/IEC 27001 A.8.29). Fix real issues or document a
  narrow `nosemgrep` justification.
- The check `license-check` verifies production dependency licenses in tracked npm (`package-lock.json`),
  pnpm (`pnpm-lock.yaml`, including workspaces and nested lockfiles), and Composer (`composer.lock`)
  lockfiles against Kronstadtsoft's explicit SPDX allowlist when dependency manifests or the workflow
  change on a pull request (ISO/IEC 27001 A.5.32). `bun.lock` emits a warning (no license metadata),
  and Python dependencies and `devDependencies` are outside this automated gate. Any exception in
  `.license-allowlist.json` requires explicit Administrator approval (`approvedBy`) before merge.

The local `pre-push` git hook (`internal/qms/scripts/pre-push`) scans outgoing commits for secrets
and checks the push to `main` and the ticket in the branch name before the push. It reports a
problem before secrets leave the machine; CI decides. If a push or a check fails, fix the secret
(rotating first if it was already pushed), the branch name, or the ticket. Do not skip the hook
with `--no-verify`.
