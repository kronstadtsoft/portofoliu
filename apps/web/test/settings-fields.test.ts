import {
  canonicalTimeZone,
  DEFAULT_USER_SETTINGS,
  PASSWORD_MESSAGES,
  SHORT_PASSWORD_MESSAGE,
  timeZoneNames,
} from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import {
  deletionProblem,
  passwordChangeProblem,
  readSettings,
  readSettingsTags,
  settingsDraft,
  settingsInput,
} from '../app/lib/settings-fields'

const MEMBER = 'reader@example.test'

const formOf = (values: Record<string, string>): FormData => {
  const form = new FormData()
  for (const [key, value] of Object.entries(values)) {
    form.set(key, value)
  }
  return form
}

const thresholds = {
  priceStaleAfterMinutes: '90',
  fxStaleAfterHours: '24',
  manualValueStaleAfterDays: '120',
  anchoringStreakThreshold: '3',
  timeZone: 'America/New_York',
  emailLanguage: 'en',
}

describe('readSettings', () => {
  it('reads the row the CMS returns', () => {
    expect(
      readSettings({
        id: 4,
        updatedAt: '2026-12-20T10:00:00.000Z',
        baseCurrency: 'GBP',
        priceStaleAfterMinutes: 90,
        fxStaleAfterHours: 24,
        manualValueStaleAfterDays: 120,
        ledgerUpsideBasis: 'ev',
        anchoringStreakThreshold: 5,
        anchoringFlagEnabled: false,
        timeZone: 'Asia/Tokyo',
        emailLanguage: 'en',
        allocationTargets: { equities: 70, cash: 30 },
        driftPoints: 5,
        driftEmail: true,
        summaryEmail: 'weekly',
      }),
    ).toEqual({
      id: 4,
      updatedAt: '2026-12-20T10:00:00.000Z',
      baseCurrency: 'GBP',
      priceStaleAfterMinutes: 90,
      fxStaleAfterHours: 24,
      manualValueStaleAfterDays: 120,
      ledgerUpsideBasis: 'ev',
      anchoringStreakThreshold: 5,
      anchoringFlagEnabled: false,
      timeZone: 'Asia/Tokyo',
      emailLanguage: 'en',
      targets: { equities: 70, cash: 30 },
      driftPoints: 5,
      driftEmail: true,
      summaryEmail: 'weekly',
    })
  })

  it('falls back to Bucharest for a zone the runtime does not know', () => {
    expect(readSettings({ id: 1, timeZone: 'Mars/Olympus_Mons' }).timeZone).toBe('Europe/Bucharest')
    expect(readSettings({ id: 1 }).timeZone).toBe('Europe/Bucharest')
  })

  it('falls back to the point estimate for an unknown upside basis', () => {
    expect(readSettings({ id: 1, ledgerUpsideBasis: 'vibes' }).ledgerUpsideBasis).toBe(
      DEFAULT_USER_SETTINGS.ledgerUpsideBasis,
    )
    expect(readSettings({ id: 1 }).ledgerUpsideBasis).toBe('point')
  })

  it('keeps an out-of-range or fractional anchoring threshold at the default', () => {
    expect(readSettings({ id: 1, anchoringStreakThreshold: 1 }).anchoringStreakThreshold).toBe(
      DEFAULT_USER_SETTINGS.anchoringStreakThreshold,
    )
    expect(readSettings({ id: 1, anchoringStreakThreshold: 11 }).anchoringStreakThreshold).toBe(
      DEFAULT_USER_SETTINGS.anchoringStreakThreshold,
    )
    expect(readSettings({ id: 1, anchoringStreakThreshold: 2.5 }).anchoringStreakThreshold).toBe(
      DEFAULT_USER_SETTINGS.anchoringStreakThreshold,
    )
    expect(readSettings({ id: 1, anchoringStreakThreshold: 4 }).anchoringStreakThreshold).toBe(4)
  })

  it('leaves the anchoring notice switched on where the row says nothing', () => {
    expect(readSettings({ id: 1 }).anchoringFlagEnabled).toBe(true)
    expect(readSettings({ id: 1, anchoringFlagEnabled: false }).anchoringFlagEnabled).toBe(false)
  })

  it('reports the unprovisioned answer as a null id on the defaults', () => {
    const settings = readSettings({ ...DEFAULT_USER_SETTINGS, owner: 3, id: null })
    expect(settings.id).toBeNull()
    expect(settings.baseCurrency).toBe(DEFAULT_USER_SETTINGS.baseCurrency)
  })

  it('falls back to the defaults for anything missing or nonsensical', () => {
    const settings = readSettings({ baseCurrency: 'XBT', priceStaleAfterMinutes: 'soon' })
    expect(settings.baseCurrency).toBe(DEFAULT_USER_SETTINGS.baseCurrency)
    expect(settings.priceStaleAfterMinutes).toBe(DEFAULT_USER_SETTINGS.priceStaleAfterMinutes)
  })
})

