interface FakeObject {
  readonly body: string
  readonly uploaded: Date
}

interface FakeBucket {
  readonly bucket: R2Bucket
  readonly objects: Map<string, FakeObject>
  readonly deleted: string[]
}

const bodyText = (value: unknown): Promise<string> =>
  typeof value === 'string' ? Promise.resolve(value) : new Response(value as BodyInit).text()

const createFakeBucket = (seed: Iterable<[string, FakeObject]> = []): FakeBucket => {
  const objects = new Map<string, FakeObject>(seed)
  const deleted: string[] = []

  const bucket = {
    put: async (key: string, value: unknown) => {
      const body = await bodyText(value)

      objects.set(key, { body, uploaded: new Date() })

      return { key, size: body.length }
    },

    get: (key: string) => {
      const stored = objects.get(key)

      return Promise.resolve(
        stored === undefined ? null : { key, text: () => Promise.resolve(stored.body) },
      )
    },

    list: ({ prefix }: { prefix?: string } = {}) =>
      Promise.resolve({
        truncated: false as const,
        delimitedPrefixes: [],
        objects: [...objects.entries()]
          .filter(([key]) => prefix === undefined || key.startsWith(prefix))
          .map(([key, stored]) => ({
            key,
            uploaded: stored.uploaded,
            size: stored.body.length,
          })),
      }),

    delete: (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        deleted.push(key)
        objects.delete(key)
      }

      return Promise.resolve()
    },
  }

  return { bucket: bucket as unknown as R2Bucket, objects, deleted }
}

interface SentMail {
  readonly to: unknown
  readonly from: unknown
  readonly subject: string
  readonly text: string
}

interface FakeMailer {
  readonly binding: SendEmail
  readonly sent: SentMail[]
}

const createFakeMailer = (): FakeMailer => {
  const sent: SentMail[] = []

  const binding = {
    send: (message: SentMail) => {
      sent.push(message)

      return Promise.resolve({})
    },
  }

  return { binding: binding as unknown as SendEmail, sent }
}

export type { FakeBucket, FakeMailer, FakeObject, SentMail }
export { createFakeBucket, createFakeMailer }
