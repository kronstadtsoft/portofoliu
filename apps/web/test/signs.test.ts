import { describe, expect, it } from 'vitest'
import { type Sign, signed } from '../app/lib/signs'

/** The text with what is selected between brackets like these: ‹ ›. */
const press = (sign: Sign, shown: string): string => {
  const start = shown.indexOf('‹')
  const end = shown.indexOf('›') - 1
  const text = shown.replace('‹', '').replace('›', '')
  const change = signed(text, sign, start, end)
  const after = text.slice(0, change.from) + change.text + text.slice(change.to)
  return `${after.slice(0, change.start)}‹${after.slice(change.start, change.end)}›${after.slice(change.end)}`
}

describe('the buttons over a longer text', () => {
  it.each<[Sign, string, string]>([
    ['bold', 'a ‹wide› moat', 'a **‹wide›** moat'],
    ['bold', 'a ‹wide ›moat', 'a **‹wide›** moat'],
    ['bold', 'a ‹›', 'a **‹›**'],
    ['bold', 'a **‹wide›** moat', 'a ‹wide› moat'],
    ['bold', 'a ‹**wide**› moat', 'a ‹wide› moat'],
    ['bold', 'a *‹wide›* moat', 'a ***‹wide›*** moat'],
    ['bold', '‹- one\n\n- two›', '‹- **one**\n\n- **two**›'],
    ['bold', '‹- **one**\n- **two**›', '‹- one\n- two›'],
    ['bold', '‹- **one**\n- two›', '‹- **one**\n- **two**›'],
    ['bold', '‹**a** is **b**\n**c**›', '‹**a is b**\n**c**›'],
    ['bold', 'so ‹a **b** c›', 'so **‹a b c›**'],
    ['bold', '‹- one›\n- two', '- **‹one›**\n- two'],
    ['bold', '‹- **one**›', '- ‹one›'],
    ['italic', 'a **‹wide›** moat', 'a ***‹wide›*** moat'],
    ['italic', 'a ***‹wide›*** moat', 'a **‹wide›** moat'],
    ['heading', 'one\nti‹›tle\ntwo', 'one\n\n## title‹›\n\ntwo'],
    ['heading', '## ti‹›tle', 'title‹›'],
    ['bullets', 'one\nt‹wo\nthr›ee', 'one\n‹- two\n- three›'],
    ['bullets', '‹- two\n- three›', '‹two\nthree›'],
    ['bullets', '‹›', '- ‹›'],
    ['numbers', '‹- two\n\n- three›', '‹1. two\n\n2. three›'],
    ['quote', 'Be ‹›fearful', '> Be fearful‹›'],
    ['link', 'see ‹[1]› x', 'see [1](‹https://›) x'],
    ['link', 'the ‹report›', 'the [report](‹https://›)'],
    ['link', 'the ‹report ›here', 'the [report](‹https://›) here'],
    ['link', '‹https://example.com/a›', '[‹https://example.com/a›](https://example.com/a)'],
    ['link', 'the ‹›', 'the [‹›](https://)'],
  ])('%s: %s', (sign, before, after) => {
    expect(press(sign, before)).toBe(after)
  })
})
