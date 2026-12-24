import {
  CURRENCY_CODES,
  type CurrencyCode,
  type LedgerUpsideBasis,
  REAUTH_REQUIRED_CODE,
} from '@portfolio/shared'
import * as Haptics from 'expo-haptics'
import * as Sharing from 'expo-sharing'
import * as WebBrowser from 'expo-web-browser'
import { useEffect, useState } from 'react'
import { Alert, ScrollView, StyleSheet, Switch, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useInvalidateLedger, useSettingsQuery } from '@/hooks/useLedger'
import { fill, type LangChoice, setLangChoice, useI18n, useLangChoice } from '@/i18n'
import { ApiError } from '@/lib/api'
import { setThemeChoice, type ThemeChoice, useThemeChoice } from '@/lib/appearance'
import { shareableFile } from '@/lib/cache'
import { ASSISTANTS_URL, PRIVACY_URL, TERMS_URL } from '@/lib/config'
import { errorText } from '@/lib/errors'
import { closeKeyboard } from '@/lib/keyboard'
import { setAppSwitcherShield, useAppSwitcherShield } from '@/lib/privacy'
import {
  schedulePreviewReminder,
  updateReminderPrefs,
  useReminderPrefs,
  useScheduledReminderCount,
} from '@/lib/reminders'
import { useSession } from '@/lib/session'
import {
  Button,
  Card,
  Chip,
  Disclaimer,
  DisplayHeading,
  ErrorState,
  Field,
  Kicker,
  LoadingState,
  MonoText,
  Notice,
  ScreenScroll,
  StatusBadge,
} from '@/ui/primitives'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from '@/ui/theme'

const CONFIRMATION_MS = 8000

