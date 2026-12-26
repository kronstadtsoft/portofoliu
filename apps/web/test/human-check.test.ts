import { describe, expect, it } from 'vitest'
import { humanCheckPage } from '../app/lib/human-check.server'

type Options = Record<string, unknown> & {
  callback: (token: string) => void
  'error-callback': (code: string) => void
  'unsupported-callback': () => void
}

/** Runs the page's script with a stand-in widget and returns what it told the app. */
function open(render?: () => void) {
  const page = humanCheckPage({ siteKey: 'key</script>', nonce: 'n0nce', theme: 'dark' })
  const code = /<script nonce="n0nce">([\s\S]*?)<\/script>/.exec(page)?.[1] ?? ''
  const told: unknown[] = []
  const script: { onload?: () => void; onerror?: () => void } = {}
  let options: Options | undefined
  const view = {
    ReactNativeWebView: { postMessage: (text: string) => told.push(JSON.parse(text)) },
    turnstile: {
      render: (_target: string, given: Options) => {
        render?.()
        options = given
      },
    },
  }
  const document = { createElement: () => script, head: { append: () => undefined } }
  new Function('window', 'document', code)(view, document)
  return { told, script, options: () => options as Options }
}

describe('the human check page for the app', () => {
  it('asks for the sign-in check and hands over its token', () => {
    const page = open()
    page.script.onload?.()

    expect(page.options()).toMatchObject({
      sitekey: 'key</script>',
      action: 'login',
      theme: 'dark',
    })
    page.options().callback('one-time')
    expect(page.told).toEqual([{ token: 'one-time' }])
  })

  it('lets the widget retry a passing fault before it gives up', () => {
    const page = open()
    page.script.onload?.()

    page.options()['error-callback']('300010')
    page.options()['error-callback']('300010')
    expect(page.told).toEqual([])
    page.options()['error-callback']('300010')
    expect(page.told).toEqual([{ failed: true }])
  })

  it('gives up at once when no retry can help', () => {
    const misconfigured = open()
    misconfigured.script.onload?.()
    misconfigured.options()['error-callback']('110200')

    const unsupported = open()
    unsupported.script.onload?.()
    unsupported.options()['unsupported-callback']()

    const blocked = open()
    blocked.script.onerror?.()

    const broken = open(() => {
      throw new Error('no widget')
    })
    broken.script.onload?.()

    for (const page of [misconfigured, unsupported, blocked, broken]) {
      expect(page.told).toEqual([{ failed: true }])
    }
  })
})
