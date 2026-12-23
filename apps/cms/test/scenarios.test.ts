import { afterAll, describe, expect, it, vi } from 'vitest'
import type { User } from '../src/payload-types'
import { realPayload } from './fakes/payloadConfig'

const { payload, sqlite } = await realPayload()

sqlite.exec(
  `INSERT INTO users (id, name, email, role, status, plan, _verified)
   VALUES (2, 'Bob', 'bob@example.invalid', 'member', 'active', 'free', 1)`,
)

const member: User & { collection: 'users' } = {
  ...(await payload.findByID({ collection: 'users', id: 2 })),
  collection: 'users',
}

afterAll(async () => {
  await payload.destroy()
  vi.unstubAllEnvs()
})

const scenario = (name: string, valuePerShare: number, probabilityPct: number) => ({
  name,
  valuePerShare,
  probabilityPct,
})

const TRIO = [scenario('Bear', 80, 25), scenario('Base', 150, 50), scenario('Bull', 220, 40)]

const asMember = () => ({ overrideAccess: false, user: member }) as const

const saveNote = (scenarios: typeof TRIO) =>
  payload.create({
    collection: 'research',
    data: { company: 'ASML', owner: member.id, scenarios, status: 'watchlist' },
    ...asMember(),
  })

describe('the scenario probabilities', () => {
  it('are saved as given when they do not sum to 100: the note reports the sum instead', async () => {
    const { id } = await saveNote(TRIO)
    const stored = await payload.findByID({ collection: 'research', id, ...asMember() })

    expect(stored.scenarios).toMatchObject(TRIO)
  })

  it.each([-1, 101])('are each bounded to 0..100, so %i is refused', async (probabilityPct) => {
    await expect(saveNote([scenario('Bear', 80, probabilityPct)])).rejects.toThrow(
      'Scenarios 1 > Probability %',
    )
  })

  it('survive a save that leaves them alone', async () => {
    const { id } = await saveNote(TRIO)
    await payload.update({
      collection: 'research',
      data: { company: 'ASML NV' },
      id,
      ...asMember(),
    })
    const stored = await payload.findByID({ collection: 'research', id, ...asMember() })

    expect(stored).toMatchObject({ company: 'ASML NV', scenarios: TRIO })
  })
})
