import { useEffect, useState } from 'react'
import { holdsSent, type OpenedDraft, type SaveBody, shouldFollow } from '@/lib/drafts'

/**
 * An editor's draft, with the stored version it was opened on. `readDraft` turns a draft into what
 * to save: its changes from an opened one, or all of it.
 */
export function useDraft<T extends object>(
  blank: T,
  stored: OpenedDraft<T> | null,
  readDraft: (draft: T, opened: T | null) => SaveBody,
) {
  const [opened, setOpened] = useState<OpenedDraft<T> | null>(stored)
  const [draft, setDraft] = useState<T>(stored?.draft ?? blank)
  const [sent, setSent] = useState<readonly T[]>([])

  useEffect(() => {
    if (stored === null) {
      return
    }
    // The answer to a save was lost, and here is the record as that save left it. The draft stays,
    // even one put back as it was: whatever differs from this version is still to save.
    const own =
      stored.updatedAt !== opened?.updatedAt &&
      sent.some((earlier) => holdsSent(readDraft(earlier, stored.draft)))
    if (own) {
      setOpened(stored)
      setSent([])
    } else if (shouldFollow(stored, opened, draft)) {
      setOpened(stored)
      setDraft(stored.draft)
    }
  }, [stored, opened, draft, sent, readDraft])

  return {
    draft,
    opened,
    update: (patch: Partial<T>) => setDraft((prev) => ({ ...prev, ...patch })),
    /** What to save now. A draft that can be saved is remembered as sent. */
    read: (): SaveBody => {
      const now = readDraft(draft, opened?.draft ?? null)
      if (now.ok) {
        setSent((earlier) => [...earlier, draft])
      }
      return now
    },
  }
}
