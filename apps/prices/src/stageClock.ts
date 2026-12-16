const STAGES = ['gatherMs', 'quotesMs', 'fxMs', 'tenantsMs', 'fetchLogMs'] as const

type Stage = (typeof STAGES)[number]

type StageTimings = Readonly<Record<Stage, number>>

const STAGE_LABELS: Readonly<Record<Stage, string>> = {
  gatherMs: 'gather',
  quotesMs: 'quotes',
  fxMs: 'fx',
  tenantsMs: 'tenants',
  fetchLogMs: 'fetch log',
}

interface StageClock {
  readonly time: <T>(stage: Stage, work: () => Promise<T>) => Promise<T>
  readonly timings: () => StageTimings
  readonly failedIn: () => Stage | null
}

const describeTimings = (timings: StageTimings): string =>
  STAGES.map((stage) => `${STAGE_LABELS[stage]} ${timings[stage]} ms`).join(', ')

const startStageClock = (): StageClock => {
  const spent: Partial<Record<Stage, number>> = {}
  let failed: Stage | null = null

  return {
    time: async (stage, work) => {
      const started = Date.now()

      try {
        return await work()
      } catch (error) {
        failed = stage

        throw error
      } finally {
        spent[stage] = Date.now() - started
      }
    },
    timings: () =>
      Object.fromEntries(STAGES.map((stage) => [stage, spent[stage] ?? 0])) as StageTimings,
    failedIn: () => failed,
  }
}

export type { StageClock, StageTimings }
export { describeTimings, STAGE_LABELS, startStageClock }
