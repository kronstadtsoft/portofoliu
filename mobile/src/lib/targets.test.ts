import { expect, test } from 'bun:test'
import { readTargetsDraft, targetsDraftOf } from './targets'

const EMPTY = targetsDraftOf(null, null, ',')

test('opens with the shares that are set, as this phone types them', () => {
  expect(targetsDraftOf({ equities: 62.5, cash: 37.5 }, 5, ',')).toMatchObject({
    equities: '62,5',
    cash: '37,5',
    gold: '',
    driftPoints: '5',
  })
})

test('sends only the categories that have a share', () => {
  expect(readTargetsDraft({ ...EMPTY, equities: '62,5', cash: '37,5', gold: '0' }, ',')).toEqual({
    ok: true,
    body: { allocationTargets: { equities: 62.5, cash: 37.5 }, driftPoints: null },
  })
})

test('says what the shares add up to when it is not the whole', () => {
  expect(readTargetsDraft({ ...EMPTY, equities: '60', cash: '30' }, ',')).toEqual({
    ok: false,
    sum: 90,
  })
})

test('marks a share that cannot be read, is below zero or is above the whole', () => {
  expect(readTargetsDraft({ ...EMPTY, equities: 'x', cash: '-5', gold: '100,03' }, ',')).toEqual({
    ok: false,
    problems: { equities: 'number', cash: 'negative', gold: 'over-100' },
  })
})

test('takes a distance from the target in whole points from 1 to 50', () => {
  const draft = { ...EMPTY, equities: '100' }
  expect(readTargetsDraft({ ...draft, driftPoints: '5' }, ',')).toMatchObject({
    body: { driftPoints: 5 },
  })
  for (const driftPoints of ['0', '51', '2,5', '-3', 'x']) {
    expect(readTargetsDraft({ ...draft, driftPoints }, ',')).toEqual({
      ok: false,
      problems: { driftPoints: 'drift-points' },
    })
  }
})
