const MCP_SERVICE_NAME = 'portfolio-mcp'

const GRANT_ERASURE_BINDING = 'MCP'

const GRANT_ERASURE_ENTRYPOINT = 'GrantErasure'

interface GrantErasureRpc {
  readonly revokeUserGrants: (userId: string) => Promise<number>
  readonly revokeKeyGrants: (userId: string, keyId: number) => Promise<number>
}

// `wrangler types` emits a bare `Service` for a service binding, so the caller narrows the
// method shape itself. This separates a plain object from a binding and nothing more: a live
// stub answers every property name, so it cannot tell a right entrypoint from a wrong one.
// apps/mcp/test/erasure.test.ts proves both halves against a real binding in workerd.
//
// The probe throws when the bound worker is unreachable, which is a state of its own. The
// caller catches it. Do not absorb it here, because a caller that cannot tell an unreachable
// worker from a missing binding reports the wrong fault to an operator.
const isGrantErasureRpc = (value: object): value is GrantErasureRpc =>
  'revokeUserGrants' in value && typeof value.revokeUserGrants === 'function'

export type { GrantErasureRpc }
export { GRANT_ERASURE_BINDING, GRANT_ERASURE_ENTRYPOINT, isGrantErasureRpc, MCP_SERVICE_NAME }
