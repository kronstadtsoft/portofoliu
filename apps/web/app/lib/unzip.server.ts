const END_SIGNATURE = 0x06_05_4b_50
const ENTRY_SIGNATURE = 0x02_01_4b_50
const END_SIZE = 22
const ENTRY_SIZE = 46
const LOCAL_SIZE = 30
const MAX_COMMENT = 65_535
const STORED = 0
const DEFLATED = 8
const ENCRYPTED = 1

/** What a file may unpack to. No honest list comes near it, and a hostile file stops here. */
const MAX_UNPACKED_BYTES = 16 * 1024 * 1024

export class UnreadableZip extends Error {}

export class TooMuchInZip extends UnreadableZip {}

interface Entry {
  readonly method: number
  readonly flags: number
  readonly size: number
  readonly at: number
}

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

function endOf(view: DataView): number {
  const last = view.byteLength - END_SIZE
  for (let at = last; at >= Math.max(0, last - MAX_COMMENT); at -= 1) {
    if (view.getUint32(at, true) === END_SIGNATURE) {
      return at
    }
  }
  throw new UnreadableZip('no end record')
}

/** Part names differ in case from one program to another, and mean the same part. */
const partName = (name: string): string => name.replace(/^\//u, '').toLowerCase()

function entriesOf(bytes: Uint8Array): ReadonlyMap<string, Entry> {
  const view = viewOf(bytes)
  const end = endOf(view)
  const count = view.getUint16(end + 10, true)
  const entries = new Map<string, Entry>()
  let at = view.getUint32(end + 16, true)
  for (let read = 0; read < count; read += 1) {
    if (view.getUint32(at, true) !== ENTRY_SIGNATURE) {
      throw new UnreadableZip('no entry where one is listed')
    }
    const nameLength = view.getUint16(at + 28, true)
    const name = new TextDecoder().decode(
      bytes.subarray(at + ENTRY_SIZE, at + ENTRY_SIZE + nameLength),
    )
    entries.set(partName(name), {
      flags: view.getUint16(at + 8, true),
      method: view.getUint16(at + 10, true),
      size: view.getUint32(at + 20, true),
      at: view.getUint32(at + 42, true),
    })
    at += ENTRY_SIZE + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return entries
}

async function inflated(packed: Uint8Array, take: (bytes: number) => void): Promise<string> {
  const stream = new Blob([packed as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
  const decoder = new TextDecoder()
  let text = ''
  for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
    take(chunk.byteLength)
    text += decoder.decode(chunk, { stream: true })
  }
  return text + decoder.decode()
}

/** The text of one part of a zip file by its name, or null when the file has no such part. */
export type PartReader = (name: string) => Promise<string | null>

/** Reads the parts of a zip file, one by one and only when asked for. */
export function openZip(bytes: Uint8Array): PartReader {
  const entries = entriesOf(bytes)
  const view = viewOf(bytes)
  let left = MAX_UNPACKED_BYTES
  const take = (unpacked: number) => {
    left -= unpacked
    if (left < 0) {
      throw new TooMuchInZip('it unpacks to too much')
    }
  }
  return async (name) => {
    const entry = entries.get(partName(name))
    if (entry === undefined) {
      return null
    }
    const { at, size, method, flags } = entry
    const start = at + LOCAL_SIZE + view.getUint16(at + 26, true) + view.getUint16(at + 28, true)
    const packed = bytes.subarray(start, start + size)
    if (flags % 2 === ENCRYPTED || (method !== STORED && method !== DEFLATED)) {
      throw new UnreadableZip('a part is locked or packed in another way')
    }
    if (method === DEFLATED) {
      return await inflated(packed, take)
    }
    take(packed.byteLength)
    return new TextDecoder().decode(packed)
  }
}
