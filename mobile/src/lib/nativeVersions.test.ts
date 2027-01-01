import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const MODULES = join(import.meta.dir, '../../node_modules')

const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8'))

/**
 * Expo builds its native code against one version of each of these packages. A newer one can pass
 * the types and the tests and still stop the iOS build, which CI does not run.
 */
test('every package has the version that this Expo release was built with', () => {
  const wanted: Record<string, string> = readJson(join(MODULES, 'expo/bundledNativeModules.json'))
  const { dependencies } = readJson(join(import.meta.dir, '../../package.json'))
  const wrong = Object.keys(dependencies).flatMap((name) => {
    const range = wanted[name]
    if (range === undefined) {
      return []
    }
    const { version } = readJson(join(MODULES, name, 'package.json'))
    return Bun.semver.satisfies(version, range) ? [] : [`${name} ${version}, Expo has ${range}`]
  })
  expect(wrong).toEqual([])
})
