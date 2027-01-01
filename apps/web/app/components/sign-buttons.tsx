import type { KeyboardEvent, RefObject } from 'react'
import { phrase, said, t } from '../i18n/text'
import { type Sign, signed } from '../lib/signs'

const BUTTONS: readonly { readonly sign: Sign; readonly label: string; readonly look?: string }[] =
  [
    { sign: 'bold', label: phrase('Bold'), look: 'font-semibold' },
    { sign: 'italic', label: phrase('Italic'), look: 'italic' },
    { sign: 'heading', label: phrase('Heading') },
    { sign: 'bullets', label: phrase('List') },
    { sign: 'numbers', label: phrase('Numbered list') },
    { sign: 'quote', label: phrase('Quote') },
    { sign: 'link', label: phrase('Link') },
  ]

const KEYS: Readonly<Record<string, Sign>> = { b: 'bold', i: 'italic' }

function write(area: HTMLTextAreaElement, sign: Sign): void {
  const change = signed(area.value, sign, area.selectionStart, area.selectionEnd)
  area.focus()
  area.setSelectionRange(change.from, change.to)
  // The only way to change a box that the browser's own undo can take back.
  const done =
    change.text === ''
      ? document.execCommand('delete')
      : document.execCommand('insertText', false, change.text)
  if (!done) {
    area.setRangeText(change.text)
  }
  area.setSelectionRange(change.start, change.end)
}

/** Ctrl or Command with B and I, as in any editor. */
export function signKeys(event: KeyboardEvent<HTMLTextAreaElement>): void {
  const sign = KEYS[event.key.toLowerCase()]
  if (sign !== undefined && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
    event.preventDefault()
    write(event.currentTarget, sign)
  }
}

/** The buttons over a longer text. Each one puts in the signs that a member could also type. */
export function SignButtons({ area }: { area: RefObject<HTMLTextAreaElement | null> }) {
  return (
    <fieldset className="mb-1.5 flex flex-wrap gap-1 border-0 p-0" aria-label={t('Formatting')}>
      {BUTTONS.map(({ sign, label, look = '' }) => (
        <button
          key={sign}
          type="button"
          onClick={() => {
            if (area.current !== null) {
              write(area.current, sign)
            }
          }}
          className={`min-h-8 rounded-md border border-hairline px-2.5 text-xs text-ink-soft transition-colors hover:border-accent hover:text-ink ${look}`}
        >
          {said(label)}
        </button>
      ))}
    </fieldset>
  )
}
