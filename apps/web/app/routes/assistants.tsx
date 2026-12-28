import { MCP_URL, SUPPORT_ADDRESS } from '@portfolio/shared'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { CopyButton } from '../components/copy-button'
import { Colophon, Wordmark } from '../components/shell'
import { AccentLink, Card, CODE_VALUE, KICKER } from '../components/ui'
import {
  CLAUDE_DIRECTORY_LABEL,
  CLAUDE_DIRECTORY_NOTE,
  CLAUDE_DIRECTORY_URL,
  SAME_ACCOUNT_NOTE,
  type SetupStep,
  STEPS,
  STEPS_LABEL,
} from '../lib/assistant'
import { publicPageMeta } from '../lib/seo'

const TITLE = 'Connect Claude, ChatGPT or any MCP assistant — Portofoliu'

const DESCRIPTION =
  'Connect Claude, ChatGPT, Claude Code or Cursor to your Portofoliu ledger over MCP. One connector URL, OAuth sign-in, no keys to copy. It reads and records; it never moves money.'

const LEDE =
  'Portofoliu runs a remote MCP server. Claude, ChatGPT and any other assistant that supports MCP connectors can connect to your membership. Tell it what you own and owe, and it keeps the record. Ask what you hold, and it reads your ledger instead of guessing.'

const URL_NOTE =
  'Sign-in is OAuth 2.1 with PKCE. The assistant registers itself, so there is no key to create, copy or store. You sign in to Portofoliu and approve the connection on a screen that shows which application asked and what it may do.'

const CHATGPT_STEPS: readonly SetupStep[] = [
  {
    title: 'Open custom MCP servers.',
    body: 'In ChatGPT on the web, open Settings, then Apps, and choose Add custom MCP server. On a Business or Enterprise workspace, an admin or owner may need to enable or publish custom connectors first.',
  },
  {
    title: 'Create the connector.',
    body: 'Name: Portofoliu. MCP server URL: the address above. Authentication: OAuth. Confirm that you trust the server, then choose Create.',
  },
  {
    title: 'Install, sign in and approve.',
    body: 'Choose Install (or Connect). ChatGPT opens Portofoliu. Sign in if asked, review the requested access on the approval screen, then approve.',
  },
  {
    title: 'Use it in a chat.',
    body: 'Start a new chat, make sure Portofoliu is enabled in the chat tools menu, and ask about your ledger.',
  },
]

const CHATGPT_NOTE =
  'ChatGPT renames these menus from time to time. If a label does not match, look for custom connectors or MCP in its settings.'

const CLAUDE_CODE_COMMAND = `claude mcp add --transport http portofoliu ${MCP_URL}`

const CLAUDE_CODE_LABEL = 'Claude Code command'

const CURSOR_LABEL = 'Cursor configuration'

const CURSOR_CONFIG = `{
  "mcpServers": {
    "portofoliu": { "url": "${MCP_URL}" }
  }
}`

interface Capability {
  readonly label: string
  readonly when: string
  readonly lines: readonly string[]
}

const CAPABILITIES: readonly Capability[] = [
  {
    label: 'It can read',
    when: 'Every connection',
    lines: [
      'Your net worth now, in your base currency, with anything it could not value and why.',
      'Net worth over time, day by day.',
      'Accounts, holdings and debts, with their valuations and the gain on what you paid.',
      'The purchases, sales, dividends and fees you recorded, what a holding earned and an estimate of the income ahead.',
      'The exchange rates in use.',
      'Research notes in full, with the thesis, bull and bear case, scenarios and checklist.',
      'The methodology you marked as current.',
      'Your calendar of results days, dividends and reviews.',
      'Price alerts, with the ones that recently fired.',
      'The log of price fetches, to explain a figure marked stale.',
    ],
  },
  {
    label: 'It can record',
    when: 'Read and write connections only',
    lines: [
      'Add or change holdings, including debts such as a mortgage or a loan.',
      'Record a purchase, a sale or income that already happened, or correct one.',
      'Import holdings or years of past transactions from a statement, after you see what would be saved.',
      'Add or change accounts, and archive one to close it.',
      'Create or update research notes: the thesis, bull and bear case, status, value per share, scenarios and buy zone.',
      'Add dated updates to a research note, and answer its checklist.',
      'Add or change calendar events, and mark them done.',
      'Create, change or silence price alerts.',
      'Set the share you want in each category, or remove those targets.',
    ],
  },
  {
    label: 'It can delete',
    when: 'Read and write connections only',
    lines: [
      'A price alert, and only when you confirm it in the same request.',
      'Nothing else. Holdings are closed, accounts archived and notes set aside, and all of them are kept.',
    ],
  },
  {
    label: 'It cannot',
    when: 'Ever',
    lines: [
      'Move money or place a trade. Nothing in Portofoliu can.',
      'Reach any other member’s ledger.',
      'Delete your membership, change your password or change your settings.',
    ],
  },
]

