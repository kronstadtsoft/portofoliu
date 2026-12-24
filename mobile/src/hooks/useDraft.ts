import { useEffect, useState } from 'react'
import { type OpenedDraft, shouldFollow } from '@/lib/drafts'

/** An editor's draft, with the stored version it was opened on. */
export function useDraft<T extends object>(blank: T, stored: OpenedDraft<T> | null) {
  const [opened, setOpened] = useState<OpenedDraft<T> | null>(stored)
  const [draft, setDraft] = useState<T>(stored?.draft ?? blank)

  useEffect(() => {
    if (stored !== null && shouldFollow(stored, opened, draft)) {
      setOpened(stored)
      setDraft(stored.draft)
    }
  }, [stored, opened, draft])

  return {
    draft,
    opened,
    update: (patch: Partial<T>) => setDraft((prev) => ({ ...prev, ...patch })),
  }
}
