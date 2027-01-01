import { useEffect, useState } from 'react'
import { holdsSent, type OpenedDraft, rebased, type SaveBody, shouldFollow } from '@/lib/drafts'

/** What an editor's frame needs to know about its draft. */
export interface HeldDraft {
  /** The member changed something that is not saved. */
  readonly unsaved: boolean
  /** The ways on once the record has a newer version than the draft was opened on. */
  readonly newer: { readonly take: () => void; readonly keep: () => void } | null
}

/**
 * An editor's draft, with the stored version it was opened on. `readDraft` turns a draft into what
 * to save: its changes from an opened one, or all of it.
 */
export function useDraft<T extends object>(
  blank: T,
  stored: OpenedDraft<T> | null,
  readDraft: (draft: T, opened: T | null) => SaveBody,
  /** What a sent draft still has to save over a stored one, where `readDraft` cannot tell. */
  leftToSave = readDraft,
) {
  const [opened, setOpened] = useState<OpenedDraft<T> | null>(stored)
  const [edited, setDraft] = useState<T>(stored?.draft ?? blank)
  // A new record starts from the blank as it is now, since its currency can arrive after the form.
  const [typed, setTyped] = useState<Partial<T>>({})
  const draft = opened === null ? { ...blank, ...typed } : edited
  const [savedOver, setSavedOver] = useState<string | null>(null)
  const [sent, setSent] = useState<readonly T[]>([])

  useEffect(() => {
    if (stored === null) {
      return
    }
    // The answer to a save was lost, and here is the record as that save left it. The draft stays,
    // even one put back as it was: whatever differs from this version is still to save.
    const own =
      stored.updatedAt !== opened?.updatedAt &&
      sent.some((earlier) => holdsSent(leftToSave(earlier, stored.draft)))
    if (own) {
      setOpened(stored)
      setSent([])
    } else if (shouldFollow(stored, opened, draft, savedOver)) {
      setOpened(stored)
      setDraft(stored.draft)
    }
  }, [stored, opened, draft, sent, savedOver, leftToSave])

  const held: HeldDraft = {
    unsaved: JSON.stringify(draft) !== JSON.stringify(opened?.draft ?? blank),
    newer:
      stored === null || opened === null || stored.updatedAt === opened.updatedAt
        ? null
        : {
            take: () => {
              setOpened(stored)
              setDraft(stored.draft)
            },
            keep: () => {
              setOpened(stored)
              setDraft(rebased(draft, opened.draft, stored.draft))
            },
          },
  }

  return {
    draft,
    opened,
    held,
    update: (patch: Partial<T>) => {
      setTyped((prev) => ({ ...prev, ...patch }))
      setDraft((prev) => ({ ...prev, ...patch }))
    },
    /** For an editor that stays open: what was saved is no longer the member's change. */
    saved: () => {
      setOpened((from) => from && { ...from, draft })
      setSavedOver(stored?.updatedAt ?? null)
      setSent([])
    },
    /** What to save now. A draft that can be saved is remembered as sent. */
    read: (): SaveBody => {
      const now = readDraft(draft, opened?.draft ?? null)
      if (now.ok) {
        setSent((earlier) => [...earlier, draft])
        // A second try has to send the same record, so the blank can no longer change it.
        setTyped(draft)
      }
      return now
    },
  }
}
