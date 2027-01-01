import type { McpServer } from '@modelcontextprotocol/server'
import {
  type AllocationTargets,
  CATEGORY_KEYS,
  CATEGORY_KINDS,
  type CategoryKey,
  readTargets,
  SUPPORT_ADDRESS,
  sumOfTargets,
  targetsAddUp,
} from '@portfolio/shared'
import { z } from 'zod'
import type { KeyedCms } from '../cms'
import { asNumber, asRecord } from '../json'
import { answering, BadInput, WRITING } from '../shape'
import { writeTool } from './metadata'
import { writeOutput } from './outputs'
import { write } from './writing'

const NO_SETTINGS =
  'Nothing was saved: this ledger has no settings, and neither the member nor you can create ' +
  `them. Do not try again. The member can write to ${SUPPORT_ADDRESS} to have them added.`

const share = (key: CategoryKey) =>
  z
    .number()
    .min(0)
    .max(100)
    .optional()
    .describe(`Percent for ${CATEGORY_KINDS[key].join(', ')}. Omit or 0 for none.`)

const sharesArg = z.strictObject({
  equities: share('equities'),
  property: share('property'),
  bonds: share('bonds'),
  gold: share('gold'),
  cash: share('cash'),
  crypto: share('crypto'),
  other: share('other'),
} satisfies Record<CategoryKey, z.ZodType>)

const chosen = (shares: z.infer<typeof sharesArg>): AllocationTargets => {
  const targets = Object.fromEntries(
    CATEGORY_KEYS.flatMap((key) => {
      const percent = shares[key] ?? 0

      return percent > 0 ? [[key, percent]] : []
    }),
  )

  if (!targetsAddUp(targets)) {
    throw new BadInput(
      `Nothing was saved: the shares add up to ${sumOfTargets(targets)}%, not 100%. Ask the ` +
        'member how to share out the difference.',
    )
  }

  return targets
}

const targetsOf = (record: Record<string, unknown> | null) =>
  readTargets(record?.['allocationTargets'])

const registerTargetsTool = (server: McpServer, cms: KeyedCms): void => {
  server.registerTool(
    'set_allocation_targets',
    {
      ...writeTool('Set or remove the allocation targets', false),
      description:
        'Set the share of everything owned that the member wants in each category, in percent. ' +
        'The shares must come from the member and add up to 100: do not suggest or complete ' +
        'them. The set given replaces the whole earlier set, so send every category, not only ' +
        'the one that changes. Pass `targets: null` to remove the targets. `previousTargets` in ' +
        'the answer is what they were before. portfolio_summary shows the present targets and the ' +
        'distance from them: read it before you repeat a call that got no answer. Its null can ' +
        'also mean that nothing owned has a value yet. Debts are left out. This buys and sells nothing.',
      outputSchema: writeOutput,
      inputSchema: z.strictObject({
        targets: sharesArg
          .nullable()
          .describe('The whole set of shares, or null to remove the targets.'),
      }),
    },
    async ({ targets }) =>
      answering(async () => {
        const allocationTargets = targets === null ? null : chosen(targets)
        const stored = asRecord(await cms.read('/api/user-settings/mine'))
        const id = asNumber(stored?.['id'])

        if (id === null) {
          throw new BadInput(NO_SETTINGS)
        }

        return write(cms, {
          slug: 'user-settings',
          id,
          fields: { allocationTargets },
          read: (record) => [{ id, targets: targetsOf(record) }],
          extra: () => ({ previousTargets: targetsOf(stored) }),
        })
      }, WRITING),
  )
}

export { registerTargetsTool }
