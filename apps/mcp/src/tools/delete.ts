import type { McpServer } from '@modelcontextprotocol/server'
import { MEMBER_ALERT_QUOTA } from '@portfolio/shared'
import { z } from 'zod'
import type { KeyedCms } from '../cms'
import { writtenDoc } from '../json'
import { toAlert } from '../notes'
import { answering, BadInput } from '../shape'

const NOT_DELETED =
  'Deletion was refused. Access may have been revoked or approved for reading only. ' +
  'The rule may belong to another account, may never have existed or may already be gone. ' +
  'This is not evidence either way. Before retrying, read list_alerts to verify the rule.'

const UNCONFIRMED =
  'Nothing was deleted. Removing a price rule cannot be undone from this surface, so ' +
  'delete_alert needs `confirm` set to true in the same call. If the member only wants the ' +
  'rule to stop firing, set `active` to false with manage_alert instead and the rule stays ' +
  'on the account.'

const EVENTS_KEPT = 'Past events are kept. They remain in list_alerts with alertId null.'

const deleteAlert = async (cms: KeyedCms, id: number): Promise<unknown> => {
  const doc = writtenDoc(await cms.remove(`/api/alerts/${id}`))
  const mapped = doc === null ? [] : toAlert(doc)

  return {
    deleted: true,
    collection: 'alerts',
    id,
    doc: mapped[0] ?? null,
    note: EVENTS_KEPT,
  }
}

const registerDeleteTools = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'delete_alert',
    {
      title: 'Delete a price alert',
      annotations: {
        title: 'Delete a price alert',
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
      description:
        'Permanently delete the price alert with this `id` from list_alerts. After the user ' +
        'confirms that specific rule, `confirm` must be true. It defaults to false. ' +
        'Deletion cannot be undone. Past events remain with alertId null. This frees one ' +
        `place in the ${MEMBER_ALERT_QUOTA}-alert member quota. To pause the rule, use manage_alert ` +
        'with active set to false.',
      inputSchema: z.strictObject({
        id: z
          .number()
          .int()
          .positive()
          .describe('The alert to delete. Read it off list_alerts rather than guessing.'),
        confirm: z
          .boolean()
          .default(false)
          .describe(
            'Set to true only after the user confirms permanent deletion. Defaults to false.',
          ),
      }),
    },
    async ({ id, confirm }) =>
      answering(
        () => {
          if (!confirm) {
            throw new BadInput(UNCONFIRMED)
          }

          return deleteAlert(cms, id)
        },
        { forbidden: NOT_DELETED },
      ),
  )
}

export { registerDeleteTools }
