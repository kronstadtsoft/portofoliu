import { describe, expect, it } from 'vitest'
import {
  MAX_PASSWORD_LENGTH,
  normalisePassword,
  passwordProblem,
  SHORT_PASSWORD_MESSAGE,
} from '../src/password'

const member = { email: 'ana.popescu@example.ro', name: 'Ana Popescu' }

const refusedFor = (password: string, context = member) => passwordProblem(password, context)

describe('passwordProblem', () => {
  it.each([
    'correct horse battery staple',
    'Tr0ub4dor&3 at the harbour',
    'my quiet ledger of 7 islands',
    'e2e-tenant-password-2026',
    'scratch-tenant-2026-second',
    'mâine plouă peste Brașov',
    'kx9#mQ2v!pLz',
  ])('accepts %s', (password) => {
    expect(refusedFor(password)).toBeNull()
  })

  it('counts characters, not bytes, against both limits', () => {
    expect(refusedFor('short one')).toBe(SHORT_PASSWORD_MESSAGE)
    expect(refusedFor('ăîșțâ ăîșțâ ă')).not.toBe(SHORT_PASSWORD_MESSAGE)
    expect(refusedFor('x'.repeat(MAX_PASSWORD_LENGTH + 1))).toMatch(/at most 128/)
  })

  it.each([
    ['aaaaaaaaaaaa', /too few different/],
    ['abababababab', /too few different/],
    ['abcdefghijklm', /run or a repeat/],
    ['123456789012', /run or a repeat/],
    ['qwertyuiop12', /run or a repeat/],
    ['1qaz2wsx3edc', /run or a repeat/],
    ['zyxwvutsrqpo', /run or a repeat/],
    ['xkcd-xkcd-xkcd', /run or a repeat/],
    ['19842019!abc', /run or a repeat/],
    ['password1234', /common passwords/],
    ['P@ssw0rd2024!', /common passwords/],
    ['iloveyou2020', /common passwords/],
    ['parola123456', /common passwords/],
    ['ana.popescu99', /email address/],
    ['popescu-1990!', /email address/],
    ['Portofoliu2026', /name Portofoliu/],
    ['my portfolio!', /name Portofoliu/],
  ])('refuses %s', (password, reason) => {
    expect(refusedFor(password)).toMatch(reason)
  })

  it('names the person when the password is built from their name', () => {
    expect(passwordProblem('vasilescu1987!', { name: 'Ion Vasilescu' })).toMatch(/your name/)
  })

  it('normalises compatibility forms, so one password typed two ways is one password', () => {
    expect(normalisePassword('ﬁle cabinet')).toBe('file cabinet')
    expect(normalisePassword('café society')).toBe(normalisePassword('café society'))
  })
})
