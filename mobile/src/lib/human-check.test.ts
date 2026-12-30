import { describe, expect, test } from 'bun:test'
import { humanCheckUrl, mayLoadInCheck, readHumanCheck } from './human-check'

const PAGE = humanCheckUrl('https://portofoliu.app', 'dark')

describe('the human check inside the app', () => {
  test('opens the check page of the server the person signs in to', () => {
    expect(PAGE).toBe('https://portofoliu.app/human-check?theme=dark')
  })

  test('loads the check and its frames, and nothing else', () => {
    for (const url of [
      PAGE,
      'about:blank',
      'about:srcdoc',
      'https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile',
    ]) {
      expect(mayLoadInCheck(url, PAGE)).toBe(true)
    }
    for (const url of [
      'https://portofoliu.app/login',
      'https://portofoliu.app/human-check-2',
      'https://challenges.cloudflare.com.example.invalid/',
      'https://www.cloudflare.com/privacypolicy/',
      'javascript:alert(1)',
    ]) {
      expect(mayLoadInCheck(url, PAGE)).toBe(false)
    }
  })

  test('takes a token or a failure from the server only', () => {
    expect(readHumanCheck('{"token":"abc"}', PAGE, PAGE)).toEqual({ kind: 'passed', token: 'abc' })
    expect(readHumanCheck('{"failed":true}', PAGE, PAGE)).toEqual({ kind: 'failed' })
    // Android gives the sender's origin, not its address.
    expect(readHumanCheck('{"token":"abc"}', 'https://portofoliu.app', PAGE)).toEqual({
      kind: 'passed',
      token: 'abc',
    })
    for (const sender of ['https://example.invalid/', 'https://challenges.cloudflare.com', '']) {
      expect(readHumanCheck('{"token":"abc"}', sender, PAGE)).toBeNull()
    }
    for (const noise of ['', 'null', '{}', '{"token":""}', '{"token":7}']) {
      expect(readHumanCheck(noise, PAGE, PAGE)).toBeNull()
    }
  })
})
