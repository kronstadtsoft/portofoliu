export interface DeployedVersion {
  readonly commit: string | null
}

export const versionResponse = (commit: string | undefined): Response =>
  Response.json({ commit: commit ?? null } satisfies DeployedVersion, {
    headers: { 'cache-control': 'no-store' },
  })
