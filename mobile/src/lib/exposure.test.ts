import { describe, expect, test } from 'bun:test'
import { countryAliases, exposureKeysByLabel } from '@portfolio/shared'
import { holdsSent } from './drafts'
import { choicesFor, exposureDraftOf, exposureLeft, exposureSave, FORGET } from './exposure'

describe('the sectors and countries of a holding', () => {
  const opened = exposureDraftOf([
    { field: 'sectors', text: 'Energy 40', borrowed: true, options: null },
    { field: 'countries', text: '', borrowed: false, options: null },
  ])

  test('sends nothing when nothing changed', () => {
    expect(exposureSave(opened, opened)).toEqual({ ok: true, body: {} })
    expect(exposureSave(opened, null)).toEqual({ ok: true, body: {} })
  })

  test('sends both lists, with the lent one as it was opened', () => {
    expect(exposureSave({ ...opened, countries: 'JP' }, opened)).toEqual({
      ok: true,
      body: {
        sectors: 'Energy 40',
        countries: 'JP',
        'lent-sectors': 'Energy 40',
        'lent-countries': '',
      },
    })
  })
})

test('the companies of a fund go with the save that follows its file, or are forgotten', () => {
  const opened = exposureDraftOf([])
  const bodyOf = (contents: string) => {
    const save = exposureSave({ ...opened, contents }, opened)
    return save.ok ? save.body : null
  }
  expect(bodyOf('[]')).toMatchObject({ sectors: '', contents: '[]' })
  expect(holdsSent(exposureLeft({ ...opened, contents: '[]' }, opened))).toBe(true)
  expect(bodyOf(FORGET)).toMatchObject({ contents: null })
  expect(bodyOf('')).toEqual({})
  const typed = exposureSave({ ...opened, sectors: 'Energy 5' }, opened)
  expect(typed.ok && typed.body).not.toHaveProperty('contents')
})

test('a list that became the holding’s own after a lost answer is no longer sent as lent', () => {
  const field = (text: string, borrowed: boolean) =>
    exposureDraftOf([{ field: 'sectors', text, borrowed, options: null }])
  const lent = field('energy', true)
  const own = field('technology', false)
  expect(exposureSave({ ...lent, sectors: 'energy' }, own)).toMatchObject({
    body: { sectors: 'energy', 'lent-sectors': '' },
  })
})

describe('the search for a country', () => {
  const firstFor = (query: string, locale: 'en' | 'ro') => {
    const options = exposureKeysByLabel('countries', locale).map(({ key, label }) => ({
      value: key,
      label,
      also: countryAliases(key),
    }))
    return choicesFor(query, options)[0]?.value
  }

  test('finds the names people type, and puts an exact one first', () => {
    const typed = {
      USA: 'US',
      us: 'US',
      UK: 'GB',
      'U.S.': 'US',
      England: 'GB',
      Turkey: 'TR',
      Holland: 'NL',
      germ: 'DE',
    }
    for (const [query, code] of Object.entries(typed)) {
      expect([query, firstFor(query, 'en')]).toEqual([query, code])
    }
    const romanian = {
      SUA: 'US',
      'S.U.A.': 'US',
      Olanda: 'NL',
      Anglia: 'GB',
      'Marea Britanie': 'GB',
      elvetia: 'CH',
    }
    for (const [query, code] of Object.entries(romanian)) {
      expect([query, firstFor(query, 'ro')]).toEqual([query, code])
    }
    expect(firstFor('Narnia', 'en')).toBeUndefined()
  })
})
