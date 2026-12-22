import { describe, expect, test } from 'bun:test'
import { createSnapshotCache, type Disk } from './cache'

function memoryDisk(): Disk {
  const store = new Map<string, string>()
  return {
    read(name) {
      return Promise.resolve(store.get(name) ?? null)
    },
    readSync(name) {
      return store.get(name) ?? null
    },
    write(name, text) {
      store.set(name, text)
      return Promise.resolve()
    },
    remove(name) {
      store.delete(name)
    },
    clear() {
      store.clear()
    },
  }
}

const isObj = (v: unknown): v is { netWorth: number } =>
  typeof v === 'object' && v !== null && typeof (v as { netWorth?: unknown }).netWorth === 'number'

describe('cold-start snapshot cache', () => {
  test('isolates snapshots by server origin and user id', async () => {
    let now = 1_700_000_000_000
    const cache = createSnapshotCache(memoryDisk(), () => now)
    const alice = { server: 'https://portofoliu.app', userId: 1 }
    const bob = { server: 'https://portofoliu.app', userId: 2 }

    await cache.write('dashboard', alice, { netWorth: 120_000 })
    expect((await cache.read('dashboard', alice, isObj))?.data.netWorth).toBe(120_000)
    expect(await cache.read('dashboard', bob, isObj)).toBeNull()

    // Expires past 3-day window
    now += 4 * 24 * 60 * 60 * 1000
    expect(await cache.read('dashboard', alice, isObj)).toBeNull()
  })

  test('purges snapshots immediately on sign-out and ignores stale in-flight writes', async () => {
    const cache = createSnapshotCache(memoryDisk(), () => 1_700_000_000_000)
    const alice = { server: 'https://portofoliu.app', userId: 1 }

    const epochBeforeSignOut = cache.epoch()
    cache.clear()
    // Late response arriving after sign-out must not persist
    await cache.write('dashboard', alice, { netWorth: 99_999 }, epochBeforeSignOut)
    expect(await cache.read('dashboard', alice, isObj)).toBeNull()
  })
})
