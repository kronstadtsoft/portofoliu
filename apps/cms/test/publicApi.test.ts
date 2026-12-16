import { mintApiKeyToken } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import {
  classifyPublicRequest,
  normalisedPath,
  PUBLIC_COLLECTION_SLUGS,
  PUBLIC_ROOT_SEGMENTS,
  rateLimitKeyFor,
} from '../src/auth/publicApi'
import { Accounts } from '../src/collections/Accounts'
import { AlertEvents } from '../src/collections/AlertEvents'
import { Alerts } from '../src/collections/Alerts'
import { ApiKeys } from '../src/collections/ApiKeys'
import { ApiKeyUsage } from '../src/collections/ApiKeyUsage'
import { Artifacts } from '../src/collections/Artifacts'
import { ChecklistTemplates } from '../src/collections/ChecklistTemplates'
import { Events } from '../src/collections/Events'
import { FxRates } from '../src/collections/FxRates'
import { Holdings } from '../src/collections/Holdings'
import { Policies } from '../src/collections/Policies'
import { PriceFetchLog } from '../src/collections/PriceFetchLog'
import { Prices } from '../src/collections/Prices'
import { Research } from '../src/collections/Research'
import { Snapshots } from '../src/collections/Snapshots'
import { Tags } from '../src/collections/Tags'
import { UserSettings } from '../src/collections/UserSettings'
import { Users } from '../src/collections/Users'

const fromEdge = (ip: string): Headers => new Headers({ 'CF-Connecting-IP': ip })

const fromServiceBinding = (): Headers =>
  new Headers({ authorization: 'users API-Key not-a-real-key', 'content-type': 'application/json' })

const plain = (): Headers => new Headers()

const withKey = (): Headers => new Headers({ authorization: `Bearer ${mintApiKeyToken()}` })

