interface Call {
  readonly method: string
  readonly path: string
  readonly search: URLSearchParams
  readonly authorization: string | null
  readonly surface: string | null
  readonly frontDoor: string | null
  readonly body: unknown
  readonly editedFrom: string | null
}

interface Reply {
  readonly status?: number
  readonly body?: unknown
  readonly headers?: Record<string, string>
}

interface FakeCms {
  readonly fetcher: Fetcher
  readonly calls: Call[]
}

type Answer = (call: Call) => Reply

const fakeCms = (answer: Answer): FakeCms => {
  const calls: Call[] = []

  const fetcher = {
    fetch: async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const request = new Request(input as RequestInfo, init as RequestInit)
      const url = new URL(request.url)
      const raw = await request.text()
      const call: Call = {
        method: request.method,
        path: url.pathname,
        search: url.searchParams,
        authorization: request.headers.get('authorization'),
        surface: request.headers.get('x-app-surface'),
        frontDoor: request.headers.get('x-mcp-front-door'),
        editedFrom: request.headers.get('x-expected-updated-at'),
        body: raw === '' ? undefined : (JSON.parse(raw) as unknown),
      }

      calls.push(call)

      const reply = answer(call)

      return new Response(JSON.stringify(reply.body ?? {}), {
        status: reply.status ?? 200,
        headers: { 'content-type': 'application/json', ...reply.headers },
      })
    },
  }

  return { fetcher: fetcher as unknown as Fetcher, calls }
}

const page = (docs: readonly unknown[], totalDocs = docs.length): Reply => ({
  body: { docs, totalDocs },
})

const PAYLOAD_DEFAULT_LIMIT = 10

const paginated = (rows: readonly unknown[], call: Call): Reply => {
  const limit = Number(call.search.get('limit') ?? PAYLOAD_DEFAULT_LIMIT)
  const start = (Number(call.search.get('page') ?? 1) - 1) * limit

  return {
    body: {
      docs: rows.slice(start, start + limit),
      totalDocs: rows.length,
      hasNextPage: start + limit < rows.length,
    },
  }
}

const written = (doc: unknown): Reply => ({ body: { doc } })

export type { Answer, Call, FakeCms, Reply }
export { fakeCms, page, paginated, written }
