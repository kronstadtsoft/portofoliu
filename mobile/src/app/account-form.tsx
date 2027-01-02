import { ACCOUNT_TYPES, type AccountType, type CurrencyCode } from '@portfolio/shared'
import { useQuery } from '@tanstack/react-query'
import { useLocalSearchParams, useNavigation } from 'expo-router'
import { View } from 'react-native'
import { useDraft } from '@/hooks/useDraft'
import { useSettingsQuery } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { closeWithRecord } from '@/lib/closeScreen'
import { changedFields, type SaveBody } from '@/lib/drafts'
import { useSession } from '@/lib/session'
import type { AccountItem } from '@/lib/types'
import { ChipWrap, CurrencyChips, EditorScreen, useRequestId, useWrite } from '@/ui/forms'
import { perRecord } from '@/ui/perRecord'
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

const readAccount = (draft: AccountDraft, opened: AccountDraft | null): SaveBody =>
  draft.name.trim() === ''
    ? { ok: false, problems: { name: 'required' } }
    : { ok: true, body: changedFields(bodyOf(draft), opened && bodyOf(opened)) }

export default perRecord(AccountFormScreen)

function AccountFormScreen() {
  const { t, locale } = useI18n()
  const { api, session } = useSession()
  const params = useLocalSearchParams<{ id?: string }>()
  const editId = params.id ? Number(params.id) : null

  const accountsQuery = useQuery({
    queryKey: ['accounts', session?.user.id],
    enabled: session !== null && editId !== null,
    queryFn: () => api.getAccounts(),
  })
  const existing =
    editId === null ? null : (accountsQuery.data?.accounts.find((a) => a.id === editId) ?? null)
  const settings = useSettingsQuery()
  const baseCurrency = settings.data?.settings.baseCurrency
  const { draft, opened, held, update, read } = useDraft(
    { ...BLANK, currency: baseCurrency ?? BLANK.currency },
    existing === null ? null : { draft: draftOf(existing), updatedAt: existing.updatedAt ?? null },
    readAccount,
  )
  const { busy, error, guard, problem, save, confirm, leave, orKeepEditing } = useWrite(draft, held)
  const requestId = useRequestId()
  const navigation = useNavigation()

  function handleSave() {
    save(read(), async (body) => {
      if (editId === null) {
        await api.createAccount({ ...body, requestId })
      } else if (Object.keys(body).length > 0) {
        await api.updateAccount(editId, body, opened?.updatedAt)
      }
      leave()
    })
  }

  return (
    <EditorScreen
      title={editId === null ? t.holdings.newAccount : t.holdings.editAccount}
      error={error}
      busy={busy}
      guard={guard}
      ready={editId === null ? baseCurrency !== undefined || settings.isError : opened !== null}
      onSave={handleSave}
      actions={
        editId !== null && existing ? (
          <>
            <Button
              label={existing.archived ? t.holdings.unarchiveAccount : t.holdings.archiveAccount}
              variant="quiet"
              disabled={busy}
              onPress={orKeepEditing(() =>
                confirm(
                  existing.archived ? t.holdings.unarchiveAccount : t.holdings.archiveAccount,
                  existing.archived ? t.holdings.unarchiveConfirm : t.holdings.archiveConfirm,
                  async () => {
                    await api.updateAccount(
                      editId,
                      { archived: !existing.archived },
                      existing.updatedAt,
                    )
                    leave()
                  },
                  t.common.confirm,
                ),
              )}
            />
            <Button
              label={t.common.delete}
              variant="danger"
              disabled={busy}
              onPress={() =>
                confirm(t.common.delete, t.holdings.deleteAccountConfirm, async () => {
                  await api.deleteAccount(editId)
                  // The page of the account under this editor is gone too.
                  leave(() => closeWithRecord(navigation.getState()?.index ?? 0))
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
        error={problem('name')}
        placeholder={fill(t.common.example, { value: 'Interactive Brokers' })}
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
              label={LABELS[locale].accountType[type]}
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