const SCOPE_NOTE =
  'Each connection is read only, or read and write. When an assistant asks to read and write, the approval screen lets you allow reading and writing, allow reading only, or decline. A read-only connection cannot change anything.'

const PROVIDER_NOTE =
  'What the assistant reads, it sends to its own provider, such as Anthropic or OpenAI, under that provider’s terms. Connect only an assistant you would trust with these figures.'

const DISCONNECT_NOTE =
  'Approving creates a key on your membership. Settings lists it under API keys as a connected application. Choose Remove, then confirm, and the assistant loses access at once. Disconnecting inside the assistant removes the key as well, and connecting the same assistant again replaces its earlier key.'

export function meta() {
  return publicPageMeta({ path: '/assistants', title: TITLE, description: DESCRIPTION })
}

function Section({
  title,
  aside,
  children,
}: {
  title: string
  aside?: string
  children: ReactNode
}) {
  return (
    <section className="border-t border-hairline py-10 sm:py-12">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-display text-2xl font-medium tracking-tightest">{title}</h2>
        {aside === undefined ? null : <p className={KICKER}>{aside}</p>}
      </div>
      <div className="mt-5">{children}</div>
    </section>
  )
}

function Steps({ steps }: { steps: readonly SetupStep[] }) {
  return (
    <ol className="space-y-5">
      {steps.map((step, index) => (
        <li key={step.title} className="flex gap-4">
          <span
            aria-hidden={true}
            className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border border-hairline font-mono text-[11px] text-ink-soft"
          >
            {index + 1}
          </span>
          <div>
            <p className="text-sm font-medium text-ink">{step.title}</p>
            <p className="mt-1 max-w-lg text-sm leading-relaxed text-ink-soft">{step.body}</p>
          </div>
        </li>
      ))}
    </ol>
  )
}

function FinePrint({ children }: { children: ReactNode }) {
  return <p className="mt-5 max-w-lg text-xs leading-relaxed text-ink-soft">{children}</p>
}

