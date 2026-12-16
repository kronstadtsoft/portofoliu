import { type ApiKeyScope, isApiKeyScope } from '@portfolio/shared'
import { getMcpAuthContext } from 'agents/mcp/server'
import { asNumber, asText } from './json'

interface McpGrant {
  readonly key: string
  readonly keyId: number
  readonly scope: ApiKeyScope
}

const grantIn = (props: Record<string, unknown> | undefined): McpGrant | null => {
  const key = asText(props?.['key'])
  const keyId = asNumber(props?.['keyId'])
  const scope = props?.['scope']

  return key === null || keyId === null || !isApiKeyScope(scope) ? null : { key, keyId, scope }
}

const currentGrant = (): McpGrant | null => grantIn(getMcpAuthContext()?.props)

export type { McpGrant }
export { currentGrant }
