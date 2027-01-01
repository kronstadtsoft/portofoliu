import { expect, mock, test } from 'bun:test'
import { convertFormDataAsync } from '../../node_modules/expo/src/winter/fetch/convertFormData'
import { DEMO_SESSION } from '../demo/backend'

mock.module('expo-file-system', () => ({
  File: class {
    readonly uri: string
    constructor(uri: string) {
      this.uri = uri
    }
    bytes = () => Promise.resolve(new TextEncoder().encode(`bytes of ${this.uri}`))
  },
}))

/** The part of React Native's `FormData` that Expo's `fetch` reads. */
class NativeFormData {
  readonly parts: [string, unknown][] = []
  append(name: string, value: unknown) {
    this.parts.push([name, value])
  }
  entries() {
    return this.parts.values()
  }
}

test("sends a chosen file as the bytes that Expo's fetch can read", async () => {
  const { createApiClient } = await import('./api')
  const own = globalThis.FormData
  Object.assign(globalThis, { FormData: NativeFormData })
  const sent: string[] = []
  const client = createApiClient({
    getSession: () => DEMO_SESSION,
    onSessionUpdated: () => undefined,
    onSessionEnded: () => undefined,
    fetchImpl: async (_input, init) => {
      const { body } = await convertFormDataAsync(init?.body as FormData)
      sent.push(new TextDecoder().decode(body))
      return Response.json({ state: 'saved', count: 1 })
    },
  })
  try {
    const file = { uri: 'file:///a.csv', name: 'istoric 2025.csv', mimeType: 'text/csv' }
    await client.importHistory([['intent', 'check']], file, 'ro')
    await client.importHoldings([['intent', 'check']], file)
    await client.uploadResearchArtifact('3', file, 'other')
  } finally {
    Object.assign(globalThis, { FormData: own })
  }
  expect(sent).toHaveLength(3)
  for (const body of sent) {
    expect(body).toContain('filename="istoric%202025.csv"')
    expect(body).toContain('bytes of file:///a.csv')
  }
})
