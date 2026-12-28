import { useEffect, useState } from 'react'
import { said } from '../i18n/text'
import { COPIED_LABEL, COPY_LABEL } from '../lib/assistant'
import { Button } from './ui'

const COPIED_FOR_MS = 2000

export function CopyButton({ value }: { value: string }) {
  const [mounted, setMounted] = useState(false)
  const [copied, setCopied] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!mounted) {
    return null
  }
  const copy = () => {
    navigator.clipboard.writeText(value).then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), COPIED_FOR_MS)
      },
      () => undefined,
    )
  }
  const label = copied ? COPIED_LABEL : COPY_LABEL
  return (
    <Button type="button" variant="quiet" onClick={copy}>
      <span aria-live="polite">{said(label)}</span>
    </Button>
  )
}
