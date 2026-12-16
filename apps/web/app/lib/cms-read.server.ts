import { type PageOptions, readPages } from '@portfolio/shared'
import { loginRedirect, requireToken } from './auth.server'
import { cmsFetch, currentUser } from './cms.server'
import { docsOf, query } from './cms-json'
import { READ_REFUSED } from './cms-read'

const CMS_COOKIE = 'payload-token'

const UNAUTHORIZED = 401

const FORBIDDEN = 403

const NOT_FOUND = 404

export class CmsReadError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'CmsReadError'
  }
}

function unreadable(path: string, detail: string): string {
  return `The CMS could not answer ${path}: ${detail}.`
}

export function readRefused(): Response {
  return new Response(READ_REFUSED, { status: FORBIDDEN, statusText: 'Forbidden' })
}

function orRefusal(response: Response): Response {
  if (response.status === FORBIDDEN) {
    throw readRefused()
  }
  return response
}

export interface CmsReader {
  readonly token: string
  readonly fetch: (path: string, init?: RequestInit) => Promise<Response>
  readonly read: (path: string) => Promise<unknown>
  readonly readMaybe: (path: string) => Promise<unknown | null>
}

async function parseJson(path: string, response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch (error) {
    throw new CmsReadError(unreadable(path, 'its answer was not JSON'), { cause: error })
  }
}

export function cmsReader(env: Env, request: Request): CmsReader {
  const token = requireToken(request)
  const cookie = `${CMS_COOKIE}=${token}`
  let sessionProbe: Promise<boolean> | null = null

  const stillSignedIn = (): Promise<boolean> => {
    sessionProbe ??= currentUser(env, request).then((user) => user !== null)
    return sessionProbe
  }

  const send = async (path: string, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers)
    headers.set('Cookie', cookie)
    let response: Response
    try {
      response = await cmsFetch(env, path, { ...init, headers })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new CmsReadError(unreadable(path, detail), { cause: error })
    }
    if (response.status === UNAUTHORIZED) {
      throw loginRedirect(request)
    }
    if (response.status === FORBIDDEN && !(await stillSignedIn())) {
      throw loginRedirect(request)
    }
    return response
  }

  return {
    token,
    fetch: send,
    async read(path) {
      const response = orRefusal(await send(path))
      if (!response.ok) {
        throw new CmsReadError(unreadable(path, `it answered ${response.status}`))
      }
      return await parseJson(path, response)
    },
    async readMaybe(path) {
      const response = orRefusal(await send(path))
      if (response.status === NOT_FOUND) {
        return null
      }
      if (!response.ok) {
        throw new CmsReadError(unreadable(path, `it answered ${response.status}`))
      }
      return await parseJson(path, response)
    },
  }
}

export async function latestRows(
  cms: CmsReader,
  collection: string,
  sort: string,
  wheres: readonly Record<string, string>[],
): Promise<readonly Record<string, unknown>[]> {
  if (wheres.length === 0) {
    return []
  }
  const pages = await Promise.all(
    wheres.map(
      async (where) =>
        await cms.read(`/api/${collection}?${query({ ...where, sort, depth: '0', limit: '1' })}`),
    ),
  )
  return pages.flatMap((page) => docsOf(page).slice(0, 1))
}

export async function readAllPages(
  cms: CmsReader,
  path: string,
  params: Record<string, string>,
  options?: PageOptions,
): Promise<{ readonly docs: readonly Record<string, unknown>[]; readonly truncated: boolean }> {
  const { payloads, truncated } = await readPages(
    (paging) => cms.read(`${path}?${query({ ...params, ...paging })}`),
    options,
  )
  return { docs: payloads.flatMap(docsOf), truncated }
}
