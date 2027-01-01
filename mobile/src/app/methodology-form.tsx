import {
  isPlainLexical,
  lexicalFromText,
  POLICY_STATUSES,
  type PolicyStatus,
  textFromLexical,
} from '@portfolio/shared'
import { useLocalSearchParams } from 'expo-router'
import { useMemo } from 'react'
import { View } from 'react-native'
import { useDraft } from '@/hooks/useDraft'
import { useMethodologyQuery } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { changedFields, type SaveBody } from '@/lib/drafts'
import { useSession } from '@/lib/session'
import { ChipWrap, EditorScreen, useWrite } from '@/ui/forms'
import { perRecord } from '@/ui/perRecord'
import {
  Button,
  Chip,
  ErrorState,
  Field,
  Kicker,
  LoadingState,
  Note,
  Notice,
} from '@/ui/primitives'

interface Draft {
  readonly title: string
  readonly status: PolicyStatus
  readonly text: string
}

const BLANK: Draft = { title: '', status: 'draft', text: '' }

const readDraft = (draft: Draft, opened: Draft | null): SaveBody => {
  if (draft.title.trim() === '') {
    return { ok: false, problems: { title: 'required' } }
  }
  const { text, ...fields } = changedFields(
    { ...draft, title: draft.title.trim() },
    opened === null ? null : { ...opened },
  )
  return {
    ok: true,
    body: typeof text === 'string' ? { ...fields, body: lexicalFromText(text) } : fields,
  }
}

export default perRecord(MethodologyFormScreen)

function MethodologyFormScreen() {
  const { t, locale } = useI18n()
  const words = t.methodology
  const { api } = useSession()
  const params = useLocalSearchParams<{ id?: string }>()
  const id = Number(params.id ?? 0)
  const query = useMethodologyQuery()
  const document = query.data?.documents.find((one) => one.id === id) ?? null
  const stored = useMemo(
    () =>
      document === null
        ? null
        : {
            draft: {
              title: document.title,
              status: document.status,
              text: textFromLexical(document.body),
            },
            updatedAt: document.updatedAt,
          },
    [document],
  )
  const plain = document === null || isPlainLexical(document.body)
  const { draft, opened, held, update, read } = useDraft<Draft>(BLANK, stored, readDraft)
  // Text the member typed stays theirs to edit, even over a version that gained formatting since.
  const editable = plain || draft.text !== opened?.draft.text
  const { busy, error, guard, problem, save, confirm, leave } = useWrite(draft, held)

  function handleSave() {
    save(read(), async (body) => {
      if (Object.keys(body).length > 0) {
        await api.updateMethodology(id, body, opened?.updatedAt)
      }
      leave()
    })
  }

  return (
    <EditorScreen
      title={words.title}
      error={error}
      busy={busy}
      guard={guard}
      ready={opened !== null}
      onSave={handleSave}
      actions={
        document === null ? null : (
          <Button
            label={t.common.delete}
            variant="danger"
            disabled={busy}
            onPress={() =>
              confirm(t.common.delete, fill(words.remove, { name: document.title }), async () => {
                await api.deleteMethodology(id)
                leave()
              })
            }
          />
        )
      }
    >
      {opened === null ? (
        query.isLoading ? (
          <LoadingState label={t.common.loading} />
        ) : query.isSuccess && !query.isFetching ? (
          <Notice tone="warn">{words.gone}</Notice>
        ) : (
          <ErrorState query={query} />
        )
      ) : (
        <>
          <Field
            label={words.name}
            value={draft.title}
            onChangeText={(title) => update({ title })}
            error={problem('title')}
          />
          <View style={{ gap: 8 }}>
            <Kicker>{words.status}</Kicker>
            <ChipWrap>
              {POLICY_STATUSES.map((status) => (
                <Chip
                  key={status}
                  label={LABELS[locale].policyStatus[status]}
                  selected={draft.status === status}
                  onPress={() => update({ status })}
                />
              ))}
            </ChipWrap>
            {draft.status === 'current' && opened.draft.status !== 'current' ? (
              <Note>{words.archives}</Note>
            ) : null}
          </View>
          <Field
            label={words.text}
            hint={editable ? words.textHint : words.formatted}
            value={draft.text}
            onChangeText={(text) => update({ text })}
            multiline={true}
            editable={editable}
          />
        </>
      )}
    </EditorScreen>
  )
}