function CodeBlock({ label, children }: { label: string; children: string }) {
  return (
    <div className="mt-3 flex flex-wrap items-start gap-2">
      <section
        aria-label={label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a block wider than the screen scrolls sideways, which a keyboard reaches only by focus
        tabIndex={0}
        className="min-w-0 max-w-full flex-1 basis-72 overflow-x-auto rounded-md border border-hairline bg-surface px-4 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <pre className="font-mono text-[13px] leading-relaxed text-ink">
          <code>{children}</code>
        </pre>
      </section>
      <CopyButton value={children} />
    </div>
  )
}

function Client({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="mt-7 first:mt-0">
      <h3 className={KICKER}>{name}</h3>
      <div className="mt-2 max-w-lg text-sm leading-relaxed text-ink-soft">{children}</div>
    </div>
  )
}

export default function Assistants() {
  return (
    <main className="flex flex-1 flex-col">
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-6">
        <header className="flex items-center justify-between py-6">
          <Link to="/" className="inline-block">
            <Wordmark />
          </Link>
          <Link
            to="/login"
            className="text-sm text-ink-soft underline-offset-2 transition-colors hover:text-ink hover:underline"
          >
            Sign in
          </Link>
        </header>

        <section className="pt-14 pb-12 sm:pt-20 sm:pb-14">
          <p className={KICKER}>AI assistants</p>
          <h1 className="mt-2 font-display text-4xl font-medium leading-[1.06] tracking-tightest sm:text-5xl">
            Your ledger, in your assistant.
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-ink-soft">{LEDE}</p>

          <Card className="mt-9 px-5 py-4">
            <p className={KICKER}>Connector URL</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className={`flex-1 ${CODE_VALUE}`}>{MCP_URL}</code>
              <CopyButton value={MCP_URL} />
            </div>
            <p className="mt-2 max-w-lg text-xs leading-relaxed text-ink-soft">{URL_NOTE}</p>
          </Card>
          <p className="mt-4 text-sm text-ink-soft">
            You need a free membership first. <AccentLink to="/signup">Sign up</AccentLink>, then
            come back here.
          </p>
        </section>

        <Section title="Claude" aside="claude.ai and the Claude apps">
          <p className="mb-3 max-w-lg text-sm leading-relaxed text-ink-soft">
            {CLAUDE_DIRECTORY_NOTE}
          </p>
          <p className="mb-7 text-sm">
            <AccentLink href={CLAUDE_DIRECTORY_URL} external={true}>
              {CLAUDE_DIRECTORY_LABEL}
            </AccentLink>
          </p>
          <p className={`mb-4 ${KICKER}`}>{STEPS_LABEL}</p>
          <Steps steps={STEPS} />
          <FinePrint>{SAME_ACCOUNT_NOTE}</FinePrint>
        </Section>

        <Section title="ChatGPT" aside="chatgpt.com">
          <Steps steps={CHATGPT_STEPS} />
          <FinePrint>{CHATGPT_NOTE}</FinePrint>
        </Section>

        <Section title="Claude Code, Cursor and other clients" aside="MCP over HTTP">
          <Client name="Claude Code">
            <p>
              Run this once in a terminal. Then type <code className="font-mono">/mcp</code> in
              Claude Code, choose Portofoliu and authenticate.
            </p>
            <CodeBlock label={CLAUDE_CODE_LABEL}>{CLAUDE_CODE_COMMAND}</CodeBlock>
          </Client>
          <Client name="Cursor">
            <p>
              Add this to <code className="font-mono">~/.cursor/mcp.json</code>, or to{' '}
              <code className="font-mono">.cursor/mcp.json</code> in a project. Cursor asks you to
              sign in the first time it connects.
            </p>
            <CodeBlock label={CURSOR_LABEL}>{CURSOR_CONFIG}</CodeBlock>
          </Client>
          <Client name="Any other MCP client">
            <p>
              A client that supports remote MCP servers over Streamable HTTP with OAuth connects the
              same way: give it the URL, sign in to Portofoliu, approve.
            </p>
          </Client>
        </Section>

        <Section title="What it can do">
          <div className="grid gap-4 sm:grid-cols-2">
            {CAPABILITIES.map((capability) => (
              <Card key={capability.label} className="px-5 py-4">
                <h3 className={KICKER}>{capability.label}</h3>
                <p className="mt-0.5 font-mono text-[11px] text-ink-faint">{capability.when}</p>
                <ul className="mt-3 space-y-1.5 text-sm leading-relaxed text-ink">
                  {capability.lines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
          <FinePrint>{SCOPE_NOTE}</FinePrint>
          <p className="mt-2 max-w-lg text-xs leading-relaxed text-ink-soft">{PROVIDER_NOTE}</p>
        </Section>

        <Section title="Disconnect">
          <p className="max-w-lg text-sm leading-relaxed text-ink-soft">{DISCONNECT_NOTE}</p>
          <p className="mt-3 text-sm text-ink-soft">
            <AccentLink to="/settings">Open Settings</AccentLink>
          </p>
          <p className="mt-5 max-w-lg text-xs leading-relaxed text-ink-soft">
            Need help connecting an assistant? Write to{' '}
            <AccentLink href={`mailto:${SUPPORT_ADDRESS}`}>{SUPPORT_ADDRESS}</AccentLink>.
          </p>
        </Section>

        <footer className="mt-auto border-t border-hairline py-6">
          <Colophon />
        </footer>
      </div>
    </main>
  )
}