describe('classifyPublicRequest', () => {
  it('sorts the auth endpoints from the rest of the API', () => {
    expect(classifyPublicRequest('/api/users/login', plain())).toBe('auth')
    expect(classifyPublicRequest('/api/users/forgot-password', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/prices', plain())).toBe('api')
    expect(classifyPublicRequest('/admin', plain())).toBe('allow')
  })

  it('refuses an anonymous auth endpoint nobody has heard of yet', () => {
    expect(classifyPublicRequest('/api/users/passkey-register', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/users/magic-link', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/users/first-register', plain())).toBe('refuse')
  })

  it('still refuses a renamed recovery endpoint', () => {
    expect(classifyPublicRequest('/api/users/forgot-password-v2', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/users/verify/some-token', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/users/resend-verification', plain())).toBe('refuse')
  })

  it('keeps registration and the password-from-link step behind the web app', () => {
    expect(classifyPublicRequest('/api/users/register', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/users/complete-signup', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/users/complete-signup', withKey())).toBe('refuse')
    expect(classifyPublicRequest('/api/users/link-address', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/users/link-address', withKey())).toBe('refuse')
  })

  it('keeps the account export behind the web app, key or no key', () => {
    expect(classifyPublicRequest('/api/users/export', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/users/export', withKey())).toBe('refuse')
  })

  it('leaves a user document to the collection access control', () => {
    expect(classifyPublicRequest('/api/users/7', plain())).toBe('api')
    expect(classifyPublicRequest('/api/users/7/versions', plain())).toBe('api')
  })

  it('keeps the admin panel working on the public origin', () => {
    expect(classifyPublicRequest('/api/users/me', plain())).toBe('api')
    expect(classifyPublicRequest('/api/users/logout', plain())).toBe('api')
    expect(classifyPublicRequest('/api/users/refresh-token', plain())).toBe('api')
    expect(classifyPublicRequest('/api/users/access/7', plain())).toBe('api')
    expect(classifyPublicRequest('/api/users/unlock', plain())).toBe('refuse')
  })

  it('sorts a pat_ bearer into a verdict of its own', () => {
    expect(classifyPublicRequest('/api/holdings', withKey())).toBe('key')
    expect(classifyPublicRequest('/api/users/me', withKey())).toBe('key')
    expect(classifyPublicRequest('/api/holdings', fromServiceBinding())).toBe('api')
  })

  it('does not let a key through a door the front-door secret guards', () => {
    expect(classifyPublicRequest('/api/users/forgot-password', withKey())).toBe('refuse')
    expect(classifyPublicRequest('/api/users/resend-verification', withKey())).toBe('refuse')
  })

  it('refuses a key the endpoints that end a session, which no access wrapper can guard', () => {
    expect(classifyPublicRequest('/api/users/logout', withKey())).toBe('refuse')
    expect(classifyPublicRequest('/api/users/refresh-token', withKey())).toBe('refuse')
    expect(classifyPublicRequest('/api/users/me', withKey())).toBe('key')
    expect(classifyPublicRequest('/api/users/access/7', withKey())).toBe('key')
  })

  it('keeps login on the tighter ceiling however it is addressed', () => {
    expect(classifyPublicRequest('/api/users/login', withKey())).toBe('auth')
  })
})

describe('rateLimitKeyFor', () => {
  it('keys traffic from the edge by the connecting address', () => {
    expect(rateLimitKeyFor('api', fromEdge('203.0.113.7'))).toBe('api:203.0.113.7')
    expect(rateLimitKeyFor('auth', fromEdge('203.0.113.7'))).toBe('auth:203.0.113.7')
  })

  it('counts every address of one IPv6 /64 as one client', () => {
    expect(rateLimitKeyFor('auth', fromEdge('2001:db8:5:6::1'))).toBe('auth:2001:db8:5:6::/64')
    expect(rateLimitKeyFor('auth', fromEdge('2001:db8:5:6:a:b:c:d'))).toBe('auth:2001:db8:5:6::/64')
  })

  it('keeps the two verdicts in separate buckets', () => {
    expect(rateLimitKeyFor('api', fromEdge('203.0.113.7'))).not.toBe(
      rateLimitKeyFor('auth', fromEdge('203.0.113.7')),
    )
  })

  it('meters a key request in the same bucket as any other API call, so a bogus bearer buys nothing', () => {
    expect(rateLimitKeyFor('key', fromEdge('203.0.113.7'))).toBe('api:203.0.113.7')
    expect(rateLimitKeyFor('key', fromEdge('203.0.113.7'))).toBe(
      rateLimitKeyFor('api', fromEdge('203.0.113.7')),
    )
    expect(rateLimitKeyFor('key', fromServiceBinding())).toBeNull()
  })

  it('does not meter a caller that never came through the edge', () => {
    expect(rateLimitKeyFor('api', fromServiceBinding())).toBeNull()
  })

  it('does not meter the prices cron against a bucket it shares with everything else', () => {
    const cron = rateLimitKeyFor('api', fromServiceBinding())
    const web = rateLimitKeyFor('api', new Headers())

    expect(cron).toBeNull()
    expect(web).toBeNull()
  })
})

describe('the path the classifier reads is the path Payload serves', () => {
  it('refuses a percent-encoded collection or action, the one way to make the two differ', () => {
    expect(classifyPublicRequest('/api/%75sers/forgot-password', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/users/forgot%2Dpassword', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/users/%66orgot-password', withKey())).toBe('refuse')
    expect(classifyPublicRequest('/%61pi/users/forgot-password', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/users/%6Cogin', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/%68oldings', plain())).toBe('refuse')
  })

  it('refuses double encoding and anything that will not decode', () => {
    expect(classifyPublicRequest('/api/%2575sers/verify', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/holdings/7/%E0%A4%A', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/holdings/7/%252525', plain())).toBe('refuse')
  })

  it('refuses null bytes, backslashes and dot segments however they are spelt', () => {
    expect(classifyPublicRequest('/api/holdings/7%00', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/holdings/%5C..%5Cusers', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/holdings/%2E%2E/users/forgot-password', plain())).toBe(
      'refuse',
    )
    expect(classifyPublicRequest('/api/holdings/./7', plain())).toBe('refuse')
  })

  it('collapses repeated slashes before it reads the segments', () => {
    expect(classifyPublicRequest('/api//users/forgot-password', plain())).toBe('refuse')
    expect(classifyPublicRequest('//api/users/verify/x', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api//holdings', plain())).toBe('api')
  })

  it('still reads an encoded file name past the leading segments', () => {
    expect(classifyPublicRequest('/api/artifacts/file/annual%20report.pdf', plain())).toBe('api')
    expect(normalisedPath('/api/artifacts/file/annual%20report.pdf')).toBe(
      '/api/artifacts/file/annual report.pdf',
    )
  })
})

describe('which /api slugs exist at all', () => {
  it('refuses a slug that is not one of this deployments collections', () => {
    expect(classifyPublicRequest('/api/payload-kv', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/whatever', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/graphql', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api', plain())).toBe('refuse')
  })

  it('keeps Payload internals out of reach of every public caller', () => {
    expect(classifyPublicRequest('/api/payload-locked-documents', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/payload-locked-documents/1', withKey())).toBe('refuse')
    expect(classifyPublicRequest('/api/payload-migrations', plain())).toBe('refuse')
    expect(classifyPublicRequest('/api/payload-migrations', withKey())).toBe('refuse')
  })

  it('lets a signed-in admin keep its preferences, and no key reach them', () => {
    expect(classifyPublicRequest('/api/payload-preferences/nav', plain())).toBe('api')
    expect(classifyPublicRequest('/api/payload-preferences/nav', withKey())).toBe('refuse')
  })

  it('keeps every real collection and the root endpoints reachable', () => {
    for (const slug of PUBLIC_COLLECTION_SLUGS) {
      expect(classifyPublicRequest(`/api/${slug}`, plain())).toBe('api')
    }
    expect(classifyPublicRequest('/api/access', plain())).toBe('api')
    expect(classifyPublicRequest('/api/erasure-ledger/replay', fromServiceBinding())).toBe('api')
    expect(classifyPublicRequest('/api/account-retention/purge', fromServiceBinding())).toBe('api')
    expect(classifyPublicRequest('/api/artifacts/file/x.pdf', withKey())).toBe('key')
  })

  it('names exactly the collections payload.config.ts registers', () => {
    const registered = [
      Accounts,
      AlertEvents,
      Alerts,
      ApiKeys,
      ApiKeyUsage,
      Artifacts,
      ChecklistTemplates,
      Events,
      FxRates,
      Holdings,
      Policies,
      PriceFetchLog,
      Prices,
      Research,
      Snapshots,
      Tags,
      UserSettings,
      Users,
    ].map((collection) => collection.slug)

    expect([...PUBLIC_COLLECTION_SLUGS].sort()).toEqual([...registered].sort())
    expect(PUBLIC_ROOT_SEGMENTS.has('access')).toBe(true)
  })
})

describe('the password-change endpoint', () => {
  it('is open to a session and closed to a personal key', () => {
    expect(classifyPublicRequest('/api/users/change-password', plain())).toBe('api')
    expect(classifyPublicRequest('/api/users/change-password', withKey())).toBe('refuse')
  })

  it('leaves the users collection itself to its access control', () => {
    expect(classifyPublicRequest('/api/users', plain())).toBe('api')
    expect(classifyPublicRequest('/api/users/', plain())).toBe('refuse')
  })
})
