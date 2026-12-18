import { describe, expect, it } from 'vitest'
import readme from '../README.md?raw'
import { recordingTools } from './fakes/server'

const TOOL_ROW = /^\| `([a-z_]+)` \| `(read|read-write)` \|/gmu

describe('the tool table in the README', () => {
  it('names every tool the server registers, with the scope that offers it, and no other', () => {
    const documented = Object.fromEntries(
      [...readme.matchAll(TOOL_ROW)].map(([, name = '', scope = '']) => [name, scope]),
    )
    const reads = recordingTools('read')
    const all = recordingTools('read-write')
    const registered = Object.fromEntries(
      [...all.keys()].map((name) => [name, reads.has(name) ? 'read' : 'read-write']),
    )

    expect(documented).toEqual(registered)
  })
})
