import { sleep } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { mapLimited } from '../src/pool'

describe('mapLimited', () => {
  it('starts no new item once one has failed', async () => {
    const started: string[] = []
    const run = mapLimited(['a', 'b', 'c', 'd'], 2, async (item) => {
      started.push(item)

      if (item === 'a') {
        throw new Error('a failed')
      }

      await sleep(20)

      return item
    })

    await expect(run).rejects.toThrow('a failed')
    await sleep(60)

    expect(started).toEqual(['a', 'b'])
  })
})
