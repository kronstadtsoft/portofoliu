import { MCP_URL, SUPPORT_ADDRESS } from '@portfolio/shared'
import { REPOSITORY_URL } from '../components/shell'
import { CLAUDE_DIRECTORY_URL } from './assistant'
import { absoluteUrl } from './seo'

export const LLMS_TXT = `# Portofoliu

> Portofoliu is a free, MIT open-source private record of what you own and owe: shares, ETFs, funds, bonds, property, gold, crypto, cash and debts, valued in one base currency, together with the research behind each holding. Each member keeps a separate ledger isolated from other members. It is a record, not financial advice. It never moves money or places trades.

Portofoliu is built and run by Kronstadtsoft (Kronstadt Family Invest S.R.L., Brașov, Romania): https://kronstadtsoft.ro/
Source code (MIT): ${REPOSITORY_URL}
Claude Connectors directory: ${CLAUDE_DIRECTORY_URL}
Support: ${SUPPORT_ADDRESS} · Privacy: privacy@portofoliu.app

## What it records

- Holdings of any kind: stocks, ETFs, funds, bonds, crypto, cash, real estate, gold and anything else valued by hand.
- Debts such as mortgages and loans, recorded as liabilities and subtracted from net worth.
- Accounts at banks and brokers, used to group what you hold.
- Prices that refresh every 15 minutes from public sources: global stocks and ETFs, the Bucharest Stock Exchange (BVB, symbols like TLV.RO) and spot gold. A figure no refresh has confirmed is marked stale.
- Multi-currency positions converted into the base currency the member chooses, with the exchange rates in use shown.
- Net worth over time, as a daily series.
- Research notes: a thesis, checklists, a value per share, scenarios, a buy zone, and the margin between that value and today's price.
- Price alerts on a holding or a research note: crossing a threshold, entering a buy zone, or a large daily move.
- A methodology document and a calendar for the member's own process.

## Privacy and data

- Records are isolated between members in the application. As stated in the privacy notice, system administrators and maintenance credentials can reach stored records solely to operate and repair the service.
- Records are stored in the European Union, on Cloudflare D1 and R2.
- There are no advertising, analytics or tracking scripts. Nothing is for sale.
- A member can download a copy of everything in Settings, and deleting the membership removes live records and documents at once (encrypted backups age out on the schedule described in the privacy notice, and any restore replays deletions).
- Anyone 18 or older may join. Membership is free.

## AI assistants (MCP)

Portofoliu is listed in the official Claude Connectors directory (${CLAUDE_DIRECTORY_URL}) and runs a remote Model Context Protocol server at ${MCP_URL} (Streamable HTTP, OAuth 2.1 with PKCE and dynamic client registration, so there is no key to copy). It works with Claude, ChatGPT, Claude Code, Cursor and other MCP clients that support remote servers with OAuth. The member approves each connection on a Portofoliu screen and can end it at any time in Settings.

- Read access: portfolio summary in the base currency, accounts, holdings with valuations (paged, and searchable by name or symbol), the gain on recorded cost, recorded transactions and the return of a holding, exchange rates, net worth history, research notes in full, the current methodology, the calendar, price alerts with recent alert events, and the price fetch log.
- Read and write access adds: create or update holdings and debts, purchases, sales and income that already happened, accounts, research notes (including the thesis, bull and bear case, valuation estimates, scenarios and buy zone, dated updates and checklist answers), calendar events, price alerts and allocation targets. The only record it can delete is a price alert, and only with explicit confirmation. It can also remove the allocation targets.
- When an assistant asks for read and write access, the member can allow it, allow reading only, or decline.
- An assistant cannot move money, place trades, reach another member's ledger, or delete the membership.

## Pages

- [Welcome](${absoluteUrl('/welcome')}): what Portofoliu is and how to join.
- [AI assistants](${absoluteUrl('/assistants')}): connector URL and setup steps for Claude, ChatGPT and other MCP clients.
- [Privacy](${absoluteUrl('/privacy')}): what is held, why, where and for how long.
- [Terms](${absoluteUrl('/terms')}): the terms of use, short and free.
`
