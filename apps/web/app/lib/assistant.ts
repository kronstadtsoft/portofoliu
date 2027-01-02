import { phrase } from '../i18n/text'

export interface SetupStep {
  readonly title: string
  readonly body: string
}

export const ASSISTANT_KICKER = phrase('Set up once')

export const ASSISTANT_TITLE = phrase('Connect your assistant')

export const ASSISTANT_LEDE = phrase(
  'Connect Claude, ChatGPT or another MCP assistant once. Then tell it what you own and owe, and it records it here. Portofoliu keeps the record and shows the totals.',
)

export const ADDRESS_LABEL = phrase('Server address')

export const ADDRESS_NOTE = phrase('Paste this address where Claude asks for the connector URL.')

export const COPY_LABEL = phrase('Copy')

export const COPIED_LABEL = phrase('Copied')

export const CLAUDE_DIRECTORY_URL = 'https://claude.ai/directory/connectors/portofoliu'

export const CLAUDE_DIRECTORY_LABEL = phrase('Open Portofoliu in the Claude Connectors directory')

export const CLAUDE_DIRECTORY_NOTE = phrase(
  'Portofoliu is listed in the official Claude Connectors directory. Open it there, choose Connect, sign in to Portofoliu and approve.',
)

export const STEPS_LABEL = phrase('Or add it manually in Claude')

export const STEPS: readonly SetupStep[] = [
  {
    title: phrase('Open the connector settings.'),
    body: phrase(
      'In claude.ai or the Claude desktop app, open Customize (or Settings), then Connectors. Choose Add custom connector.',
    ),
  },
  {
    title: phrase('Name it, paste the address and add.'),
    body: phrase(
      'Name: Portofoliu. MCP server URL: the address above. Continue, leave the detected OAuth client settings (automatic registration or CIMD, and Sign in now when shown) unchanged, and confirm with Add.',
    ),
  },
  {
    title: phrase('Connect and approve.'),
    body: phrase(
      'Choose Connect next to Portofoliu if sign-in does not start automatically. Claude opens Portofoliu. Sign in if asked, review the approval screen, then approve.',
    ),
  },
  {
    title: phrase('Ask in a chat.'),
    body: phrase(
      'Start a new chat. If Portofoliu is off in the tools menu, turn it on. Then type a request.',
    ),
  },
]

export const SAME_ACCOUNT_NOTE = phrase(
  'A connector added on claude.ai is also in the Claude desktop app, on the same Claude account. Add it once.',
)

export const SCOPE_NOTE = phrase(
  'When Claude asks to read and write, the approval screen lets you allow reading and writing, allow reading only, or decline.',
)

export const CAN_LABEL = phrase('What Claude can do')

export const CAN_READ = phrase(
  'Read your net worth and daily history, accounts, holdings and debts, transactions and returns, the sectors, countries and companies you own, exchange rates, research notes in full, your calendar, price alerts and the price fetch log.',
)

export const CAN_WRITE = phrase(
  'With read and write: create and update accounts, holdings and debts, transactions, calendar entries, research notes (including the thesis, bull and bear case) and price alerts, set your allocation targets, import holdings and past transactions from a statement, and delete price alerts with confirmation.',
)

export const CANNOT = phrase('It cannot move money. It cannot reach any other member’s ledger.')

export const ASK_LABEL = phrase('Things to ask')

export const EXAMPLES: readonly string[] = [
  phrase('Record my mortgage: 180,000 EUR owed.'),
  phrase('Add 40 shares of ASML in my DEGIRO account.'),
  phrase('I sold 10 VWCE yesterday for 1,250 EUR. What did I earn on it?'),
  phrase('Note on ASML: buy below 600 EUR. Alert me when it gets there.'),
  phrase('What is my net worth, and which holdings have no price?'),
]

export const DISCONNECT_LABEL = phrase('Disconnect')

export const DISCONNECT_NOTE = phrase(
  'Open Settings. Under API keys, the connection is the key marked Connected application. Choose Remove, then confirm. Claude loses access at once. Removing the connector in Claude ends the key too.',
)

export const DISCONNECT_LINK = phrase('Open Settings')

export const CONNECTED_NOTE = phrase(
  'An AI assistant is connected to your membership. The key is listed in Settings under API keys.',
)

export const TESTED_NOTE = phrase(
  'Works with Claude, ChatGPT and other MCP clients that support remote Streamable HTTP with OAuth.',
)

export const ASSISTANT_SECTION_LEDE = phrase(
  'Connect Claude, ChatGPT or another MCP assistant to your membership. It records holdings, debts, transactions, accounts, research notes, calendar events, price alerts and allocation targets when you ask.',
)

export const ASSISTANT_SECTION_CONNECTED = phrase(
  'An AI assistant is connected. The key is listed under API keys below.',
)

export const CHATGPT_STEPS: readonly SetupStep[] = [
  {
    title: phrase('Open custom MCP servers.'),
    body: phrase(
      'In ChatGPT on the web, open Settings, then Apps, and choose Add custom MCP server. On a Business or Enterprise workspace, an admin or owner may need to enable or publish custom connectors first.',
    ),
  },
  {
    title: phrase('Create the connector.'),
    body: phrase(
      'Name: Portofoliu. MCP server URL: the address above. Authentication: OAuth. Confirm that you trust the server, then choose Create.',
    ),
  },
  {
    title: phrase('Install, sign in and approve.'),
    body: phrase(
      'Choose Install (or Connect). ChatGPT opens Portofoliu. Sign in if asked, review the requested access on the approval screen, then approve.',
    ),
  },
  {
    title: phrase('Use it in a chat.'),
    body: phrase(
      'Start a new chat, make sure Portofoliu is enabled in the chat tools menu, and ask about your ledger.',
    ),
  },
]

export const CHATGPT_NOTE = phrase(
  'ChatGPT renames these menus from time to time. If a label does not match, look for custom connectors or MCP in its settings.',
)
