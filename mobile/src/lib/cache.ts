// Cold-start disk snapshots stored in the app's cache folder (not Keychain) so signed-in launches
// draw the last known ledger immediately and refresh in the background.
// Every snapshot is scoped by server origin and user id, and `clearCache()` wipes the entire
// directory synchronously on sign-out, account switch, expired session, or fresh install.

import { Directory, File, Paths } from 'expo-file-system'

export const CACHE_VERSION = 1

export type CacheKind = 'dashboard' | 'holdings' | 'research' | 'calendar' | 'settings'

const DAY_MS = 24 * 60 * 60 * 1000

export const CACHE_MAX_AGE_MS: Record<CacheKind, number> = {
  dashboard: 3 * DAY_MS,
  holdings: 3 * DAY_MS,
  research: 3 * DAY_MS,
  calendar: 3 * DAY_MS,
  settings: 30 * DAY_MS,
}

export interface CacheScope {
  readonly server: string
  readonly userId: number
}

export interface CacheEntry<T> extends CacheScope {
  readonly version: number
  readonly kind: CacheKind
  readonly savedAt: number
  readonly data: T
}

export type Guard<T> = (value: unknown) => value is T

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function makeEntry<T>(
  kind: CacheKind,
  scope: CacheScope,
  data: T,
  now: number,
): CacheEntry<T> {
  return {
    version: CACHE_VERSION,
    kind,
    server: scope.server,
    userId: scope.userId,
    savedAt: now,
    data,
  }
}

export function openEntry<T>(
  raw: string | null,
  kind: CacheKind,
  scope: CacheScope,
  isData: Guard<T>,
  now: number,
  maxAgeMs = CACHE_MAX_AGE_MS[kind],
): CacheEntry<T> | null {
  if (!raw || !scope.server || !Number.isInteger(scope.userId)) {
    return null
  }
  let found: unknown
  try {
    found = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(found)) {
    return null
  }
  const savedAt = Number(found['savedAt'])
  const age = now - savedAt
  const matches =
    found['version'] === CACHE_VERSION &&
    found['kind'] === kind &&
    found['server'] === scope.server &&
    found['userId'] === scope.userId &&
    Number.isFinite(age) &&
    age >= 0 &&
    age <= maxAgeMs
  if (!(matches && isData(found['data']))) {
    return null
  }
  return makeEntry(kind, scope, found['data'], savedAt)
}

export interface Disk {
  read: (name: string) => Promise<string | null>
  readSync: (name: string) => string | null
  write: (name: string, text: string) => Promise<void>
  remove: (name: string) => void
  clear: () => void
}

const FOLDER = 'portofoliu-snapshots'

function folder(): Directory {
  return new Directory(Paths.cache, FOLDER)
}

function file(name: string): File {
  return new File(folder(), `${name}.json`)
}

/**
 * A file handed to another app, such as an export or a document. It sits with the snapshots, so
 * `clearCache()` takes it away on sign-out like everything else that came from the ledger.
 */
export function shareableFile(name: string, bytes: Uint8Array): File {
  const shared = new Directory(folder(), 'shared')
  shared.create({ idempotent: true, intermediates: true })
  const written = new File(shared, name)
  written.create({ overwrite: true })
  written.write(bytes)
  return written
}

const fileDisk: Disk = {
  async read(name) {
    const found = file(name)
    return found.exists ? await found.text() : null
  },
  readSync(name) {
    const found = file(name)
    return found.exists ? found.textSync() : null
  },
  async write(name, text) {
    folder().create({ idempotent: true, intermediates: true })
    await file(name).write(text)
  },
  remove(name) {
    const found = file(name)
    if (found.exists) {
      found.delete()
    }
  },
  clear() {
    const all = folder()
    if (all.exists) {
      all.delete()
    }
  },
}

export interface SnapshotCache {
  read: <T>(kind: CacheKind, scope: CacheScope, isData: Guard<T>) => Promise<CacheEntry<T> | null>
  readSync: <T>(kind: CacheKind, scope: CacheScope, isData: Guard<T>) => CacheEntry<T> | null
  write: (kind: CacheKind, scope: CacheScope, data: unknown, epoch?: number) => Promise<void>
  clear: () => void
  epoch: () => number
}

export function createSnapshotCache(disk: Disk, clock: () => number = Date.now): SnapshotCache {
  let epoch = 0
  return {
    async read<T>(kind: CacheKind, scope: CacheScope, isData: Guard<T>) {
      try {
        return openEntry(await disk.read(kind), kind, scope, isData, clock())
      } catch {
        return null
      }
    },
    readSync<T>(kind: CacheKind, scope: CacheScope, isData: Guard<T>) {
      try {
        return openEntry(disk.readSync(kind), kind, scope, isData, clock())
      } catch {
        return null
      }
    },
    async write(kind, scope, data, at = epoch) {
      if (at !== epoch || !scope.server) {
        return
      }
      try {
        await disk.write(kind, JSON.stringify(makeEntry(kind, scope, data, clock())))
        if (at !== epoch) {
          disk.remove(kind)
        }
      } catch {
        // Snapshot write failure only slows down the next cold start.
      }
    },
    clear() {
      epoch += 1
      try {
        disk.clear()
      } catch {
        // Even if delete fails, scope matching keeps other users isolated.
      }
    },
    epoch: () => epoch,
  }
}

const snapshots = createSnapshotCache(fileDisk)

export const readCache = snapshots.read
export const readCacheSync = snapshots.readSync
export const writeCache = snapshots.write
export const clearCache = snapshots.clear
export const cacheEpoch = snapshots.epoch
