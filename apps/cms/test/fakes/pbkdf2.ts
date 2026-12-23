import { vi } from 'vitest'

/** Called with the iteration count of each password hash once it is done, not when it starts. */
const derived = vi.fn<(iterations: number) => void>()

/** `node:crypto` with a pbkdf2 that reports to `derived`, for a test file's `vi.mock`. */
const countingPbkdf2 = async (original: () => Promise<typeof import('node:crypto')>) => {
  const real = await original()
  return {
    ...real,
    pbkdf2: (
      ...[password, salt, iterations, length, digest, done]: Parameters<typeof real.pbkdf2>
    ) => {
      real.pbkdf2(password, salt, iterations, length, digest, (error, key) => {
        derived(iterations)
        done(error, key)
      })
    },
  }
}

export { countingPbkdf2, derived }
