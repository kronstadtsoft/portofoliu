declare module '*.jsonc?raw' {
  const source: string
  // biome-ignore lint/style/noDefaultExport: Vite's `?raw` suffix hands the file's text back as the module's default export — the shape is Vite's, not ours.
  export default source
}

interface Env {
  readonly DEPLOYED_COMMIT?: string
  readonly AGENT_API_KEY?: string
  readonly REFRESH_TOKEN?: string
  readonly ADMIN_TOKEN?: string
  readonly ALERT_TO?: string
  readonly APNS_KEY?: string
  readonly APNS_KEY_ID?: string
  readonly APNS_TEAM_ID?: string
  readonly FCM_SERVICE_ACCOUNT?: string
}
