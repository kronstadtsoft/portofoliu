import { toHoldingLifecycle } from '@portfolio/shared'
import type { CollectionBeforeChangeHook } from 'payload'
import type { Holding } from '../payload-types'

const stampLifecycleChange: CollectionBeforeChangeHook<Holding> = ({ data, originalDoc }) => {
  const merged: Partial<Holding> = { ...originalDoc, ...data }
  const next = toHoldingLifecycle(merged.lifecycle)
  const previous = toHoldingLifecycle(originalDoc?.lifecycle)

  if (next === previous) {
    return { ...data, lifecycleChangedAt: originalDoc?.lifecycleChangedAt ?? null }
  }

  return { ...data, lifecycle: next, lifecycleChangedAt: new Date().toISOString() }
}

export { stampLifecycleChange }
