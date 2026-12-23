import { describe, expect, test } from 'bun:test'
import { createSnapshotCache, type Disk } from './cache'

function memoryDisk(): Disk & { readonly names: () => string[]; readonly writes: string[] } {
  const store = new Map<string, string>()
  const writes: string[] = []
  return {
    names: () => [...store.keys()],
    writes,
    read(name) {
      return Promise.resolve(store.get(name) ?? null)
    },
    readSync(name) {
      return store.get(name) ?? null
    },
    write(name, text) {
      writes.push(name)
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
    expect(cache.readSync('dashboard', bob, isObj)).toBeNull()

    const sameIdElsewhere = { server: 'https://self-hosted.invalid', userId: 1 }
    expect(await cache.read('dashboard', sameIdElsewhere, isObj)).toBeNull()
    expect(cache.readSync('dashboard', sameIdElsewhere, isObj)).toBeNull()

    // Expires past 3-day window
    now += 4 * 24 * 60 * 60 * 1000
    expect(await cache.read('dashboard', alice, isObj)).toBeNull()
  })

  test('leaves nothing on the disk after sign-out', async () => {
    const disk = memoryDisk()
    const cache = createSnapshotCache(disk, () => 1_700_000_000_000)
    const alice = { server: 'https://portofoliu.app', userId: 1 }

    await cache.write('dashboard', alice, { netWorth: 120_000 })
    await cache.write('holdings', alice, { netWorth: 120_000 })
    expect(disk.names()).toEqual(['dashboard', 'holdings'])

    cache.clear()
    expect(disk.names()).toEqual([])
  })

  test('drops an answer that arrives after sign-out', async () => {
    const disk = memoryDisk()
    const cache = createSnapshotCache(disk, () => 1_700_000_000_000)
    const alice = { server: 'https://portofoliu.app', userId: 1 }

    const epochBeforeSignOut = cache.epoch()
    cache.clear()
    await cache.write('dashboard', alice, { netWorth: 99_999 }, epochBeforeSignOut)
    expect(disk.writes).toEqual([])
  })

  test('takes back a write that sign-out overtook', async () => {
    const disk = memoryDisk()
    let finish: () => void = () => undefined
    const slow: Disk = {
      ...disk,
      write: async (name, text) => {
        await new Promise<void>((resolve) => {
          finish = resolve
        })
        await disk.write(name, text)
      },
    }
    const cache = createSnapshotCache(slow, () => 1_700_000_000_000)

    const writing = cache.write(
      'dashboard',
      { server: 'https://portofoliu.app', userId: 1 },
      { netWorth: 99_999 },
    )
    cache.clear()
    finish()
    await writing

    expect(disk.writes).toEqual(['dashboard'])
    expect(disk.names()).toEqual([])
  })
})
