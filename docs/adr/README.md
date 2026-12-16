# Architecture decision records

Decisions that shaped this codebase, with the reasoning as it stood at the time.

ADRs are **required**, not a convention. They are the design-output record of Kronstadtsoft's
ISO 9001 quality system (clauses 8.3.3, 8.3.5 and 7.1.6): what turns one person's knowledge into
organizational knowledge. This file is the local copy of what that rule means here.

## Write one when

- Choosing between architectures, frameworks, platforms or providers
- The decision has a legal, regulatory or accessibility consequence
- Reversing it later would be expensive
- Superseding an earlier ADR

**Do not** write one for an implementation choice inside an already-decided architecture. An ADR per
pull request is noise, and noise is what stops the set being read.

## Rules

- File name `NNN-kebab-title.md`, numbered sequentially. Never renumbered, never deleted.
- Copy [000-template.md](000-template.md).
- **Status** carries a date. One of `Proposed`, `Accepted`, `Superseded by ADR-NNN`, `Deprecated`.
- **Supersede, do not edit.** An accepted ADR is a record. A changed decision gets a new ADR and the
  old one is marked, not rewritten — a silently-edited ADR teaches the reader nothing about how the
  thinking moved.
- Review and approval is the pull request, like every other document.

## Index

| ADR | Decision | Status |
|---|---|---|
| [001](001-mcp-registry-namespace-and-serving-domain.md) | Publish the MCP server as `ro.kronstadtsoft/patrimoniu`, served from `mcp.kronstadtsoft.ro` | Superseded by ADR-002 (12 Aug 2026) |
| [002](002-mcp-registry-namespace-on-the-product-domain.md) | Publish the MCP server as `app.patrimoniu/patrimoniu`, served from `mcp.patrimoniu.app` | Superseded by ADR-005 (3 Dec 2026) |
| [003](003-open-registration.md) | Anyone may register; a confirmed address is the only gate | Accepted (17 Oct 2026) |
| [004](004-cnbc-replaces-stooq.md) | CNBC replaces Stooq as the quote fallback | Accepted (18 Oct 2026), interim |
| [005](005-rename-to-portofoliu.md) | Rename the product to Portofoliu, served from `portofoliu.app` | Accepted (3 Dec 2026) |

Several decisions already made here still warrant one and are tracked as KFI-14 — Payload CMS on
Workers, the D1/R2 split, and handling personal financial data.
