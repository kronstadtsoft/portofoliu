import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { FailureNotice } from '../app/components/form'
import {
  type FormFailure,
  failureLines,
  failureText,
  payloadErrors,
} from '../app/lib/payload-errors'

const render = (failure: FormFailure): string =>
  renderToStaticMarkup(createElement(FailureNotice, { failure }))

describe('FailureNotice', () => {
  it('shows a field error no input on the page renders, such as scenarios or account', () => {
    const failure = payloadErrors(
      {
        errors: [
          {
            message: 'The following field is invalid: scenarios',
            data: { errors: [{ path: 'account', message: 'That account is archived.' }] },
          },
        ],
      },
      'fallback',
    )
    expect(render(failure)).toContain('That account is archived.')
  })

  it('lists every message once, the general one first', () => {
    const failure = {
      message: 'Not saved.',
      fields: { a: 'Fix a.', b: 'Fix b.', c: 'Fix a.' },
    }
    expect(failureLines(failure)).toEqual(['Not saved.', 'Fix a.', 'Fix b.'])
    expect(failureText(failure, 'fallback')).toBe('Not saved. Fix a. Fix b.')
    const html = render(failure)
    expect(html).toContain('<li>Fix a.</li><li>Fix b.</li>')
  })

  it('renders nothing when nothing was refused', () => {
    expect(render({ message: null, fields: {} })).toBe('')
    expect(failureText({ message: null, fields: {} }, 'fallback')).toBe('fallback')
  })
})

const SOURCES: Record<string, string> = import.meta.glob(
  ['../app/routes/*.{ts,tsx}', '../app/components/*.tsx', '../app/lib/*.ts'],
  { eager: true, import: 'default', query: '?raw' },
)

// Each reads a failure's message on purpose: the tag remap keeps it while it moves a field
// error, and the password form turns a known refusal code into its own field error.
const READS_MESSAGE = new Set([
  '../app/lib/payload-errors.ts',
  '../app/lib/research-write.server.ts',
  '../app/lib/settings-write.server.ts',
])

const files = Object.keys(SOURCES)

describe('every form shows the whole refusal', () => {
  it('reads the app source', () => {
    expect(files.length).toBeGreaterThan(100)
  })

  it.each(files.filter((file) => !READS_MESSAGE.has(file)))(
    '%s never shows a failure by its general message alone',
    (file) => {
      expect(SOURCES[file]).not.toMatch(/failure\??\.message/u)
    },
  )

  it.each(files.filter((file) => file.includes('/routes/')))(
    '%s renders no FormNotice from a failure',
    (file) => {
      expect(SOURCES[file]).not.toMatch(/<FormNotice message=\{[^}]*\.message\}/u)
    },
  )
})