describe('settingsInput', () => {
  it('builds the patch body', () => {
    const { body, fields } = settingsInput(
      formOf({ baseCurrency: 'RON', ledgerUpsideBasis: 'ev', ...thresholds }),
    )
    expect(fields).toEqual({})
    expect(body).toEqual({
      baseCurrency: 'RON',
      ledgerUpsideBasis: 'ev',
      anchoringFlagEnabled: false,
      priceStaleAfterMinutes: 90,
      fxStaleAfterHours: 24,
      manualValueStaleAfterDays: 120,
      anchoringStreakThreshold: 3,
      timeZone: 'America/New_York',
      emailLanguage: 'en',
      summaryEmail: null,
    })
  })

  it.each([
    ['monthly', 'monthly'],
    ['hourly', null],
    ['', null],
  ])('reads a summary by email of "%s" as %s', (summaryEmail, kept) => {
    const { body } = settingsInput(formOf({ ...thresholds, summaryEmail }))
    expect(body['summaryEmail']).toBe(kept)
  })

  it.each(['Mars/Olympus_Mons', '+02:00', 'Etc/GMT-2'])(
    'refuses %s, which is not on the list',
    (timeZone) => {
      expect(
        settingsInput(formOf({ baseCurrency: 'EUR', ...thresholds, timeZone })).fields,
      ).toEqual({ timeZone: 'Pick a time zone from the list.' })
    },
  )

  it('stores another spelling of a zone under the name on the list', () => {
    const { body, fields } = settingsInput(
      formOf({ baseCurrency: 'EUR', ...thresholds, timeZone: 'asia/kolkata' }),
    )
    expect(fields).toEqual({})
    expect(body['timeZone']).toBe(canonicalTimeZone('Asia/Kolkata'))
    expect(timeZoneNames()).toContain(body['timeZone'])
  })

  it('keeps an unknown upside basis out of the body', () => {
    expect(
      settingsInput(formOf({ baseCurrency: 'EUR', ledgerUpsideBasis: 'vibes', ...thresholds }))
        .body['ledgerUpsideBasis'],
    ).toBe(DEFAULT_USER_SETTINGS.ledgerUpsideBasis)
  })

  it('refuses a threshold that is empty, fractional or below one', () => {
    const { body, fields } = settingsInput(
      formOf({
        baseCurrency: 'EUR',
        priceStaleAfterMinutes: '',
        fxStaleAfterHours: '2.5',
        manualValueStaleAfterDays: '0',
      }),
    )
    expect(Object.keys(fields)).toEqual([
      'priceStaleAfterMinutes',
      'fxStaleAfterHours',
      'manualValueStaleAfterDays',
      'anchoringStreakThreshold',
      'timeZone',
    ])
    expect(body['priceStaleAfterMinutes']).toBeUndefined()
  })

  it('reads the anchoring checkbox as on only when it was posted', () => {
    expect(
      settingsInput(formOf({ baseCurrency: 'EUR', anchoringFlagEnabled: 'true', ...thresholds }))
        .body['anchoringFlagEnabled'],
    ).toBe(true)
    expect(
      settingsInput(formOf({ baseCurrency: 'EUR', ...thresholds })).body['anchoringFlagEnabled'],
    ).toBe(false)
  })

  it('refuses an anchoring threshold outside two to ten', () => {
    const { body, fields } = settingsInput(
      formOf({ ...thresholds, baseCurrency: 'EUR', anchoringStreakThreshold: '1' }),
    )
    expect(fields['anchoringStreakThreshold']).toMatch(/between 2 and 10/)
    expect(body['anchoringStreakThreshold']).toBeUndefined()
  })

  it('keeps an unknown currency out of the body', () => {
    expect(settingsInput(formOf({ baseCurrency: 'XBT', ...thresholds })).body['baseCurrency']).toBe(
      DEFAULT_USER_SETTINGS.baseCurrency,
    )
  })
})

