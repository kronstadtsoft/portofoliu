import {
  ALERT_RULE_LABELS,
  type AlertRule,
  ARTIFACT_TYPE_LABELS,
  ARTIFACT_TYPES,
  type ArtifactType,
  RESEARCH_STATUS_LABELS,
  textFromLexical,
} from '@portfolio/shared'
import * as DocumentPicker from 'expo-document-picker'
import * as Haptics from 'expo-haptics'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import * as Sharing from 'expo-sharing'
import { useState } from 'react'
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native'
import { useInvalidateLedger, useResearchDetailQuery } from '@/hooks/useLedger'
import { useI18n } from '@/i18n'
import { ApiError } from '@/lib/api'
import { shareableFile } from '@/lib/cache'
import { readDecimal } from '@/lib/decimalMark'
import { formatIsoDay, formatMoney, formatNumber, formatSignedPct } from '@/lib/format'
import { closeKeyboard } from '@/lib/keyboard'
import { useSession } from '@/lib/session'
import { BuyZoneBar, MarginGauge } from '@/ui/Charts'
import { DecimalField } from '@/ui/forms'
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
import { fonts, MAX_FONT_SCALE, space, TOUCH, useColors } from '@/ui/theme'

export default function ResearchDetailScreen() {
  const c = useColors()
  const { t, locale } = useI18n()
  const { api } = useSession()
  const invalidate = useInvalidateLedger()
  const params = useLocalSearchParams<{ id?: string }>()
  const id = params.id ?? ''

  const query = useResearchDetailQuery(id)
  const note = query.data

  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionInfo, setActionInfo] = useState<string | null>(null)
  const [updateText, setUpdateText] = useState('')
  const [showAddAlert, setShowAddAlert] = useState(false)
  const [alertRule, setAlertRule] = useState<AlertRule>('crosses-below')
  const [alertThreshold, setAlertThreshold] = useState('')
  const [artifactType, setArtifactType] = useState<ArtifactType>('annual-report')
  const [uploadingArtifact, setUploadingArtifact] = useState(false)
  const [openingArtifactId, setOpeningArtifactId] = useState<number | null>(null)

  if (query.isLoading && !note) {
    return (
      <>
        <Stack.Screen options={{ title: t.research.title }} />
        <LoadingState label={t.common.loading} />
      </>
    )
  }

  if (!note) {
    return (
      <>
        <Stack.Screen options={{ title: t.research.title }} />
        <ErrorState
          message={query.error instanceof Error ? query.error.message : t.common.offlineError}
          retryLabel={t.common.retry}
          onRetry={() => void query.refetch()}
        />
      </>
    )
  }

  const thesisText = textFromLexical(note.thesis)
  const bullText = textFromLexical(note.bullCase)
  const bearText = textFromLexical(note.bearCase)
  const valueLabel =
    note.upside.basis === 'ev' ? t.research.expectedValue : t.research.intrinsicValue
  const valueCurrency = note.valuation.currency ?? note.quote?.currency ?? 'EUR'

  async function toggleChecklist(key: string) {
    if (!note) {
      return
    }
    setActionError(null)
    void Haptics.selectionAsync()
    const next = note.checklist.map((item) =>
      item.key === key ? { ...item, checked: !item.checked } : item,
    )
    try {
      await api.updateResearch(note.id, { checklistItems: next }, note.updatedAt)
      await invalidate()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : t.common.offlineError)
    }
  }

  async function handleConfirmZone() {
    if (!note) {
      return
    }
    setBusy(true)
    setActionError(null)
    try {
      await api.confirmBuyZone(note.id)
      await invalidate()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : t.common.offlineError)
    } finally {
      setBusy(false)
    }
  }

  async function handleLogUpdate() {
    if (!note || !updateText.trim()) {
      return
    }
    setBusy(true)
    setActionError(null)
    await closeKeyboard()
    try {
      await api.addResearchUpdate(note.id, {
        note: updateText.trim(),
        date: note.today,
        priceAtUpdate: note.quote?.price ?? null,
      })
      setUpdateText('')
      await invalidate()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : t.common.offlineError)
    } finally {
      setBusy(false)
    }
  }

  async function handleAddAlert() {
    if (!note) {
      return
    }
    setActionError(null)
    const body: Record<string, unknown> = {
      research: Number(note.id),
      rule: alertRule,
      active: true,
    }
    if (alertRule !== 'enters-buy-zone') {
      const entry = readDecimal(alertThreshold)
      if (entry.kind !== 'number' || entry.value <= 0) {
        setActionError(t.research.badThreshold)
        return
      }
      body['threshold'] = entry.value
      if (alertRule === 'crosses-above' || alertRule === 'crosses-below') {
        body['currency'] = note.quote?.currency ?? note.valuation.currency ?? 'EUR'
      }
    }
    setBusy(true)
    await closeKeyboard()
    try {
      await api.createAlert(body)
      setAlertThreshold('')
      setShowAddAlert(false)
      await invalidate()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : t.common.offlineError)
    } finally {
      setBusy(false)
    }
  }

  async function handleToggleAlert(alertId: number, paused: boolean) {
    setActionError(null)
    try {
      await api.updateAlert(alertId, { active: paused })
      await invalidate()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : t.common.offlineError)
    }
  }

  function handleDeleteAlert(alertId: number) {
    Alert.alert(t.common.delete, 'Remove this price alert?', [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.delete,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await api.deleteAlert(alertId)
              await invalidate()
            } catch (err) {
              setActionError(err instanceof ApiError ? err.message : t.common.offlineError)
            }
          })()
        },
      },
    ])
  }

  async function handleAttachDocument() {
    setActionError(null)
    setActionInfo(null)
    const picked = await DocumentPicker.getDocumentAsync({
      type: [
        'application/pdf',
        'image/png',
        'image/jpeg',
        'text/plain',
        'text/csv',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ],
      copyToCacheDirectory: true,
    })
    if (picked.canceled || !picked.assets?.[0]) {
      return
    }
    const asset = picked.assets[0]
    setUploadingArtifact(true)
    try {
      await api.uploadResearchArtifact(
        id,
        {
          uri: asset.uri,
          name: asset.name,
          mimeType: asset.mimeType ?? 'application/octet-stream',
        },
        artifactType,
      )
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      setActionInfo(t.research.documentAttached)
      await invalidate()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : t.common.offlineError)
    } finally {
      setUploadingArtifact(false)
    }
  }

  async function handleOpenArtifact(artifactId: number, filename: string) {
    setActionError(null)
    setOpeningArtifactId(artifactId)
    try {
      const {
        bytes,
        filename: resolvedName,
        mimeType,
      } = await api.downloadArtifactBytes(artifactId, filename)
      const safeName = resolvedName.replaceAll(/[^a-zA-Z0-9._-]/g, '_')
      const localFile = shareableFile(safeName, bytes)
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(localFile.uri, {
          mimeType,
          dialogTitle: resolvedName,
        })
      }
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : t.common.offlineError)
    } finally {
      setOpeningArtifactId(null)
    }
  }

  function handleDeleteArtifact(artifactId: number) {
    Alert.alert(t.common.delete, t.research.documentDeleteTitle, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.delete,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setActionError(null)
            try {
              await api.deleteArtifact(artifactId)
              setActionInfo(t.research.documentDeleted)
              await invalidate()
            } catch (err) {
              setActionError(err instanceof ApiError ? err.message : t.common.offlineError)
            }
          })()
        },
      },
    ])
  }

  const filledIndicators = note.indicators.filter((i) => i.value !== null)

  return (
    <>
      <Stack.Screen options={{ title: note.company }} />
      <ScreenScroll
        keyboardAware={true}
        refreshing={query.isRefetching}
        onRefresh={() => void query.refetch()}
      >
        <DisplayHeading
          title={note.company}
          kicker={[note.ticker, RESEARCH_STATUS_LABELS[note.status]].filter(Boolean).join(' · ')}
          aside={
            <Button
              label={t.common.edit}
              variant="quiet"
              compact={true}
              onPress={() => router.push(`/research-form?id=${note.id}`)}
            />
          }
        />

        {actionError ? <Notice tone="alert">{actionError}</Notice> : null}
        {actionInfo ? <Notice tone="info">{actionInfo}</Notice> : null}

        {note.description ? (
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={{ fontSize: 15, lineHeight: 22, color: c.inkSoft }}
          >
            {note.description}
          </Text>
        ) : null}

        {/* Margin of safety & Intrinsic value gauge */}
        <Card style={{ gap: space.md }}>
          <Kicker>{t.research.marginOfSafety}</Kicker>
          <View style={styles.splitRow}>
            <Text
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={{
                fontFamily: fonts.display,
                fontSize: 34,
                letterSpacing: -1,
                color:
                  note.margin === null
                    ? c.inkFaint
                    : note.margin > 0
                      ? c.up
                      : note.margin < 0
                        ? c.down
                        : c.ink,
              }}
            >
              {note.margin === null ? '—' : formatSignedPct(note.margin, 1, locale)}
            </Text>
            {note.quote ? (
              <View style={{ alignItems: 'flex-end' }}>
                <Kicker>{t.research.latestPrice}</Kicker>
                <MonoText style={{ fontSize: 16, fontWeight: '600', marginTop: 2 }}>
                  {formatMoney(note.quote.price, note.quote.currency, { locale })}
                </MonoText>
                {note.quote.stale ? (
                  <StatusBadge
                    tone="flag"
                    label={`${t.research.notRefreshed} · ${formatIsoDay(note.quote.checkedAt, locale)}`}
                  />
                ) : null}
              </View>
            ) : null}
          </View>

          {note.upside.value !== null && note.quote && note.comparable ? (
            <MarginGauge
              price={note.quote.price}
              value={note.upside.value}
              currency={valueCurrency}
              priceLabel={t.research.price}
              valueLabel={valueLabel}
              locale={locale}
            />
          ) : note.upside.value === null ? null : (
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 14, color: c.inkSoft }}>
              {valueLabel}:{' '}
              <MonoText style={{ fontSize: 14, fontWeight: '600' }}>
                {formatMoney(note.upside.value, valueCurrency, { locale })}
              </MonoText>
            </Text>
          )}
        </Card>

        {/* Buy Zone */}
        {note.buyZone ? (
          <Card style={{ gap: space.md }}>
            <View style={styles.splitRow}>
              <Kicker>{t.research.buyZone}</Kicker>
              {note.zoneGap ? (
                <StatusBadge
                  tone={note.zoneGap.inside ? 'up' : 'neutral'}
                  label={
                    note.zoneGap.inside
                      ? t.research.inZone
                      : `${formatSignedPct(note.zoneGap.pct, 1, locale)} ${t.research.vsZone}`
                  }
                />
              ) : null}
            </View>

            <BuyZoneBar
              low={note.buyZone.low}
              high={note.buyZone.high}
              price={
                note.quote && note.quote.currency === note.buyZone.currency
                  ? note.quote.price
                  : null
              }
              currency={note.buyZone.currency ?? valueCurrency}
              locale={locale}
            />

            {note.buyZone.rationaleNote ? (
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 13, lineHeight: 19, color: c.inkSoft }}
              >
                {note.buyZone.rationaleNote}
              </Text>
            ) : null}

            {note.buyZone.stale ? (
              <View style={{ gap: space.sm }}>
                <Notice tone="warn">{t.research.zoneStale}</Notice>
                <Button
                  label={t.research.confirmZone}
                  variant="quiet"
                  busy={busy}
                  onPress={() => void handleConfirmZone()}
                />
              </View>
            ) : null}
          </Card>
        ) : null}

        {/* Bear / Base / Bull Scenarios */}
        {note.scenarios.rows.length > 0 ? (
          <Card style={{ gap: space.md }}>
            <View style={styles.splitRow}>
              <Kicker>{t.research.scenarios}</Kicker>
              {note.scenarios.expectedValue === null ? null : (
                <MonoText style={{ fontSize: 14, fontWeight: '600', color: c.accent }}>
                  EV {formatMoney(note.scenarios.expectedValue, valueCurrency, { locale })}
                </MonoText>
              )}
            </View>
            {note.scenarios.probabilityWarning ? (
              <Notice tone="warn">{t.research.probWarning}</Notice>
            ) : null}
            {note.scenarios.rows.map((sc) => (
              <View key={sc.id} style={[styles.scenarioRow, { borderTopColor: c.hairline }]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                    style={{ fontSize: 15, fontWeight: '600', color: c.ink }}
                  >
                    {sc.name}
                  </Text>
                  {sc.note ? (
                    <Text
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                      style={{ fontSize: 12, color: c.inkSoft }}
                    >
                      {sc.note}
                    </Text>
                  ) : null}
                </View>
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  <MonoText style={{ fontSize: 15, fontWeight: '600' }}>
                    {sc.valuePerShare === null
                      ? '—'
                      : formatMoney(sc.valuePerShare, valueCurrency, { locale })}
                  </MonoText>
                  <MonoText style={{ fontSize: 12, color: c.inkFaint }}>
                    {sc.probabilityPct === null ? '—' : `${sc.probabilityPct}%`}
                  </MonoText>
                </View>
              </View>
            ))}
          </Card>
        ) : null}

        {/* Thesis / Bull / Bear prose */}
        {thesisText ? (
          <Card style={{ gap: space.sm }}>
            <Kicker>{t.research.thesis}</Kicker>
            <Text
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={{ fontSize: 14, lineHeight: 22, color: c.ink }}
            >
              {thesisText}
            </Text>
          </Card>
        ) : null}

        {bullText ? (
          <Card style={{ gap: space.sm }}>
            <Kicker>{t.research.bullCase}</Kicker>
            <Text
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={{ fontSize: 14, lineHeight: 22, color: c.ink }}
            >
              {bullText}
            </Text>
          </Card>
        ) : null}

        {bearText ? (
          <Card style={{ gap: space.sm }}>
            <Kicker>{t.research.bearCase}</Kicker>
            <Text
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={{ fontSize: 14, lineHeight: 22, color: c.ink }}
            >
              {bearText}
            </Text>
          </Card>
        ) : null}

        {/* Interactive Checklist */}
        {note.checklist.length > 0 ? (
          <Card style={{ gap: space.sm }}>
            <View style={styles.splitRow}>
              <Kicker>{t.research.checklist}</Kicker>
              <MonoText style={{ fontSize: 12, color: c.inkSoft }}>
                {note.checklistScore.met}/{note.checklistScore.total}
              </MonoText>
            </View>
            {note.checklist.map((item) => (
              <Pressable
                key={item.key}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: item.checked }}
                accessibilityLabel={item.label}
                onPress={() => void toggleChecklist(item.key)}
                style={[styles.checkRow, { borderTopColor: c.hairline }]}
              >
                <View
                  style={[
                    styles.checkbox,
                    {
                      borderColor: item.checked ? c.accent : c.hairline,
                      backgroundColor: item.checked ? c.accent : 'transparent',
                    },
                  ]}
                >
                  {item.checked ? (
                    <Text style={{ color: c.onAccent, fontSize: 12, fontWeight: '700' }}>✓</Text>
                  ) : null}
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                    style={{ fontSize: 14, color: c.ink }}
                  >
                    {item.label}
                  </Text>
                  {item.note ? (
                    <Text
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                      style={{ fontSize: 12, color: c.inkSoft }}
                    >
                      {item.note}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            ))}
          </Card>
        ) : null}

        {/* Indicators */}
        {filledIndicators.length > 0 ? (
          <Card style={{ gap: space.md }}>
            <Kicker>{t.research.indicators}</Kicker>
            <View style={styles.indGrid}>
              {filledIndicators.map((ind) => (
                <View key={ind.label} style={styles.indCell}>
                  <Text
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                    style={{ fontSize: 11, color: c.inkFaint }}
                  >
                    {ind.label}
                  </Text>
                  <MonoText style={{ fontSize: 16, fontWeight: '600', marginTop: 2 }}>
                    {ind.value === null
                      ? '—'
                      : `${formatNumber(ind.value, 1, locale)}${ind.suffix}`}
                  </MonoText>
                </View>
              ))}
            </View>
          </Card>
        ) : null}

        {/* Alerts */}
        <Card style={{ gap: space.md }}>
          <View style={styles.splitRow}>
            <Kicker>{t.research.alerts}</Kicker>
            {note.alerts.blocked ? null : (
              <Button
                label={showAddAlert ? t.common.cancel : t.research.addAlert}
                variant="quiet"
                compact={true}
                onPress={() => setShowAddAlert((prev) => !prev)}
              />
            )}
          </View>

          {note.alerts.blocked ? (
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 13, color: c.inkSoft }}>
              {note.alerts.blocked}
            </Text>
          ) : null}

          {showAddAlert ? (
            <View style={{ gap: space.sm, paddingVertical: space.sm }}>
              <View style={styles.chipWrap}>
                {(
                  [
                    'crosses-below',
                    'crosses-above',
                    'day-move-exceeds-pct',
                    'enters-buy-zone',
                  ] as AlertRule[]
                ).map((rule) => (
                  <Chip
                    key={rule}
                    label={ALERT_RULE_LABELS[rule]}
                    selected={alertRule === rule}
                    onPress={() => setAlertRule(rule)}
                  />
                ))}
              </View>
              {alertRule === 'enters-buy-zone' ? null : (
                <DecimalField
                  label={
                    alertRule === 'day-move-exceeds-pct'
                      ? 'Percent (%)'
                      : `Price (${valueCurrency})`
                  }
                  value={alertThreshold}
                  onChangeText={setAlertThreshold}
                  placeholder="0.00"
                />
              )}
              <Button
                label={t.research.addAlert}
                busy={busy}
                onPress={() => void handleAddAlert()}
              />
            </View>
          ) : null}

          {note.alerts.rows.map((al) => (
            <View key={al.id} style={[styles.alertRow, { borderTopColor: c.hairline }]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ fontSize: 14, color: al.paused ? c.inkFaint : c.ink }}
                >
                  {al.sentence}
                </Text>
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ fontSize: 12, color: c.inkFaint }}
                >
                  {al.cooldown}
                  {al.lastFired ? ` · ${al.lastFired}` : ''}
                </Text>
                {al.warning ? (
                  <Text
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                    style={{ fontSize: 12, color: c.flagInk }}
                  >
                    {al.warning}
                  </Text>
                ) : null}
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <Button
                  label={al.paused ? t.research.resume : t.research.pause}
                  variant="quiet"
                  compact={true}
                  onPress={() => void handleToggleAlert(al.id, al.paused)}
                />
                <Button
                  label="×"
                  accessibilityLabel="Delete alert"
                  variant="quiet"
                  compact={true}
                  onPress={() => handleDeleteAlert(al.id)}
                />
              </View>
            </View>
          ))}
        </Card>

        {/* Documents & filings */}
        <Card style={{ gap: space.md }}>
          <Kicker>{t.research.documents}</Kicker>
          <View style={styles.chipWrap}>
            {ARTIFACT_TYPES.map((kind) => (
              <Chip
                key={kind}
                label={ARTIFACT_TYPE_LABELS[kind]}
                selected={artifactType === kind}
                onPress={() => setArtifactType(kind)}
              />
            ))}
          </View>
          <Button
            label={uploadingArtifact ? t.research.uploadingDocument : t.research.attachDocument}
            variant="quiet"
            busy={uploadingArtifact}
            onPress={() => void handleAttachDocument()}
          />
          {note.artifacts.length === 0 ? (
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 13, color: c.inkSoft }}>
              {t.research.noDocuments}
            </Text>
          ) : (
            note.artifacts.map((art) => (
              <View key={art.id} style={[styles.alertRow, { borderTopColor: c.hairline }]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                    numberOfLines={1}
                    style={{ fontSize: 14, fontWeight: '500', color: c.ink }}
                  >
                    {art.filename}
                  </Text>
                  <MonoText style={{ fontSize: 12, color: c.inkFaint }}>
                    {art.typeLabel}
                    {art.filesize ? ` · ${Math.max(1, Math.round(art.filesize / 1024))} KB` : ''}
                  </MonoText>
                </View>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Button
                    label={t.research.openDocument}
                    variant="quiet"
                    compact={true}
                    busy={openingArtifactId === art.id}
                    onPress={() => void handleOpenArtifact(art.id, art.filename)}
                  />
                  <Button
                    label="×"
                    accessibilityLabel={t.research.documentDeleteTitle}
                    variant="quiet"
                    compact={true}
                    onPress={() => handleDeleteArtifact(art.id)}
                  />
                </View>
              </View>
            ))
          )}
        </Card>

        {/* Running updates */}
        <Card style={{ gap: space.md }}>
          <Kicker>{t.research.updates}</Kicker>
          <Field
            label={t.research.addUpdate}
            value={updateText}
            onChangeText={setUpdateText}
            placeholder={t.research.updatePlaceholder}
            multiline={true}
          />
          {updateText.trim() === '' ? null : (
            <Button
              label={t.research.addUpdate}
              busy={busy}
              onPress={() => void handleLogUpdate()}
            />
          )}
          {note.updates.map((upd) => (
            <View key={upd.id} style={[styles.updateRow, { borderTopColor: c.hairline }]}>
              <MonoText style={{ fontSize: 12, color: c.inkFaint }}>
                {formatIsoDay(upd.date, locale)}
              </MonoText>
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 14, lineHeight: 20, color: c.ink }}
              >
                {upd.note}
              </Text>
            </View>
          ))}
        </Card>

        <Disclaimer text={t.disclaimer} />
      </ScreenScroll>
    </>
  )
}

const styles = StyleSheet.create({
  splitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
  },
  scenarioRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: space.sm,
    minHeight: TOUCH,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  indGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.md,
  },
  indCell: {
    minWidth: 110,
    flexBasis: '45%',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
    minHeight: TOUCH,
  },
  updateRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
    gap: 4,
  },
})
