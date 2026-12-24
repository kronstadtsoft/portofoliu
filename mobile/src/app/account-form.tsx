import {
  ACCOUNT_TYPE_LABELS,
  ACCOUNT_TYPES,
  type AccountType,
  type CurrencyCode,
} from '@portfolio/shared'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { useDraft } from '@/hooks/useDraft'
import { useInvalidateLedger } from '@/hooks/useLedger'
import { useI18n } from '@/i18n'
import { changedFields } from '@/lib/drafts'
import { useSession } from '@/lib/session'
import type { AccountItem } from '@/lib/types'
import { ChipWrap, CurrencyChips, EditorScreen, useWrite } from '@/ui/forms'
import { Button, Chip, Field, Kicker } from '@/ui/primitives'

interface AccountDraft {
  readonly name: string
  readonly type: AccountType
  readonly institution: string
  readonly currency: CurrencyCode
}

const BLANK: AccountDraft = { name: '', type: 'broker', institution: '', currency: 'EUR' }

const draftOf = (account: AccountItem): AccountDraft => ({
  name: account.name,
  type: ACCOUNT_TYPES.find((type) => type === account.type) ?? BLANK.type,
  institution: account.institution ?? '',
  currency: account.currency ?? BLANK.currency,
})

const bodyOf = (draft: AccountDraft): Record<string, unknown> => ({
  name: draft.name.trim(),
  type: draft.type,
  institution: draft.institution.trim() || null,
  currency: draft.currency,
})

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
  const { draft, opened, update } = useDraft(
    BLANK,
    existing === null ? null : { draft: draftOf(existing), updatedAt: null },
  )
  const [nameProblem, setNameProblem] = useState<string | null>(null)
  const { busy, error, setError, run, confirm } = useWrite()

  async function leave() {
    await Promise.all([invalidate(), queryClient.invalidateQueries({ queryKey: ['accounts'] })])
    router.back()
  }

  function handleSave() {
    const body = bodyOf(draft)
    if (body['name'] === '') {
      setNameProblem(t.common.problems.required)
      setError(t.common.fixFields)
      return
    }
    setNameProblem(null)
    void run(async () => {
      if (editId === null) {
        await api.createAccount(body)
      } else if (opened !== null) {
        await api.updateAccount(editId, changedFields(body, bodyOf(opened.draft)))
      }
      await leave()
    })
  }

  return (
    <EditorScreen
      title={editId === null ? t.holdings.newAccount : t.holdings.editAccount}
      error={error}
      busy={busy}
      ready={editId === null || opened !== null}
      onSave={handleSave}
      actions={
        editId !== null && existing ? (
          <>
            <Button
              label={existing.archived ? t.holdings.unarchiveAccount : t.holdings.archiveAccount}
              variant="quiet"
              disabled={busy}
              onPress={() =>
                confirm(
                  existing.archived ? t.holdings.unarchiveAccount : t.holdings.archiveAccount,
                  existing.archived ? t.holdings.unarchiveConfirm : t.holdings.archiveConfirm,
                  async () => {
                    await api.updateAccount(editId, { archived: !existing.archived })
                    await leave()
                  },
                  t.common.confirm,
                )
              }
            />
            <Button
              label={t.common.delete}
              variant="danger"
              disabled={busy}
              onPress={() =>
                confirm(t.common.delete, t.holdings.deleteAccountConfirm, async () => {
                  await api.deleteAccount(editId)
                  await leave()
                })
              }
            />
          </>
        ) : null
      }
    >
      <Field
        label={t.holdings.name}
        value={draft.name}
        onChangeText={(name) => update({ name })}
        error={nameProblem}
        placeholder="Interactive Brokers"
      />
      <Field
        label={t.holdings.institution}
        value={draft.institution}
        onChangeText={(institution) => update({ institution })}
        placeholder={t.common.optional}
      />

      <View style={{ gap: 8 }}>
        <Kicker>{t.holdings.accountType}</Kicker>
        <ChipWrap>
          {ACCOUNT_TYPES.map((type) => (
            <Chip
              key={type}
              label={ACCOUNT_TYPE_LABELS[type]}
              selected={draft.type === type}
              onPress={() => update({ type })}
            />
          ))}
        </ChipWrap>
      </View>

      <View style={{ gap: 8 }}>
        <Kicker>{t.holdings.currency}</Kicker>
        <CurrencyChips value={draft.currency} onChange={(currency) => update({ currency })} />
      </View>
    </EditorScreen>
  )
}
