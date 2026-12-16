import { POLICY_TITLE, type PolicyStatus, policySkeletonDoc } from '@portfolio/shared'
import { docsOf, query } from './cms-json'
import type { CmsReader } from './cms-read.server'
import { type WriteResult, writeDoc } from './ledger-write.server'
import { textToLexical } from './lexical-text'
import { type PolicyDoc, type PolicyVersion, toPolicy, toVersion } from './policy-fields'
import { requireRow } from './row.server'

const POLICY_LIMIT = 100

const VERSION_LIMIT = 50

export async function listPolicies(cms: CmsReader): Promise<readonly PolicyDoc[]> {
  const body = await cms.read(
    `/api/policies?${query({ depth: '0', limit: String(POLICY_LIMIT), sort: '-updatedAt' })}`,
  )
  return docsOf(body).flatMap((record) => {
    const policy = toPolicy(record)
    return policy === null ? [] : [policy]
  })
}

export async function readPolicy(cms: CmsReader, id: string): Promise<PolicyDoc> {
  const policy = toPolicy(requireRow(await cms.readMaybe(`/api/policies/${id}?depth=0`)))
  if (policy === null) {
    throw new Response('Not found', { status: 404 })
  }
  return policy
}

export async function listVersions(
  cms: CmsReader,
  policy: PolicyDoc,
): Promise<readonly PolicyVersion[]> {
  const params: Record<string, string> = {
    depth: '0',
    limit: String(VERSION_LIMIT),
    sort: '-updatedAt',
    'where[parent][equals]': String(policy.id),
  }
  if (policy.ownerId !== null) {
    params['where[version.owner][equals]'] = String(policy.ownerId)
  }
  const body = await cms.read(`/api/policies/versions?${query(params)}`)
  return docsOf(body).flatMap((record) => {
    const version = toVersion(record, policy.id)
    return version === null ? [] : [version]
  })
}

export function createPolicy(
  cms: CmsReader,
  data: { title: string; status: PolicyStatus; body: unknown },
): Promise<WriteResult> {
  return writeDoc(cms, '/api/policies', 'POST', data)
}

export function createFromSkeleton(cms: CmsReader): Promise<WriteResult> {
  return createPolicy(cms, {
    title: POLICY_TITLE,
    status: 'current',
    body: policySkeletonDoc(),
  })
}

export function createBlank(cms: CmsReader): Promise<WriteResult> {
  return createPolicy(cms, { title: POLICY_TITLE, status: 'current', body: textToLexical('') })
}
