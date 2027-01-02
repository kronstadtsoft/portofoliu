import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { languageOf, readLanguageFrom } from '../app/i18n/language'
import { RO } from '../app/i18n/ro'
import { ANSWERS } from '../app/i18n/ro/answers'
import { SAMPLE, WRITTEN } from '../app/i18n/ro/written'
import { counted, learn, rich, said, t } from '../app/i18n/text'
import { sampleWords, starterWords } from '../app/i18n/written.server'
import { firedLine } from '../app/lib/alerts'
import { languageCookie } from '../app/lib/cookies.server'
import { plainAddress } from '../app/lib/plain-address'
import { publicPageMeta, sitemapXml } from '../app/lib/seo'

const speak = (language: 'en' | 'ro') => readLanguageFrom(() => language)

learn(RO, ANSWERS)

afterEach(() => speak('en'))

const asking = (headers: Record<string, string>) =>
  languageOf(new Request('https://portofoliu.test/', { headers }))

describe('the language of a visitor', () => {
  it('is what they chose, whatever the browser asks for', () => {
    expect(asking({ Cookie: 'a=b; __Host-lang=en', 'Accept-Language': 'ro' })).toBe('en')
    expect(asking({ Cookie: '__Host-lang=ro', 'Accept-Language': 'en-GB' })).toBe('ro')
  })

  it('is otherwise the one of ours that the browser prefers', () => {
    expect(asking({ 'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8' })).toBe('ro')
    expect(asking({ 'Accept-Language': 'en-US,en;q=0.9,ro;q=0.8' })).toBe('en')
    expect(asking({ 'Accept-Language': 'de,ro;q=0.5' })).toBe('ro')
    expect(asking({ 'Accept-Language': 'ro;q=0,en' })).toBe('en')
    expect(asking({ 'Accept-Language': 'de' })).toBe('en')
    expect(asking({})).toBe('en')
  })

  it('is first of all the one that a link asks for, which is then remembered', () => {
    const request = (address: string, cookie = '') =>
      new Request(`https://portofoliu.test${address}`, { headers: { Cookie: cookie } })
    expect(languageOf(request('/welcome?lang=ro', '__Host-lang=en'))).toBe('ro')
    expect(languageCookie(request('/welcome?lang=ro', '__Host-lang=en'))).toContain(
      '__Host-lang=ro; HttpOnly; Secure;',
    )
    expect(languageCookie(request('/welcome?lang=ro', '__Host-lang=ro'))).toBeNull()
    expect(languageCookie(request('/welcome?lang=xx'))).toBeNull()
    expect(languageCookie(request('/welcome'))).toBeNull()
  })

  it('leaves the address once it is remembered', () => {
    const at = (address: string, method = 'GET') =>
      plainAddress(new Request(`https://portofoliu.test${address}`, { method }))
    expect(at('/login?lang=ro')).toBe('https://portofoliu.test/login')
    expect(at('/research?q=a%26b&lang=en')).toBe('https://portofoliu.test/research?q=a%26b')
    expect(at('//elsewhere.test/?lang=ro')).toBe('https://portofoliu.test//elsewhere.test/')
    expect(at('/welcome?lang=ro')).toBeNull()
    expect(at('/login')).toBeNull()
    expect(at('/login?lang=ro', 'POST')).toBeNull()
    expect(at('/login.data?lang=ro')).toBeNull()
    expect(at('/api/mobile/exposure?lang=ro')).toBeNull()
  })

  it('ignores a cookie that names no language of ours', () => {
    expect(asking({ Cookie: '__Host-lang=xx', 'Accept-Language': 'ro' })).toBe('ro')
  })
})

const marksOf = (text: string) =>
  [...(text.replaceAll(':de}', '}').match(/\{\w+\}|<\/?\w+>/gu) ?? [])].sort()

describe('the Romanian texts', () => {
  it('keep every place and element of the English ones', () => {
    for (const [english, romanian] of Object.entries(RO)) {
      expect(marksOf(romanian), english).toEqual(marksOf(english))
    }
  })

  it('keep the spaces around a text that joins another', () => {
    for (const [english, romanian] of Object.entries(RO)) {
      const edges = (text: string) => [/^\s/u.test(text), /\s$/u.test(text)]
      expect(edges(romanian), english).toEqual(edges(english))
    }
  })

  it('are each in one place', () => {
    expect(Object.keys(ANSWERS).filter((text) => Object.hasOwn(RO, text))).toEqual([])
  })

  it('use the letters with a comma below, not the ones with a cedilla', () => {
    const all = [RO, ANSWERS, WRITTEN, SAMPLE].flatMap((texts) => Object.values(texts)).join('')
    expect(all).not.toMatch(/[şţŞŢ]/u)
  })
})

const SOURCES = import.meta.glob<string>(
  ['../../../packages/shared/src/**/*.ts', '../../cms/src/**/*.ts', '../app/lib/**/*.ts'],
  { query: '?raw', import: 'default', eager: true },
)

