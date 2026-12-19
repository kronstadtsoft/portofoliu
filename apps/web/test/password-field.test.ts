import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PasswordField } from '../app/components/password-field'

const render = (autoComplete: 'current-password' | 'new-password'): string =>
  renderToStaticMarkup(
    createElement(PasswordField, { label: 'Password', name: 'password', autoComplete }),
  )

describe('PasswordField', () => {
  it('tells a password manager the length rule when it asks for a new password', () => {
    expect(render('new-password')).toContain('passwordrules="minlength: 12; maxlength: 128;"')
  })

  it('leaves the rule off a field that asks for the password already set', () => {
    expect(render('current-password')).not.toContain('passwordrules')
  })
})
