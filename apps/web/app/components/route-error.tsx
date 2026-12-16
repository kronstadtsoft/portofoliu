import { isRouteErrorResponse, useRouteError } from 'react-router'
import { READ_REFUSED } from '../lib/cms-read'
import { Notice } from './ui'

const NOT_FOUND = 404

const FORBIDDEN = 403

function refusalText(data: unknown): string {
  return typeof data === 'string' && data !== '' ? data : READ_REFUSED
}

export function RouteErrorBoundary() {
  const error = useRouteError()

  if (isRouteErrorResponse(error)) {
    if (error.status === NOT_FOUND) {
      return (
        <Notice title="Not found">
          There is nothing at this address. It may have been deleted, or the link may be wrong.
        </Notice>
      )
    }
    if (error.status === FORBIDDEN) {
      return (
        <Notice title="Not allowed" tone="warn">
          {refusalText(error.data)}
        </Notice>
      )
    }
    return (
      <Notice title={`Error ${error.status}`} tone="alert">
        {error.statusText === '' ? 'This page could not be loaded.' : error.statusText}
      </Notice>
    )
  }

  return (
    <Notice title="Nothing came back" tone="warn">
      {import.meta.env.DEV && error instanceof Error
        ? error.message
        : 'This page could not reach your ledger. Nothing is out of date; the data is missing from this page only. Reload in a moment. If it keeps happening, the fault is on our side.'}
    </Notice>
  )
}
