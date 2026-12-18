import { timeZoneNames } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { timeZoneOptions } from '../app/lib/select-options'

describe('timeZoneOptions', () => {
  it('offers every listed zone once, UTC first, the rest in label order', () => {
    const options = timeZoneOptions('Europe/Bucharest')
    expect(options.map((option) => option.value).sort()).toEqual([...timeZoneNames()].sort())
    expect(options[0]?.value).toBe('UTC')
    const labels = options.slice(1).map((option) => option.label)
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)))
  })

  it('shows a zone the runtime spells the old way under its current name', () => {
    const kyiv = timeZoneOptions('UTC').find((option) => option.label === 'Europe/Kyiv')
    expect(kyiv?.value).toBe(
      timeZoneNames().find((zone) => zone === 'Europe/Kiev' || zone === 'Europe/Kyiv'),
    )
  })

  it('keeps a stored zone that is no longer listed as the first choice', () => {
    expect(timeZoneOptions('Mars/Olympus_Mons')[0]).toEqual({
      value: 'Mars/Olympus_Mons',
      label: 'Mars/Olympus_Mons',
    })
  })
})
