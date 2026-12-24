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
  const [sent, setSent] = useState<T | null>(null)

  useEffect(() => {
    if (stored === null) {
      return
    }
    if (shouldFollow(stored, opened, draft)) {
      setOpened(stored)
      setDraft(stored.draft)
    } else if (sent !== null && stored.updatedAt !== opened?.updatedAt) {
      // The answer to a save was lost, and here is the record as that save left it. Whatever the
      // member typed since is a change from this version.
      if (holdsSent(readDraft(sent, stored.draft))) {
        setOpened(stored)
      }
    }
  }, [stored, opened, draft, sent, readDraft])

  return {
    draft,
    opened,
    update: (patch: Partial<T>) => setDraft((prev) => ({ ...prev, ...patch })),
    /** What to save now. The draft is remembered as sent. */
    read: (): SaveBody => {
      setSent(draft)
      return readDraft(draft, opened?.draft ?? null)
    },
  }
}
