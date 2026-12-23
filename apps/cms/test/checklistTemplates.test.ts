import { MAX_CHECKLIST_TEMPLATE_ITEMS, STARTER_CHECKLIST_TEMPLATES } from '@portfolio/shared'
import type { CollectionBeforeValidateHook } from 'payload'
import { describe, expect, it } from 'vitest'
import { provisionAccount } from '../src/auth/provision'
import { ChecklistTemplates } from '../src/collections/ChecklistTemplates'
import { MEMBER_DOCUMENT_QUOTAS } from '../src/hooks/quota'
import { createFakePayload, type OwnedRow } from './fakes/payload'

const BOB = 2

const template = (id: number, name: string, owner = BOB): OwnedRow => ({
  collection: 'checklist-templates',
  id,
  name,
  owner,
})

const provisioning = (rows: readonly OwnedRow[]) => {
  const fake = createFakePayload(rows, null)
  const run = async () => {
    await provisionAccount(BOB, fake.req)
  }
  const seeded = () => fake.creates.filter((call) => call.collection === 'checklist-templates')
  return { run, seeded }
}

describe('provisioning checklist-templates', () => {
  it('seeds both starter templates when an account first becomes usable', async () => {
    const { run, seeded } = provisioning([])

    await run()

    expect(seeded()).toHaveLength(STARTER_CHECKLIST_TEMPLATES.length)
    expect(seeded().map((call) => call.data['name'])).toEqual([
      'Quality compounder',
      'Downside-first',
    ])
    expect(seeded()[0]).toMatchObject({
      collection: 'checklist-templates',
      data: { owner: BOB },
      overrideAccess: true,
    })
  })

  it('copies the starter items rather than sharing the frozen seed array', async () => {
    const { run, seeded } = provisioning([])

    await run()

    const items = seeded()[0]?.data['items']

    expect(Array.isArray(items)).toBe(true)
    expect(items).not.toBe(STARTER_CHECKLIST_TEMPLATES[0]?.items)
    expect(items).toEqual([...(STARTER_CHECKLIST_TEMPLATES[0]?.items ?? [])])
  })

  it('seeds nothing when the account already owns a template', async () => {
    const { run, seeded } = provisioning([template(1, 'Something of my own')])

    await run()

    expect(seeded()).toHaveLength(0)
  })

  it('leaves another tenant’s templates out of the idempotency check', async () => {
    const { run, seeded } = provisioning([template(1, 'Alice’s own', 9)])

    await run()

    expect(seeded()).toHaveLength(STARTER_CHECKLIST_TEMPLATES.length)
  })
})

describe('ChecklistTemplates', () => {
  it('caps the item rows so a template cannot outgrow a note', () => {
    const items = ChecklistTemplates.fields.find(
      (field) => 'name' in field && field.name === 'items',
    )

    expect(items).toMatchObject({ type: 'array', maxRows: MAX_CHECKLIST_TEMPLATE_ITEMS })
  })

  it('gives every row an owner', () => {
    expect(
      ChecklistTemplates.fields.some((field) => 'name' in field && field.name === 'owner'),
    ).toBe(true)
  })

  it('refuses a template over the quota, and takes the one that reaches it', async () => {
    const quota = MEMBER_DOCUMENT_QUOTAS['checklist-templates']
    const create = async (held: number) => {
      const rows = Array.from({ length: held }, (_, index) => template(index + 1, `T${index}`))
      const { req } = createFakePayload(rows, { id: BOB, role: 'member', status: 'active' })
      for (const hook of ChecklistTemplates.hooks?.beforeValidate ?? []) {
        await hook({
          collection: ChecklistTemplates,
          context: req.context,
          data: { name: 'One more' },
          operation: 'create',
          req: { ...req, headers: new Headers() },
        } as unknown as Parameters<CollectionBeforeValidateHook>[0])
      }
    }

    await expect(create(quota - 1)).resolves.toBeUndefined()
    await expect(create(quota)).rejects.toThrow(`limit of ${quota} checklist templates`)
  })
})