describe('settingsDraft', () => {
  it('renders every threshold as a string the form can hold', () => {
    expect(settingsDraft(readSettings({ id: 1, ...DEFAULT_USER_SETTINGS }))).toEqual({
      baseCurrency: DEFAULT_USER_SETTINGS.baseCurrency,
      priceStaleAfterMinutes: String(DEFAULT_USER_SETTINGS.priceStaleAfterMinutes),
      fxStaleAfterHours: String(DEFAULT_USER_SETTINGS.fxStaleAfterHours),
      manualValueStaleAfterDays: String(DEFAULT_USER_SETTINGS.manualValueStaleAfterDays),
      ledgerUpsideBasis: DEFAULT_USER_SETTINGS.ledgerUpsideBasis,
      anchoringStreakThreshold: String(DEFAULT_USER_SETTINGS.anchoringStreakThreshold),
      anchoringFlagEnabled: 'true',
      timeZone: DEFAULT_USER_SETTINGS.timeZone,
      emailLanguage: 'en',
      summaryEmail: '',
    })
  })
})

describe('readSettingsTags', () => {
  it('gives a colourless tag a colour to show', () => {
    const [first, second] = readSettingsTags([
      { id: 1, name: 'Wide moat', color: '#123456' },
      { id: 2, name: 'Spin-off', color: null },
      { id: 3 },
    ])
    expect(first).toEqual({ id: 1, name: 'Wide moat', color: '#123456' })
    expect(second?.color).toMatch(/^#[0-9a-f]{6}$/)
    expect(readSettingsTags([{ id: 3 }])).toEqual([])
  })
})

describe('passwordChangeProblem', () => {
  it('passes a well-formed change', () => {
    expect(
      passwordChangeProblem(
        formOf({
          currentPassword: 'the-old-one-1',
          newPassword: 'a quiet ledger by the harbour',
          confirmation: 'a quiet ledger by the harbour',
        }),
        MEMBER,
      ),
    ).toEqual({})
  })

  it('asks for the current password first', () => {
    expect(passwordChangeProblem(formOf({ currentPassword: '' }), MEMBER)['currentPassword']).toBe(
      'Type the password you use now.',
    )
  })

  it('names a short password and a mismatched confirmation', () => {
    expect(
      passwordChangeProblem(
        formOf({ currentPassword: 'x', newPassword: 'short', confirmation: 'short' }),
        MEMBER,
      )['newPassword'],
    ).toBe(SHORT_PASSWORD_MESSAGE)
    expect(
      passwordChangeProblem(
        formOf({
          currentPassword: 'x',
          newPassword: 'a quiet ledger by the harbour',
          confirmation: 'a quiet ledger by the sea',
        }),
        MEMBER,
      )['confirmation'],
    ).toBe('Those two passwords are not the same.')
  })

  it('applies the shared rule, the address included', () => {
    expect(
      passwordChangeProblem(
        formOf({
          currentPassword: 'x',
          newPassword: 'reader@example.test1',
          confirmation: 'reader@example.test1',
        }),
        MEMBER,
      )['newPassword'],
    ).toBe(PASSWORD_MESSAGES.address)
  })

  it('leaves a password with edge whitespace exactly as typed', () => {
    expect(
      passwordChangeProblem(
        formOf({
          currentPassword: ' spaced ',
          newPassword: ' a quiet ledger by the harbour ',
          confirmation: ' a quiet ledger by the harbour ',
        }),
        MEMBER,
      ),
    ).toEqual({})
  })
})

describe('deletionProblem', () => {
  const EMAIL = 'reader@example.test'

  const SIGNED = { currentPassword: 'the one in use' }

  it('accepts the address the account uses, with the password', () => {
    expect(deletionProblem(formOf({ confirmEmail: EMAIL, ...SIGNED }), EMAIL)).toEqual({})
  })

  it('ignores the case and the whitespace of what was typed', () => {
    expect(
      deletionProblem(formOf({ confirmEmail: '  Reader@Example.TEST ', ...SIGNED }), EMAIL),
    ).toEqual({})
  })

  it('refuses another address, so a mistyped confirmation deletes nothing', () => {
    expect(
      deletionProblem(formOf({ confirmEmail: 'someone@example.test', ...SIGNED }), EMAIL),
    ).toEqual({
      confirmEmail: 'That is not the address you sign in with, so nothing was deleted.',
    })
  })

  it('asks for the address rather than treating an empty box as consent', () => {
    expect(deletionProblem(formOf({ confirmEmail: '   ', ...SIGNED }), EMAIL)).toEqual({
      confirmEmail: 'Type the address you sign in with to confirm.',
    })
    expect(deletionProblem(formOf(SIGNED), EMAIL)).toEqual({
      confirmEmail: 'Type the address you sign in with to confirm.',
    })
  })

  it('asks for the current password, which a borrowed browser does not have', () => {
    expect(deletionProblem(formOf({ confirmEmail: EMAIL }), EMAIL)).toEqual({
      currentPassword: 'Type the password you use now.',
    })
  })
})
