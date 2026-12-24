import type { ReactNode } from 'react'
import { ButtonLink, Card, KICKER } from './ui'

function Marker({ step, done }: { step: number; done: boolean }) {
  const tone = done ? 'border-accent bg-accent text-on-accent' : 'border-hairline text-ink-faint'
  return (
    <span
      aria-hidden={true}
      className={`grid size-7 shrink-0 place-items-center rounded-full border text-xs font-medium ${tone}`}
    >
      {done ? '✓' : String(step)}
    </span>
  )
}

export function Step({
  step,
  done,
  title,
  children,
  action,
}: {
  step: number
  done: boolean
  title: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <li className="flex gap-4">
      <Marker step={step} done={done} />
      <div className={done ? 'opacity-55' : ''}>
        <p className="font-display text-lg font-medium tracking-tightest">{title}</p>
        <p className="mt-1 max-w-md text-sm leading-relaxed text-ink-soft">{children}</p>
        {action === undefined ? null : <div className="mt-3">{action}</div>}
      </div>
    </li>
  )
}

export function StartYourLedger({
  hasAccounts,
  connected,
}: {
  hasAccounts: boolean
  connected: boolean
}) {
  return (
    <Card className="px-6 py-7 sm:px-8 sm:py-9">
      <p className={KICKER}>Start your ledger</p>
      <ol className="mt-6 space-y-8">
        <Step
          step={1}
          done={connected}
          title="Connect your assistant."
          action={
            connected ? (
              <ButtonLink to="/assistant" variant="quiet">
                Connected. See how to ask
              </ButtonLink>
            ) : (
              <ButtonLink to="/assistant">Connect an assistant</ButtonLink>
            )
          }
        >
          Let Claude, ChatGPT or another assistant do the typing. Connect it once, then tell it what
          you own and owe. It writes the ledger for you.
        </Step>
        <Step
          step={2}
          done={false}
          title="Or add a holding yourself."
          action={
            <div className="flex flex-wrap gap-2">
              <ButtonLink to="/holdings/new" variant="quiet">
                Add a holding
              </ButtonLink>
              <ButtonLink to="/holdings/import" variant="quiet">
                Import a list
              </ButtonLink>
            </div>
          }
        >
          A holding is one asset or one debt in your ledger: shares under a symbol, a flat, gold, or
          a mortgage. Enter a figure by hand when there is no symbol.
        </Step>
        <Step
          step={3}
          done={hasAccounts}
          title="Group them into accounts."
          action={
            hasAccounts ? (
              <ButtonLink to="/accounts" variant="quiet">
                Manage accounts
              </ButtonLink>
            ) : (
              <ButtonLink to="/accounts/new" variant="quiet">
                Create an account
              </ButtonLink>
            )
          }
        >
          Optional. An account is where a holding sits: a broker, a bank. Holdings you hold directly
          need no account.
        </Step>
      </ol>
    </Card>
  )
}
