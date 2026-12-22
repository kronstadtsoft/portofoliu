export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  // OAuth/PKCE browser sign-in returns to `portofoliu://auth-callback?code=...&state=...`.
  // `expo-web-browser` resolves the session promise directly; redirect Expo Router back to `/`
  // so it never opens an Unmatched Route screen or renders the callback URL.
  if (path.startsWith('portofoliu://auth-callback') || path.includes('auth-callback')) {
    return '/'
  }
  return path
}
