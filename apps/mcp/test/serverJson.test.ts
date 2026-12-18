import { MCP_URL, WEB_ORIGIN } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import serverJson from '../server.json?raw'
import { SERVER_TITLE, SERVER_VERSION } from '../src/server'

interface Listing {
  readonly title: string
  readonly version: string
  readonly websiteUrl: string
  readonly icons: readonly { readonly src: string }[]
  readonly remotes: readonly { readonly type: string; readonly url: string }[]
}

const listing = JSON.parse(serverJson) as Listing

describe('the registry listing in server.json', () => {
  it('says what the server says of itself in initialize', () => {
    expect(listing.title).toBe(SERVER_TITLE)
    expect(listing.version).toBe(SERVER_VERSION)
    expect(listing.websiteUrl).toBe(`${WEB_ORIGIN}/welcome`)
    expect(listing.icons.map((icon) => icon.src)).toEqual([`${WEB_ORIGIN}/icon-512.png`])
  })

  it('points at the one MCP route', () => {
    expect(listing.remotes).toEqual([{ type: 'streamable-http', url: MCP_URL }])
  })
})
