import { expect, test } from 'bun:test'
import { readTargetsDraft, targetsDraftOf } from './targets'

const EMPTY = targetsDraftOf(null, ',')

test('opens with the shares that are set, as this phone types them', () => {
  expect(targetsDraftOf({ equities: 62.5, cash: 37.5 }, ',')).toMatchObject({
    equities: '62,5',
    cash: '37,5',
    gold: '',
  })
})

test('sends only the categories that have a share', () => {
  expect(readTargetsDraft({ ...EMPTY, equities: '62,5', cash: '37,5', gold: '0' }, ',')).toEqual({
    ok: true,
    body: { allocationTargets: { equities: 62.5, cash: 37.5 } },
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
