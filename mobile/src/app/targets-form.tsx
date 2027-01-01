import { CATEGORY_KEYS } from '@portfolio/shared'
import { useState } from 'react'
import { Text } from 'react-native'
import { useSettingsQuery } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { deviceDecimalMark } from '@/lib/decimalMark'
import { same } from '@/lib/drafts'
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
  const mark = deviceDecimalMark()
  const stored = useSettingsQuery().data?.settings
  const [typed, setTyped] = useState<Partial<TargetsDraft>>({})
  const asStored = targetsDraftOf(stored?.targets, stored?.driftPoints, mark)
  const draft: TargetsDraft = { ...asStored, ...typed }
  const unsaved = !same(draft, asStored)
  const { busy, error, guard, problem, save, refuse, confirm, leave } = useWrite(draft, {
    unsaved,
    newer: null,
  })

  async function store(body: Record<string, unknown>) {
    await api.updateSettings(body)
    leave()
  }

  function handleSave() {
    const read = readTargetsDraft(draft, mark)
    if ('sum' in read) {
      refuse(fill(t.targets.sum, { sum: formatQuantity(read.sum, locale) }))
    } else {
      save(read, ({ driftPoints, ...shares }) =>
        // What is on screen can be older than the server. A limit left alone is not written over.
        store(typed.driftPoints === undefined ? shares : { ...shares, driftPoints }),
      )
    }
  }

  return (
    <EditorScreen
      title={t.targets.title}
      error={error}
      busy={busy}
      guard={guard}
      ready={stored !== undefined}
      onSave={handleSave}
      actions={
        stored?.targets ? (
          <Button
            label={t.targets.remove}
            variant="danger"
            disabled={busy}
            onPress={() =>
              confirm(
                t.targets.remove,
                t.targets.removeConfirm,
                () => store({ allocationTargets: null, driftPoints: null }),
                t.targets.remove,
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
      <DecimalField
        label={t.targets.driftPoints}
        hint={t.targets.driftHint}
        value={draft.driftPoints}
        onChangeText={(text) => setTyped((now) => ({ ...now, driftPoints: text }))}
        error={problem('driftPoints')}
      />
    </EditorScreen>
  )
}
