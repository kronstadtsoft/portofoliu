import { MCP_URL } from '@portfolio/shared'
import { CopyButton } from '../components/copy-button'
import { Step } from '../components/onboarding'
import { RouteErrorBoundary } from '../components/route-error'
import { AccentLink, Card, CODE_VALUE, KICKER, Notice, PageHeading } from '../components/ui'
import { connectionQuery, hasConnection } from '../lib/api-keys'
import {
  ADDRESS_LABEL,
  ADDRESS_NOTE,
  ASK_LABEL,
  ASSISTANT_KICKER,
  ASSISTANT_LEDE,
  ASSISTANT_TITLE,
  CAN_LABEL,
  CAN_READ,
  CAN_WRITE,
  CANNOT,
  CLAUDE_DIRECTORY_LABEL,
  CLAUDE_DIRECTORY_NOTE,
  CLAUDE_DIRECTORY_URL,
  CONNECTED_NOTE,
  DISCONNECT_LABEL,
  DISCONNECT_LINK,
  DISCONNECT_NOTE,
  EXAMPLES,
  SAME_ACCOUNT_NOTE,
  SCOPE_NOTE,
  STEPS,
  STEPS_LABEL,
  TESTED_NOTE,
} from '../lib/assistant'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import type { Route } from './+types/assistant'

const FINE_PRINT = 'max-w-lg text-xs leading-relaxed text-ink-soft'

const ASK_EXPIRED_NOTE =
  'Your membership is ready. The connection request from your assistant expired while you were ' +
  'setting your password. Go back to your assistant and press Connect again.'

export function meta() {
  return [{ title: `${ASSISTANT_TITLE} — Portofoliu` }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const now = new Date()
  const keyPage = await cmsReader(env, request).read(connectionQuery(now))
  return {
    connected: hasConnection(keyPage, now),
    askExpired: new URL(request.url).searchParams.get('ask') === 'expired',
  }
}

export const ErrorBoundary = RouteErrorBoundary

export default function Assistant({ loaderData }: Route.ComponentProps) {
  return (
    <div className="max-w-xl space-y-7">
      <PageHeading kicker={ASSISTANT_KICKER} title={ASSISTANT_TITLE} />
      <p className="max-w-lg text-sm leading-relaxed text-ink-soft">{ASSISTANT_LEDE}</p>

      {loaderData.askExpired ? <Notice title="Connect again">{ASK_EXPIRED_NOTE}</Notice> : null}
      {loaderData.connected ? <Notice>{CONNECTED_NOTE}</Notice> : null}

      <Card className="px-5 py-4">
        <p className={KICKER}>Official Claude connector</p>
        <p className="mt-2 max-w-lg text-sm leading-relaxed text-ink-soft">
          {CLAUDE_DIRECTORY_NOTE}
        </p>
        <p className="mt-3 text-sm">
          <AccentLink href={CLAUDE_DIRECTORY_URL} external={true}>
            {CLAUDE_DIRECTORY_LABEL}
          </AccentLink>
        </p>
      </Card>

      <Card className="px-5 py-4">
        <p className={KICKER}>{ADDRESS_LABEL}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <code className={`flex-1 ${CODE_VALUE}`}>{MCP_URL}</code>
          <CopyButton value={MCP_URL} />
        </div>
        <p className="mt-2 max-w-md text-xs leading-relaxed text-ink-soft">{ADDRESS_NOTE}</p>
      </Card>

      <section>
        <p className={KICKER}>{STEPS_LABEL}</p>
        <ol className="mt-5 space-y-6">
          {STEPS.map((step, index) => (
            <Step key={step.title} step={index + 1} done={false} title={step.title}>
              {step.body}
            </Step>
          ))}
        </ol>
        <p className={`mt-5 ${FINE_PRINT}`}>{SAME_ACCOUNT_NOTE}</p>
        <p className={`mt-2 ${FINE_PRINT}`}>{SCOPE_NOTE}</p>
      </section>

      <Card className="divide-y divide-hairline">
        <div className="px-5 py-4">
          <p className={KICKER}>{CAN_LABEL}</p>
          <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-ink">
            <li>{CAN_READ}</li>
            <li>{CAN_WRITE}</li>
          </ul>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">{CANNOT}</p>
        </div>
        <div className="px-5 py-4">
          <p className={KICKER}>{ASK_LABEL}</p>
          <ul className="mt-2 space-y-2">
            {EXAMPLES.map((example) => (
              <li
                key={example}
                className="border-l border-hairline pl-3 text-sm leading-relaxed text-ink"
              >
                "{example}"
              </li>
            ))}
          </ul>
        </div>
      </Card>

      <section className="border-t border-hairline pt-7">
        <h2 className="font-display text-xl font-medium tracking-tightest">{DISCONNECT_LABEL}</h2>
        <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-ink-soft">{DISCONNECT_NOTE}</p>
        <p className="mt-3 text-sm text-ink-soft">
          <AccentLink to="/settings">{DISCONNECT_LINK}</AccentLink>
        </p>
      </section>

      <p className="text-xs text-ink-faint">{TESTED_NOTE}</p>
    </div>
  )
}
