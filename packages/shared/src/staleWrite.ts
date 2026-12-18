/**
 * Sent with an editor's save: the `updatedAt` the row had when the form was opened. The CMS
 * refuses the update with 409 when the row has been saved since, so a second tab cannot silently
 * undo the first. A write without it is not checked.
 */
export const EXPECTED_UPDATED_AT_HEADER = 'X-Expected-Updated-At'

/** The 409 body carries the row's current `updatedAt` here, so the editor can offer to save over it. */
export const CURRENT_UPDATED_AT = 'currentUpdatedAt'