describe('texts written outside this app', () => {
  const written = Object.values(SOURCES)
    .join('\n')
    // A sentence written in two parts is one sentence.
    .replaceAll(/['"`]\s*\+\s*['"`]/gu, '')
    .replaceAll("\\'", "'")

  /** One sentence is put together from two texts there, the second of them after "before". */
  const piecesOf = (text: string) => text.split(/\{\w+\}|(?<=Apple or Google before )|\.$/u)

  const missing = (texts: Readonly<Record<string, string>>) =>
    Object.keys(texts).filter((text) => piecesOf(text).some((piece) => !written.includes(piece)))

  it('still exist there word for word', () => {
    expect(missing(ANSWERS)).toEqual([])
    expect(missing(WRITTEN)).toEqual([])
    expect(missing(SAMPLE)).toEqual([])
  })
})

describe('saying a text', () => {
  it('gives the English one back on an English page', () => {
    speak('en')
    expect(t('Settings')).toBe('Settings')
    expect(said('You already have a tag called "Dividends".')).toBe(
      'You already have a tag called "Dividends".',
    )
  })

  it('finds a sentence of the ledger that arrives with its places filled', () => {
    speak('ro')
    expect(said('You already have a tag called "Cash".')).toBe('Ai deja o etichetă numită „Cash”.')
    expect(said('A sentence nobody translated.')).toBe('A sentence nobody translated.')
  })

  it('joins a number to its noun with "de" from twenty on', () => {
    speak('ro')
    const days = (count: number) => counted(count, 'holding', 'holdings')
    expect(days(1)).toMatch(/^1 \S/u)
    expect(days(19)).not.toContain(' de ')
    expect(days(20)).toContain('20 de ')
    expect(days(101)).not.toContain(' de ')
    expect(days(0)).not.toContain(' de ')
    expect(days(100)).toContain('100 de ')
  })

  it('gives a number in the middle of a sentence its "de" too', () => {
    speak('ro')
    expect(t('{number} operations today', { number: '1.000' })).toBe('1.000 de operațiuni azi')
    expect(t('{number} operations today', { number: 12 })).toBe('12 operațiuni azi')
    expect(
      said('You have reached the limit of 300 holdings in your ledger. Delete one.'),
    ).toContain('300 de dețineri')
  })

  it('puts elements where the translation has them', () => {
    speak('ro')
    const [words] = Object.keys(RO).filter((text) => /<a>.*<\/a>/u.test(text)) as [keyof typeof RO]
    expect(
      renderToStaticMarkup(
        rich(words, { a: (inner) => createElement('a', { href: '/x' }, inner) }),
      ),
    ).toContain('<a href="/x">')
  })

  it('says a stored alert with the numbers of the page', () => {
    const stored = 'TLV.RO crossed above 30.50 at 31.25 RON'
    expect(firedLine(stored)).toBe(stored)
    speak('ro')
    expect(firedLine(stored)).toBe('TLV.RO a urcat peste 30,50, la 31,25 RON')
    expect(firedLine('Something else')).toBe('Something else')
  })
})

describe('what this project wrote into a ledger', () => {
  const templates = {
    docs: [{ id: 1, name: 'Quality compounder', items: [{ label: 'Durable moat' }] }],
  }

  it('is in the language of the page', () => {
    expect(starterWords('/api/checklist-templates?limit=1', templates)).toBe(templates)
    speak('ro')
    expect(starterWords('/api/checklist-templates?limit=1', templates)).toEqual({
      docs: [
        { id: 1, name: 'Afacere de calitate', items: [{ label: 'Avantaj competitiv durabil' }] },
      ],
    })
  })

  it('leaves alone what a member may have written', () => {
    speak('ro')
    const holding = { docs: [{ id: 1, name: 'Principles' }] }
    expect(starterWords('/api/holdings', holding)).toBe(holding)
    const note = { scenarios: [{ name: 'Base' }] }
    expect(starterWords('/api/research/1', note)).toBe(note)
    expect(starterWords('/api/policies/1', { title: 'My own words', status: 'Purpose' })).toEqual({
      title: 'My own words',
      status: 'Purpose',
    })
  })

  it('covers the sample portfolio', () => {
    speak('ro')
    expect(sampleWords({ name: 'Apartment', type: 'real-estate' })).toEqual({
      name: 'Apartament',
      type: 'real-estate',
    })
  })
})

describe('what a search engine finds', () => {
  const linksOf = (path: '/welcome' | '/privacy') =>
    publicPageMeta({ path, title: 'T', description: 'D' }).flatMap((tag) =>
      'rel' in tag && 'href' in tag ? [`${String(tag['rel'])} ${String(tag['href'])}`] : [],
    )

  it('is one address for each language of a translated page', () => {
    expect(linksOf('/welcome')).toEqual([
      'canonical https://portofoliu.app/welcome',
      'alternate https://portofoliu.app/welcome',
      'alternate https://portofoliu.app/welcome?lang=ro',
      'alternate https://portofoliu.app/welcome',
    ])
    speak('ro')
    expect(linksOf('/welcome')[0]).toBe('canonical https://portofoliu.app/welcome?lang=ro')
  })

  it('is one address for a page in English only', () => {
    speak('ro')
    expect(linksOf('/privacy')).toEqual(['canonical https://portofoliu.app/privacy'])
    expect(sitemapXml()).not.toContain('/privacy?lang=ro')
    expect(sitemapXml()).toContain('/welcome?lang=ro')
  })
})
