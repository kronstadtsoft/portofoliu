import { describeError, type PageOptions, readPages } from '@portfolio/shared'
import { redirect } from 'react-router'
import { cmsFetch, sessionState } from './cms.server'
import { docsOf, query } from './cms-json'
import { READ_REFUSED } from './cms-read'
import { CMS_COOKIE, tokenFromCookie } from './cookies.server'
import { log } from './log.server'
import type { FormFailure } from './payload-errors'
import { anonymousUrl, isSessionEnd, sessionEnded } from './session.server'

const UNAUTHORIZED = 401

const FORBIDDEN = 403

const SERVICE_UNAVAILABLE = 503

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

export const SIGNED_OUT = 'You were signed out. Sign in again in another tab, then save.'

const READING_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD'])

/** A request that got no answer may still have been carried out, so this promises neither. */
export const NO_ANSWER =
  'Your ledger did not answer, so this may not have been saved. What you typed is still here. Try again in a moment.'

// Payload's error shape, so a write helper's usual failure path shows it next to the kept draft.
function refusalAs(message: string, status: number): Response {
  return Response.json({ errors: [{ message }] }, { status })
}

/**
 * Runs an action that reads before it writes. A read that finds the session over, or gets no
 * answer, throws, and the page that would follow has no room for what the member typed. Here it
 * becomes a refusal like any other, for the action to return beside the draft.
 */
export async function keepingDraft<Done, Kept>(
  act: () => Promise<Done>,
  keep: (failure: FormFailure) => Kept,
): Promise<Done | Kept> {
  try {
    return await act()
  } catch (thrown) {
    if (isSessionEnd(thrown)) {
      return keep({ message: SIGNED_OUT, fields: {} })
    }
    if (thrown instanceof CmsReadError) {
      log('error', 'a form could not read the ledger', { detail: thrown.message })
      return keep({ message: NO_ANSWER, fields: {} })
    }
    throw thrown
  }
}

/**
 * A page read whose session has ended goes to the sign-in form. A submitted form does not: its
 * writes answer 401 with SIGNED_OUT instead, and the action returns that with the draft, so
 * nothing the member typed is lost.
 */
export function cmsReader(env: Env, request: Request): CmsReader {
  const reading = READING_METHODS.has(request.method)
  const token = tokenFromCookie(request)
  if (token === null && reading) {
    throw redirect(anonymousUrl(request))
  }
  const cookie = `${CMS_COOKIE}=${token ?? ''}`
  let sessionProbe: Promise<boolean> | null = null

  const stillSignedIn = (): Promise<boolean> => {
    sessionProbe ??= sessionState(env, request).then((state) => state.kind !== 'anonymous')
    return sessionProbe
  }

  const ended = (): Response => {
    if (reading) {
      throw sessionEnded(request)
    }
    return refusalAs(SIGNED_OUT, UNAUTHORIZED)
  }

  const send = async (path: string, init?: RequestInit): Promise<Response> => {
    if (token === null) {
      return ended()
    }
    const headers = new Headers(init?.headers)
    headers.set('Cookie', cookie)
    let response: Response
    try {
      response = await cmsFetch(env, path, { ...init, headers })
    } catch (error) {
      const detail = unreadable(path, describeError(error))
      if (reading) {
        throw new CmsReadError(detail, { cause: error })
      }
      log('error', 'a form got no answer', { detail })
      return refusalAs(NO_ANSWER, SERVICE_UNAVAILABLE)
    }
    if (response.status === UNAUTHORIZED) {
      return ended()
    }
    if (response.status === FORBIDDEN && !(await stillSignedIn())) {
      return ended()
    }
    return response
  }

  // A read inside an action goes to the sign-in form too, unless `keepingDraft` is around it.
  const answered = async (path: string): Promise<Response> => {
    const response = orRefusal(await send(path))
    if (response.status === UNAUTHORIZED) {
      throw sessionEnded(request)
    }
    return response
  }

  return {
    fetch: send,
    async read(path) {
      const response = await answered(path)
      if (!response.ok) {
        throw new CmsReadError(unreadable(path, `it answered ${response.status}`))
      }
      return await parseJson(path, response)
    },
    async readMaybe(path) {
      const response = await answered(path)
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
