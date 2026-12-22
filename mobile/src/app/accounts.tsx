import { ACCOUNT_TYPE_LABELS, type AccountType } from '@portfolio/shared'
import { useQuery } from '@tanstack/react-query'
import { router, Stack } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useI18n } from '@/i18n'
import { useSession } from '@/lib/session'
import {
  Button,
  Card,
  CurrencyChip,
  DisplayHeading,
  ErrorState,
  LoadingState,
  ScreenScroll,
  StatusBadge,
} from '@/ui/primitives'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from '@/ui/theme'

export default function AccountsScreen() {
  const c = useColors()
  const { t } = useI18n()
  const { api, session } = useSession()

  const query = useQuery({
    queryKey: ['accounts', session?.user.id],
    enabled: session !== null,
    queryFn: () => api.getAccounts(),
  })

  return (
    <>
      <Stack.Screen options={{ title: t.holdings.accountsTitle }} />
      {query.isLoading && !query.data ? (
        <LoadingState label={t.common.loading} />
      ) : query.isError && !query.data ? (
        <ErrorState
          message={query.error instanceof Error ? query.error.message : t.common.offlineError}
          retryLabel={t.common.retry}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <ScreenScroll refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
          <DisplayHeading
            title={t.holdings.accountsTitle}
            aside={
              <Button
                label={t.holdings.newAccount}
                compact={true}
                onPress={() => router.push('/account-form')}
              />
            }
          />
          <Card style={{ gap: 0, paddingVertical: space.sm }}>
            {(query.data?.accounts ?? []).length === 0 ? (
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 14, color: c.inkSoft, paddingVertical: space.md }}
              >
                {t.common.empty}
              </Text>
            ) : (
              (query.data?.accounts ?? []).map((acc, idx) => (
                <Pressable
                  key={acc.id}
                  accessibilityRole="button"
                  onPress={() => router.push(`/account-form?id=${acc.id}`)}
                  style={[
                    styles.row,
                    idx > 0
                      ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.hairline }
                      : null,
                  ]}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                      style={{ fontSize: 16, fontWeight: '500', color: c.ink }}
                    >
                      {acc.name}
                    </Text>
                    <Text
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                      style={{ fontSize: 12, color: c.inkFaint }}
                    >
                      {[
                        acc.institution,
                        acc.type
                          ? (ACCOUNT_TYPE_LABELS[acc.type as AccountType] ?? acc.type)
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    {acc.archived ? <StatusBadge label={t.common.archived} tone="flag" /> : null}
                    {acc.currency ? <CurrencyChip code={acc.currency} /> : null}
                  </View>
                </Pressable>
              ))
            )}
          </Card>
        </ScreenScroll>
      )}
    </>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    minHeight: TOUCH,
    paddingVertical: space.md,
  },
})
