import { Form, useLocation, useSearchParams } from 'react-router'
import { UNSAVED_PARAM } from '../lib/sample/notice'
import { AccentLink, Button, ButtonLink } from './ui'

const ABOUT =
  'Every company, price and account here is invented. Look around as much as you like: nothing you change is saved.'

const UNSAVED =
  'That was not saved, because this is a sample. Sign up free to keep a portfolio of your own.'

/** Sits above every page of the sample ledger, with the ways out of it. */
export function SampleBanner() {
  const [params] = useSearchParams()
  const { pathname } = useLocation()
  const words = params.get(UNSAVED_PARAM) === null ? ABOUT : UNSAVED
  return (
    <section
      aria-label="Sample portfolio"
      data-print="hide"
      className="mb-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-md border border-hairline bg-accent-wash px-5 py-4"
    >
      <div className="max-w-lg text-sm leading-relaxed">
        <p className="font-medium">You are in a sample portfolio</p>
        <p role="status" className="text-ink-soft">
          {words}
        </p>
        <p className="mt-1">
          <AccentLink to={`/login?next=${encodeURIComponent(pathname)}`}>
            Already a member? Sign in
          </AccentLink>
        </p>
      </div>
      <Form method="post" action="/sample" className="flex flex-wrap items-center gap-3">
        <ButtonLink to="/signup">Sign up free</ButtonLink>
        <Button variant="quiet">Leave the sample</Button>
      </Form>
    </section>
  )
}
