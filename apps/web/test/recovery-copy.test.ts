import { type ComponentType, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createRoutesStub } from 'react-router'
import { describe, expect, it } from 'vitest'
import ForgotPassword from '../app/routes/forgot-password'
import Signup from '../app/routes/signup'
import Verify from '../app/routes/verify'

const render = (
  path: string,
  Screen: unknown,
  loaderData: Record<string, unknown>,
  actionData?: Record<string, unknown>,
): string => {
  const Stub = createRoutesStub([
    {
      path,
      Component: () =>
        createElement(Screen as ComponentType<Record<string, unknown>>, { actionData, loaderData }),
    },
  ])
  return renderToStaticMarkup(createElement(Stub, { initialEntries: [path] }))
    .replaceAll(/<[^>]+>/g, ' ')
    .replaceAll(/\s+/g, ' ')
}

describe('what a recovery screen promises once a link was asked for', () => {
  it('never promises a new mail, since one goes out at most every ten minutes', () => {
    const forgot = render('/forgot-password', ForgotPassword, { sent: true, siteKey: null })
    const verify = render('/verify', Verify, {
      hasToken: false,
      link: null,
      resent: true,
      siteKey: null,
    })

    for (const screen of [forgot, verify]) {
      expect(screen).toContain('in its inbox or on its way')
      expect(screen).toContain('at most every ten minutes, so look for an earlier one too')
      expect(screen).not.toMatch(/has just been sent|a link is on its way to it|an hour from now/)
    }
  })

  it('does not say a second sign-up link was sent when the spacing may have held it back', () => {
    const screen = render(
      '/signup',
      Signup,
      { next: null, siteKey: null },
      { again: true, email: 'ana@example.invalid', outcome: 'sent' },
    )

    expect(screen).toContain('if one went out in the last ten minutes no new one was sent')
  })
})
