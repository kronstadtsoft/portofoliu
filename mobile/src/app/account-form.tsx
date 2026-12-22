import {
  ACCOUNT_TYPE_LABELS,
  ACCOUNT_TYPES,
  type AccountType,
  CURRENCY_CODES,
  type CurrencyCode,
} from '@portfolio/shared'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert, ScrollView, StyleSheet, View } from 'react-native'
import { useInvalidateLedger } from '@/hooks/useLedger'
import { useI18n } from '@/i18n'
import { ApiError } from '@/lib/api'
import { closeKeyboard } from '@/lib/keyboard'
import { useSession } from '@/lib/session'
import { Button, Chip, Field, Kicker, Notice, ScreenScroll } from '@/ui/primitives'
import { space } from '@/ui/theme'

export default function AccountFormScreen() {
  const { t } = useI18n()
  const { api, session } = useSession()
  const invalidate = useInvalidateLedger()
  const queryClient = useQueryClient()
  const params = useLocalSearchParams<{ id?: string }>()
  const editId = params.id ? Number(params.id) : null

  const accountsQuery = useQuery({
    queryKey: ['accounts', session?.user.id],
    enabled: session !== null && editId !== null,
    queryFn: () => api.getAccounts(),
  })
  const existing =
    editId === null ? null : (accountsQuery.data?.accounts.find((a) => a.id === editId) ?? null)

  const [name, setName] = useState('')
  const [type, setType] = useState<AccountType>('broker')
  const [institution, setInstitution] = useState('')
  const [currency, setCurrency] = useState<CurrencyCode>('EUR')
  const [seeded, setSeeded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (seeded || !existing) {
      return
    }
    setName(existing.name)
    if (existing.type && ACCOUNT_TYPES.includes(existing.type as AccountType)) {
      setType(existing.type as AccountType)
    }
    setInstitution(existing.institution ?? '')
    if (existing.currency) {
      setCurrency(existing.currency)
    }
    setSeeded(true)
  }, [seeded, existing])

  async function refreshAll() {
    await Promise.all([invalidate(), queryClient.invalidateQueries({ queryKey: ['accounts'] })])
  }

  async function handleSave() {
    setError(null)
    if (!name.trim()) {
      setError('Give the account a name.')
      return
    }
    setSaving(true)
    await closeKeyboard()
    try {
      const payload = {
        name: name.trim(),
        type,
        institution: institution.trim() || null,
        currency,
      }
      if (editId === null) {
        await api.createAccount(payload)
      } else {
        await api.updateAccount(editId, payload)
      }
      await refreshAll()
      router.back()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.common.offlineError)
    } finally {
      setSaving(false)
    }
  }

  function confirmArchive() {
    if (editId === null || !existing) {
      return
    }
    Alert.alert(
      existing.archived ? 'Unarchive account' : t.holdings.archiveAccount,
      existing.archived
        ? 'Reopen this account? Closed holdings stay closed.'
        : t.holdings.archiveConfirm,
      [
        { text: t.common.cancel, style: 'cancel' },
        {
          text: t.common.confirm,
          onPress: () => {
            void (async () => {
              setSaving(true)
              await closeKeyboard()
              try {
                await api.updateAccount(editId, { archived: !existing.archived })
                await refreshAll()
                router.back()
              } catch (err) {
                setError(err instanceof ApiError ? err.message : t.common.offlineError)
              } finally {
                setSaving(false)
              }
            })()
          },
        },
      ],
    )
  }

  function confirmDelete() {
    if (editId === null) {
      return
    }
    Alert.alert(t.common.delete, t.holdings.deleteAccountConfirm, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.delete,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setSaving(true)
            await closeKeyboard()
            try {
              await api.deleteAccount(editId)
              await refreshAll()
              router.back()
            } catch (err) {
              setError(err instanceof ApiError ? err.message : t.common.offlineError)
            } finally {
              setSaving(false)
            }
          })()
        },
      },
    ])
  }

  return (
    <>
      <Stack.Screen
        options={{ title: editId === null ? t.holdings.newAccount : t.holdings.editAccount }}
      />
      <ScreenScroll keyboardAware={true}>
        {error ? <Notice tone="alert">{error}</Notice> : null}

        <Field
          label={t.holdings.name}
          value={name}
          onChangeText={setName}
          placeholder="Interactive Brokers"
        />
        <Field
          label={t.holdings.institution}
          value={institution}
          onChangeText={setInstitution}
          placeholder="Optional"
        />

        <View style={{ gap: 8 }}>
          <Kicker>{t.holdings.accountType}</Kicker>
          <View style={styles.chipWrap}>
            {ACCOUNT_TYPES.map((opt) => (
              <Chip
                key={opt}
                label={ACCOUNT_TYPE_LABELS[opt]}
                selected={type === opt}
                onPress={() => setType(opt)}
              />
            ))}
          </View>
        </View>

        <View style={{ gap: 8 }}>
          <Kicker>{t.holdings.currency}</Kicker>
          <ScrollView
            horizontal={true}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            {CURRENCY_CODES.map((code) => (
              <Chip
                key={code}
                label={code}
                selected={currency === code}
                onPress={() => setCurrency(code)}
              />
            ))}
          </ScrollView>
        </View>

        <Button
          label={saving ? t.common.saving : t.common.save}
          busy={saving}
          onPress={() => void handleSave()}
        />

        {editId !== null && existing ? (
          <View style={{ gap: space.sm, marginTop: space.sm }}>
            <Button
              label={existing.archived ? 'Unarchive account' : t.holdings.archiveAccount}
              variant="quiet"
              disabled={saving}
              onPress={confirmArchive}
            />
            <Button
              label={t.common.delete}
              variant="danger"
              disabled={saving}
              onPress={confirmDelete}
            />
          </View>
        ) : null}
      </ScreenScroll>
    </>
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
})
