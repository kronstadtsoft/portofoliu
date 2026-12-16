import type { CollectionBeforeDeleteHook, PayloadRequest } from 'payload'

const runChain = async (
  hooks: readonly CollectionBeforeDeleteHook[],
  id: number,
  req: PayloadRequest,
): Promise<void> => {
  for (const hook of hooks) {
    await hook({ id, req } as unknown as Parameters<CollectionBeforeDeleteHook>[0])
  }
}

export { runChain }
