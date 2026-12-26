import { TURNSTILE_SCRIPT_URL, type TurnstileAction } from './turnstile'

const ACTION: TurnstileAction = 'login'

/**
 * A page with the Turnstile widget and nothing else, written by hand so that it opens fast and
 * carries no site chrome. It hands the token to the app through `ReactNativeWebView`, the only
 * reader; in a browser it shows the widget and does nothing with the result.
 */
export function humanCheckPage({
  siteKey,
  nonce,
  theme,
}: {
  readonly siteKey: string
  readonly nonce: string
  readonly theme: 'light' | 'dark'
}): string {
  const options = JSON.stringify({ sitekey: siteKey, action: ACTION, theme, size: 'flexible' })
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="${theme}">
<title>Human check — Portofoliu</title>
<style>html,body{margin:0;background:transparent}</style>
</head>
<body>
<div id="check"></div>
<script nonce="${nonce}">
const tell = (message) => window.ReactNativeWebView?.postMessage(JSON.stringify(message))
const failed = () => tell({ failed: true })
const script = document.createElement('script')
script.src = '${TURNSTILE_SCRIPT_URL}'
script.onerror = failed
script.onload = () => window.turnstile.render('#check', {
  ...${options.replaceAll('<', '\\u003c')},
  'response-field': false,
  callback: (token) => tell({ token }),
  'error-callback': failed,
})
document.head.append(script)
</script>
</body>
</html>
`
}
