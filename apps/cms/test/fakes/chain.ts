import type {
  CollectionBeforeDeleteHook,
  CollectionBeforeValidateHook,
  CollectionConfig,
  PayloadRequest,
} from 'payload'

const runChain = async (
  hooks: readonly CollectionBeforeDeleteHook[],
  id: number,
  req: PayloadRequest,
): Promise<void> => {
  for (const hook of hooks) {
    await hook({ id, req } as unknown as Parameters<CollectionBeforeDeleteHook>[0])
  }
}

interface Save {
  readonly data: Record<string, unknown>
  readonly originalDoc?: Record<string, unknown> | undefined
}

/** Runs every beforeValidate hook of the collection, each on what the one before it returned. */
const beforeValidate = async (
  collection: CollectionConfig,
  req: PayloadRequest,
  { data, originalDoc }: Save,
): Promise<Record<string, unknown>> => {
  let row = data
  for (const hook of collection.hooks?.beforeValidate ?? []) {
    row =
      (await hook({
        collection,
        context: req.context,
        data: row,
        operation: originalDoc === undefined ? 'create' : 'update',
        originalDoc,
        req: { ...req, headers: new Headers() },
      } as unknown as Parameters<CollectionBeforeValidateHook>[0])) ?? row
  }
  return row
}

export { beforeValidate, runChain }
