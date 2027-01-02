import { type ComponentProps, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createRoutesStub } from 'react-router'
import { describe, expect, it } from 'vitest'
import { Shell } from '../app/components/shell'

const PROPS: ComponentProps<typeof Shell> = {
  email: 'member@example.test',
  role: 'member',
  children: 'page',
}

const render = (path: string): string => {
  const Page = () => createElement(Shell, PROPS)
  const Stub = createRoutesStub([{ path: '*', Component: Page }])
  return renderToStaticMarkup(createElement(Stub, { initialEntries: [path] }))
}

/** The labels of the links marked current, in document order: the desktop and phone navs. */
const current = (html: string, state = 'page'): string[] =>
  [...html.matchAll(/<a[^>]*aria-current="(\w+)"[^>]*>([^<]+)<\/a>/gu)].flatMap(
    ([, said, label = '']) => (said === state ? [label] : []),
  )

/** Every link the shell styles as current must say so, and no other. */
const highlighted = (html: string): string[] =>
  [...html.matchAll(/<a[^>]*class="[^"]*text-accent[^"]*"[^>]*>([^<]+)<\/a>/gu)].map(
    (m) => m[1] ?? '',
  )

describe('the main navigation', () => {
  it.each([
    ['/', 'Net worth'],
    ['/holdings/12/edit', 'Holdings'],
    ['/research/7', 'Research'],
    ['/calendar', 'Calendar'],
  ])('marks %s as part of %s, for assistive technology as well as by colour', (path, label) => {
    const html = render(path)
    expect(new Set(current(html))).toEqual(new Set([label]))
    expect(highlighted(html)).toEqual(current(html))
  })

  it.each([
    ['/summary', 'Net worth', 'Summary'],
    ['/alerts', 'Net worth', 'Alerts'],
    ['/targets', 'Holdings', 'Targets'],
    ['/accounts/3/edit', 'Holdings', 'Accounts'],
    ['/transactions', 'Holdings', 'Transactions and income'],
  ])('marks %s inside %s as %s, in both navigations', (path, section, label) => {
    const html = render(path)
    expect(current(html)).toEqual([label, label])
    expect(current(html, 'true')).toEqual([section, section])
    expect(highlighted(html)).toEqual([section, label, section, label])
  })

  it('shows on a phone only the pages of the open section', () => {
    const phone = (path: string) => render(path).split('<header')[1] ?? ''
    expect(phone('/')).toContain('Summary')
    expect(phone('/')).not.toContain('Sectors and countries')
    expect(phone('/holdings')).toContain('Sectors and countries')
    expect(phone('/research')).not.toContain('Summary')
  })

  it('files templates under Settings, on the desktop and the phone header alike', () => {
    const html = render('/templates/4/edit')
    expect(current(html)).toEqual(['Settings', 'Settings'])
    expect(highlighted(html)).toEqual(current(html))
  })

  it('does not mark Net worth current on every page', () => {
    expect(current(render('/holdings'))).not.toContain('Net worth')
  })
})
