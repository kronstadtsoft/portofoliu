import { useLocalSearchParams } from 'expo-router'
import { useHoldingAlertsQuery } from '@/hooks/useLedger'
import { useI18n } from '@/i18n'
import { AlertsCard } from '@/ui/AlertsCard'
import { perRecord } from '@/ui/perRecord'
import { DisplayHeading } from '@/ui/primitives'
import { SheetScreen } from '@/ui/SheetScreen'

export default perRecord(HoldingAlertsScreen)

function HoldingAlertsScreen() {
  const { t } = useI18n()
  const params = useLocalSearchParams<{ id?: string }>()
  const id = Number(params.id ?? 0)
  const query = useHoldingAlertsQuery(id)
  return (
    <SheetScreen title={t.alerts.title} query={query}>
      {(data) => (
        <>
          <DisplayHeading title={data.name} />
          <AlertsCard board={data.alerts} subject={{ holding: id }} timeZone={data.timeZone} />
        </>
      )}
    </SheetScreen>
  )
}
