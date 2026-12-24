import { CATEGORY_KEYS } from '@portfolio/shared'
import { router } from 'expo-router'
import { useState } from 'react'
import { Text } from 'react-native'
import { useInvalidateLedger, useSettingsQuery } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { deviceDecimalMark } from '@/lib/decimalMark'
import { formatQuantity } from '@/lib/format'
import { useSession } from '@/lib/session'
import { readTargetsDraft, type TargetsDraft, targetsDraftOf } from '@/lib/targets'
import { DecimalField, EditorScreen, useWrite } from '@/ui/forms'
import { Button } from '@/ui/primitives'
import { MAX_FONT_SCALE, useColors } from '@/ui/theme'

export default function TargetsFormScreen() {
  const c = useColors()
  const { t, locale } = useI18n()
  const { api } = useSession()
  const invalidate = useInvalidateLedger()
  const mark = deviceDecimalMark()
  const stored = useSettingsQuery().data?.settings
  const [typed, setTyped] = useState<Partial<TargetsDraft>>({})
  const [missed, setMissed] = useState<{ readonly sum: number; readonly typed: object } | null>(
    null,
  )
  const draft: TargetsDraft = { ...targetsDraftOf(stored?.targets, mark), ...typed }
  const { busy, error, problem, save, confirm } = useWrite(draft)

  async function store(body: Record<string, unknown>) {
    await api.updateSettings(body)
    // The record is saved by now, so the editor closes without waiting for the screens behind it.
    void invalidate()
    router.back()
  }

  function handleSave() {
    const read = readTargetsDraft(draft, mark)
    if ('sum' in read) {
      setMissed({ sum: read.sum, typed })
    } else {
      setMissed(null)
      save(read, store)
    }
  }

  // The sum is wrong only until a share is typed again.
  const sumError =
    missed === null || missed.typed !== typed
      ? null
      : fill(t.targets.sum, { sum: formatQuantity(missed.sum, locale) })

  return (
    <EditorScreen
      title={t.targets.title}
      error={sumError ?? error}
      busy={busy}
      ready={stored !== undefined}
      onSave={handleSave}
      actions={
        stored?.targets ? (
          <Button
            label={t.targets.remove}
            variant="danger"
            disabled={busy}
            onPress={() =>
              confirm(t.targets.remove, t.targets.removeConfirm, () =>
                store({ allocationTargets: null }),
              )
            }
          />
        ) : null
      }
    >
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{ fontSize: 14, lineHeight: 20, color: c.inkSoft }}
      >
        {t.targets.lede}
      </Text>
      {CATEGORY_KEYS.map((key) => (
        <DecimalField
          key={key}
          label={fill(t.targets.share, { category: t.dashboard.categories[key] })}
          value={draft[key]}
          onChangeText={(text) => setTyped((now) => ({ ...now, [key]: text }))}
          error={problem(key)}
          placeholder="0"
        />
      ))}
    </EditorScreen>
  )
}