export default function SettingsScreen() {
  const c = useColors()
  const { t, locale } = useI18n()
  const {
    api,
    session,
    signOut,
    signInWithSocial,
    reauthAppleForDeletion,
    biometricEnabled,
    biometricAvailable,
    setBiometricEnabled,
  } = useSession()
  const invalidate = useInvalidateLedger()
  const userHasPassword = session?.user.hasPassword !== false
  const linkedProviders = session?.user.providers ?? []

  const themeChoice = useThemeChoice()
  const langChoice = useLangChoice()
  const privacyShield = useAppSwitcherShield()
  const reminderPrefs = useReminderPrefs()
  const scheduledReminders = useScheduledReminderCount()
  const query = useSettingsQuery()
  const data = query.data

  const [baseCurrency, setBaseCurrency] = useState<CurrencyCode>('EUR')
  const [upsideBasis, setUpsideBasis] = useState<LedgerUpsideBasis>('point')
  const [priceStale, setPriceStale] = useState('120')
  const [fxStale, setFxStale] = useState('36')
  const [manualStale, setManualStale] = useState('180')
  const [seeded, setSeeded] = useState(false)

  const [savingSettings, setSavingSettings] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmEmail, setConfirmEmail] = useState('')
  const [deletePassword, setDeletePassword] = useState('')
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'alert'; text: string } | null>(null)

  // The answer is written in the language it was given in, so a change of language drops it. A
  // confirmation goes by itself; a refusal waits for the next action.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the language is what triggers it.
  useEffect(() => setFeedback(null), [locale])
  useEffect(() => {
    if (feedback?.tone !== 'info') {
      return
    }
    const timer = setTimeout(() => setFeedback(null), CONFIRMATION_MS)
    return () => clearTimeout(timer)
  }, [feedback])

  useEffect(() => {
    if (seeded || !data) {
      return
    }
    setBaseCurrency(data.settings.baseCurrency)
    setUpsideBasis(data.settings.ledgerUpsideBasis)
    setPriceStale(String(data.settings.priceStaleAfterMinutes))
    setFxStale(String(data.settings.fxStaleAfterHours))
    setManualStale(String(data.settings.manualValueStaleAfterDays))
    setSeeded(true)
  }, [seeded, data])

  async function handleSaveValuation() {
    setFeedback(null)
    const pMin = Number.parseInt(priceStale, 10)
    const fxH = Number.parseInt(fxStale, 10)
    const mDays = Number.parseInt(manualStale, 10)
    if (
      !Number.isInteger(pMin) ||
      pMin < 1 ||
      !Number.isInteger(fxH) ||
      fxH < 1 ||
      !Number.isInteger(mDays) ||
      mDays < 1
    ) {
      setFeedback({ tone: 'alert', text: t.settings.badThresholds })
      return
    }
    setSavingSettings(true)
    await closeKeyboard()
    try {
      await api.updateSettings({
        baseCurrency,
        ledgerUpsideBasis: upsideBasis,
        priceStaleAfterMinutes: pMin,
        fxStaleAfterHours: fxH,
        manualValueStaleAfterDays: mDays,
      })
      await invalidate()
      setFeedback({ tone: 'info', text: t.settings.saved })
    } catch (err) {
      setFeedback({
        tone: 'alert',
        text: errorText(err, t),
      })
    } finally {
      setSavingSettings(false)
    }
  }

  async function handleExport() {
    setExporting(true)
    setFeedback(null)
    try {
      const { bytes, filename } = await api.downloadExportBytes()
      const file = shareableFile(filename, bytes)
      const canShare = await Sharing.isAvailableAsync()
      if (canShare) {
        await Sharing.shareAsync(file.uri, {
          mimeType: 'application/zip',
          dialogTitle: filename,
        })
      } else {
        setFeedback({ tone: 'info', text: fill(t.settings.exportSaved, { name: filename }) })
      }
    } catch (err) {
      setFeedback({
        tone: 'alert',
        text: errorText(err, t),
      })
    } finally {
      setExporting(false)
    }
  }

  function handleDisconnectKey(id: number, label: string) {
    Alert.alert(t.settings.disconnect, fill(t.settings.disconnectNamed, { name: label }), [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.settings.disconnect,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await api.deleteApiKey(id)
              await invalidate()
            } catch (err) {
              setFeedback({
                tone: 'alert',
                text: errorText(err, t),
              })
            }
          })()
        },
      },
    ])
  }

  function confirmDeleteMembership() {
    if (!confirmEmail.trim() || (userHasPassword && !deletePassword)) {
      setFeedback({
        tone: 'alert',
        text: userHasPassword ? t.settings.deleteNeedsBoth : t.settings.deleteNeedsEmail,
      })
      return
    }
    Alert.alert(t.settings.deleteConfirmTitle, t.settings.deleteConfirmBody, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.settings.deleteButton,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setDeleting(true)
            setFeedback(null)
            await closeKeyboard()
            try {
              await api.deleteMembership(confirmEmail.trim(), userHasPassword ? deletePassword : '')
              setDeletePassword('')
              await signOut(null)
            } catch (err) {
              if (
                err instanceof ApiError &&
                err.code === REAUTH_REQUIRED_CODE &&
                !userHasPassword
              ) {
                const appleReauth = linkedProviders.includes('apple')
                  ? await reauthAppleForDeletion()
                  : null
                if (appleReauth !== null) {
                  try {
                    await api.deleteMembership(confirmEmail.trim(), '', appleReauth)
                    await signOut(null)
                    return
                  } catch (retryErr) {
                    setFeedback({
                      tone: 'alert',
                      text: errorText(retryErr, t),
                    })
                    return
                  }
                }
                setFeedback({ tone: 'alert', text: t.settings.deleteReauthNeeded })
              } else {
                setFeedback({
                  tone: 'alert',
                  text: errorText(err, t),
                })
              }
            } finally {
              setDeleting(false)
            }
          })()
        },
      },
    ])
  }

  if (query.isLoading && !data) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }} edges={['top']}>
        <LoadingState label={t.common.loading} />
      </SafeAreaView>
    )
  }

  if (query.isError && !data) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }} edges={['top']}>
        <ErrorState
          message={errorText(query.error, t)}
          retryLabel={t.common.retry}
          onRetry={() => void query.refetch()}
        />
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }} edges={['top']}>
      {/* Above the scroll view, so the answer to a button far down the page is on screen. */}
      {feedback ? (
        <View style={{ paddingHorizontal: space.lg, paddingVertical: space.sm }}>
          <Notice tone={feedback.tone}>{feedback.text}</Notice>
        </View>
      ) : null}
      <ScreenScroll keyboardAware={true} onRefresh={() => query.refetch()}>
        <DisplayHeading title={t.settings.title} />

        {/* Membership info */}
        <Card style={{ gap: 6 }}>
          <Kicker>{t.settings.membership}</Kicker>
          {session?.user.name ? (
            <Text
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={{ fontSize: 17, fontWeight: '600', color: c.ink }}
            >
              {session.user.name}
            </Text>
          ) : null}
          <MonoText style={{ fontSize: 13, color: c.inkSoft }}>
            {session?.user.email ?? ''}
          </MonoText>
          {linkedProviders.length > 0 ? (
            <View style={[styles.chipWrap, { marginTop: 6 }]}>
              {linkedProviders.map((prov) => (
                <StatusBadge
                  key={prov}
                  tone="neutral"
                  label={`${t.settings.connectedWith} ${prov === 'apple' ? 'Apple' : 'Google'}`}
                />
              ))}
            </View>
          ) : null}
        </Card>

        {/* Valuation settings */}
        <Card style={{ gap: space.md }}>
          <Kicker>{t.settings.valuation}</Kicker>
          <View style={{ gap: 8 }}>
            <Text
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={{ fontSize: 13, fontWeight: '600', color: c.ink }}
            >
              {t.settings.baseCurrency}
            </Text>
            <ScrollView
              horizontal={true}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
            >
              {CURRENCY_CODES.map((code) => (
                <Chip
                  key={code}
                  label={code}
                  selected={baseCurrency === code}
                  onPress={() => setBaseCurrency(code)}
                />
              ))}
            </ScrollView>
          </View>

          <View style={{ gap: 8 }}>
            <Text
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={{ fontSize: 13, fontWeight: '600', color: c.ink }}
            >
              {t.settings.upsideBasis}
            </Text>
            <View style={styles.chipWrap}>
              <Chip
                label={t.settings.pointEstimate}
                selected={upsideBasis === 'point'}
                onPress={() => setUpsideBasis('point')}
              />
              <Chip
                label={t.settings.scenarioEv}
                selected={upsideBasis === 'ev'}
                onPress={() => setUpsideBasis('ev')}
              />
            </View>
          </View>

          <Field
            label={t.settings.priceStaleMinutes}
            value={priceStale}
            onChangeText={setPriceStale}
            keyboardType="number-pad"
          />
          <Field
            label={t.settings.fxStaleHours}
            value={fxStale}
            onChangeText={setFxStale}
            keyboardType="number-pad"
          />
          <Field
            label={t.settings.manualStaleDays}
            value={manualStale}
            onChangeText={setManualStale}
            keyboardType="number-pad"
          />
          <Button
            label={savingSettings ? t.common.saving : t.common.save}
            busy={savingSettings}
            onPress={() => void handleSaveValuation()}
          />
        </Card>

        {/* Appearance & Language */}
        <Card style={{ gap: space.md }}>
          <Kicker>{t.settings.appearance}</Kicker>
          <View style={styles.chipWrap}>
            {(
              [
                ['system', t.settings.themeSystem],
                ['light', t.settings.themeLight],
                ['dark', t.settings.themeDark],
              ] as [ThemeChoice, string][]
            ).map(([key, label]) => (
              <Chip
                key={key}
                label={label}
                selected={themeChoice === key}
                onPress={() => setThemeChoice(key)}
              />
            ))}
          </View>

          <Kicker style={{ marginTop: space.sm }}>{t.settings.language}</Kicker>
          <View style={styles.chipWrap}>
            {(
              [
                ['system', t.settings.langSystem],
                ['en', 'English'],
                ['ro', 'Română'],
              ] as [LangChoice, string][]
            ).map(([key, label]) => (
              <Chip
                key={key}
                label={label}
                selected={langChoice === key}
                onPress={() => setLangChoice(key)}
              />
            ))}
          </View>
        </Card>

        {/* Biometric & app-switcher security */}
        <Card style={{ gap: space.md }}>
          <Kicker>{t.settings.security}</Kicker>
          <View style={styles.switchRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 15, fontWeight: '500', color: c.ink }}
              >
                {t.settings.biometricLock}
              </Text>
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 12, lineHeight: 17, color: c.inkSoft }}
              >
                {biometricAvailable ? t.settings.biometricHint : t.settings.biometricUnavailable}
              </Text>
            </View>
            <Switch
              accessibilityLabel={t.settings.biometricLock}
              value={biometricEnabled}
              disabled={!biometricAvailable}
              trackColor={{ false: c.hairline, true: c.accent }}
              onValueChange={(val) => void setBiometricEnabled(val)}
            />
          </View>

          <View
            style={[
              styles.switchRow,
              {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: c.hairline,
                paddingTop: space.sm,
              },
            ]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 15, fontWeight: '500', color: c.ink }}
              >
                {t.settings.privacyShield}
              </Text>
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 12, lineHeight: 17, color: c.inkSoft }}
              >
                {t.settings.privacyShieldHint}
              </Text>
            </View>
            <Switch
              accessibilityLabel={t.settings.privacyShield}
              value={privacyShield}
              trackColor={{ false: c.hairline, true: c.accent }}
              onValueChange={(val) => {
                void Haptics.selectionAsync()
                setAppSwitcherShield(val)
              }}
            />
          </View>
        </Card>

        {/* On-device local reminders (zero push servers / zero trackers) */}
        <Card style={{ gap: space.md }}>
          <View style={styles.titleRow}>
            <Kicker>{t.settings.reminders}</Kicker>
            {reminderPrefs.enabled ? (
              <StatusBadge
                tone="accent"
                label={`${scheduledReminders} ${t.settings.remindersScheduled}`}
              />
            ) : null}
          </View>
          <View style={styles.switchRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 15, fontWeight: '500', color: c.ink }}
              >
                {t.settings.remindersToggle}
              </Text>
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 12, lineHeight: 17, color: c.inkSoft }}
              >
                {t.settings.remindersHint}
              </Text>
            </View>
            <Switch
              accessibilityLabel={t.settings.remindersToggle}
              value={reminderPrefs.enabled}
              trackColor={{ false: c.hairline, true: c.accent }}
              onValueChange={(val) => {
                void Haptics.selectionAsync()
                void updateReminderPrefs({ enabled: val }).then((res) => {
                  if (res.denied) {
                    setFeedback({ tone: 'alert', text: t.settings.remindersDenied })
                  }
                })
              }}
            />
          </View>

          {reminderPrefs.enabled ? (
            <>
              <View style={styles.chipWrap}>
                <Chip
                  label={t.settings.remindersDayBefore}
                  selected={reminderPrefs.daysBefore === 1}
                  onPress={() => void updateReminderPrefs({ daysBefore: 1 })}
                />
                <Chip
                  label={t.settings.remindersMorningOf}
                  selected={reminderPrefs.daysBefore === 0}
                  onPress={() => void updateReminderPrefs({ daysBefore: 0 })}
                />
              </View>

              <View
                style={[
                  styles.switchRow,
                  {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: c.hairline,
                    paddingTop: space.sm,
                  },
                ]}
              >
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ flex: 1, fontSize: 14, color: c.ink }}
                >
                  {t.settings.remindersStale}
                </Text>
                <Switch
                  accessibilityLabel={t.settings.remindersStale}
                  value={reminderPrefs.staleCheckIn}
                  trackColor={{ false: c.hairline, true: c.accent }}
                  onValueChange={(val) => void updateReminderPrefs({ staleCheckIn: val })}
                />
              </View>

              <Button
                label={t.settings.remindersPreview}
                variant="quiet"
                onPress={() => {
                  void Haptics.selectionAsync()
                  void schedulePreviewReminder(locale).then((ok) => {
                    setFeedback(
                      ok
                        ? { tone: 'info', text: t.settings.remindersPreviewSent }
                        : { tone: 'alert', text: t.settings.remindersDenied },
                    )
                  })
                }}
              />
            </>
          ) : null}
        </Card>

        {/* AI assistant (MCP) */}
        {data ? (
          <Card style={{ gap: space.sm }}>
            <View style={styles.titleRow}>
              <Kicker>{t.settings.assistant}</Kicker>
              <StatusBadge
                tone={data.apiKeys.connected ? 'up' : 'neutral'}
                label={
                  data.apiKeys.connected
                    ? t.settings.assistantConnected
                    : t.settings.assistantNotConnected
                }
              />
            </View>
            <Text
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={{ fontSize: 13, lineHeight: 19, color: c.inkSoft }}
            >
              {t.settings.assistantHint}
            </Text>
            <MonoText style={{ fontSize: 12, color: c.accent }}>{data.mcpUrl}</MonoText>
            <Button
              label={t.settings.setupGuide}
              variant="quiet"
              onPress={() => void WebBrowser.openBrowserAsync(ASSISTANTS_URL)}
            />
            {data.apiKeys.keys.map((k) => (
              <View key={k.id} style={[styles.keyRow, { borderTopColor: c.hairline }]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                    style={{ fontSize: 14, fontWeight: '500', color: c.ink }}
                  >
                    {k.label}
                  </Text>
                  <MonoText style={{ fontSize: 11, color: c.inkFaint }}>
                    {k.keyPrefix}… · {k.scope ?? 'unknown'}
                  </MonoText>
                </View>
                <Button
                  label={t.settings.disconnect}
                  variant="quiet"
                  compact={true}
                  onPress={() => handleDisconnectKey(k.id, k.label)}
                />
              </View>
            ))}
          </Card>
        ) : null}

        {/* Export full ledger ZIP */}
        <Card style={{ gap: space.md }}>
          <Kicker>{t.settings.dataExport}</Kicker>
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={{ fontSize: 13, lineHeight: 19, color: c.inkSoft }}
          >
            {t.settings.exportLede}
          </Text>
          <Button
            label={exporting ? t.settings.exporting : t.settings.exportButton}
            variant="quiet"
            busy={exporting}
            onPress={() => void handleExport()}
          />
        </Card>

        {/* Privacy & Terms + Sign out */}
        <Card style={{ gap: space.sm }}>
          <Kicker>{t.settings.privacyAndTerms}</Kicker>
          <Button
            label={t.auth.privacy}
            variant="quiet"
            onPress={() => void WebBrowser.openBrowserAsync(PRIVACY_URL)}
          />
          <Button
            label={t.auth.terms}
            variant="quiet"
            onPress={() => void WebBrowser.openBrowserAsync(TERMS_URL)}
          />
          <Button label={t.settings.signOut} variant="quiet" onPress={() => void signOut(null)} />
        </Card>

        {/* In-app membership deletion (Apple & Google compliance) */}
        <Card style={{ gap: space.md, borderColor: c.down }}>
          <Kicker style={{ color: c.down }}>{t.settings.deleteSection}</Kicker>
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={{ fontSize: 13, lineHeight: 19, color: c.inkSoft }}
          >
            {t.settings.deleteLede}
          </Text>
          <Field
            label={t.settings.deleteEmailLabel}
            value={confirmEmail}
            onChangeText={setConfirmEmail}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            textContentType="none"
            keyboardType="email-address"
            placeholder={session?.user.email ?? 'you@example.com'}
          />
          {userHasPassword ? (
            <Field
              label={t.settings.deletePasswordLabel}
              value={deletePassword}
              onChangeText={setDeletePassword}
              secureTextEntry={true}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              textContentType="none"
            />
          ) : (
            <View style={{ gap: space.sm }}>
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 12, lineHeight: 17, color: c.inkSoft }}
              >
                {t.settings.deletePasswordlessHint}
              </Text>
              {linkedProviders.map((prov) => (
                <Button
                  key={prov}
                  label={`${t.settings.reverifyWith} ${prov === 'apple' ? 'Apple' : 'Google'}`}
                  variant="quiet"
                  compact={true}
                  onPress={() => {
                    if (session) {
                      void signInWithSocial(session.origin, prov)
                        .then(() => setFeedback({ tone: 'info', text: t.settings.reverifySuccess }))
                        .catch((err) => {
                          const msg = err instanceof Error ? err.message : ''
                          if (msg !== 'browserCancelled') {
                            setFeedback({ tone: 'alert', text: msg || t.auth.socialFailed })
                          }
                        })
                    }
                  }}
                />
              ))}
            </View>
          )}
          <Button
            label={deleting ? t.common.deleting : t.settings.deleteButton}
            variant="danger"
            busy={deleting}
            onPress={confirmDeleteMembership}
          />
        </Card>

        <Disclaimer text={t.disclaimer} />
      </ScreenScroll>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chipRow: {
    gap: 8,
    paddingVertical: 2,
  },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    minHeight: TOUCH,
  },
  keyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
    minHeight: TOUCH,
  },
})
