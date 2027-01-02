import { describe, expect, it } from 'vitest'
import { targetsDraft, targetsIn } from '../app/lib/targets'

type Typed = Readonly<Partial<Record<string, string>>>

const form = (values: Typed): FormData => {
  const data = new FormData()
  for (const [name, value] of Object.entries(values)) {
    data.set(name, value ?? '')
  }
  return data
}

describe('the targets form', () => {
  it('keeps only the categories that have a share', () => {
    expect(targetsIn(form({ equities: '62,5', bonds: '37.5', gold: '', cash: '0' }))).toEqual({
      ok: true,
      value: {
        allocationTargets: { equities: 62.5, bonds: 37.5 },
        driftPoints: null,
        driftEmail: false,
      },
    })
    expect(targetsIn(form({ equities: '100', driftPoints: '5' }))).toMatchObject({
      ok: true,
      value: { driftPoints: 5 },
    })
  })

  it.each<[Typed, string]>([
    [{ equities: '60', bonds: '30.5' }, 'The shares add up to 90.5%. Make them add up to 100%.'],
    [{}, 'The shares add up to 0%. Make them add up to 100%.'],
    [{ equities: '100', cash: '20' }, 'The shares add up to 120%. Make them add up to 100%.'],
  ])('refuses %j, saying what it adds up to', (values, message) => {
    expect(targetsIn(form(values))).toMatchObject({ ok: false, failure: { message } })
  })

  it.each<[Typed, string]>([
    [{ equities: '110' }, 'equities'],
    [{ equities: '110', bonds: '-10' }, 'equities'],
    [{ cash: '-5' }, 'cash'],
    [{ gold: 'ten' }, 'gold'],
    [{ equities: '100', driftPoints: '0' }, 'driftPoints'],
    [{ equities: '100', driftPoints: '2.5' }, 'driftPoints'],
    [{ equities: '100', driftEmail: 'true' }, 'driftPoints'],
  ])('points at the share that is wrong in %j', (values, field) => {
    expect(targetsIn(form(values))).toMatchObject({
      ok: false,
      failure: { fields: { [field]: expect.any(String) } },
    })
  })

  it('opens with the shares that are set', () => {
    expect(
      targetsDraft({ targets: { equities: 60, cash: 40 }, driftPoints: 5, driftEmail: true }),
    ).toMatchObject({
      equities: '60',
      gold: '',
      driftPoints: '5',
    })
    expect(targetsDraft({ targets: null, driftPoints: null, driftEmail: false })).toMatchObject({
      driftPoints: '',
    })
  })
})
