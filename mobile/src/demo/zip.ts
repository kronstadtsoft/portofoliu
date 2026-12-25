const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
  let value = byte
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? (value >>> 1) ^ 0xed_b8_83_20 : value >>> 1
  }
  return value >>> 0
})

function crc32(bytes: Uint8Array): number {
  let crc = 0xff_ff_ff_ff
  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)
  }
  return (crc ^ 0xff_ff_ff_ff) >>> 0
}

const le = (value: number, width: 2 | 4): number[] =>
  Array.from({ length: width }, (_, index) => (value >>> (8 * index)) & 0xff)

// The format counts dates from 1980, so this is its first day.
const UNDATED = [...le(0, 2), ...le(0x21, 2)]

/** A ZIP archive, stored without compression. */
export function zipOf(
  files: Readonly<Record<string, string | Uint8Array>>,
): Uint8Array<ArrayBuffer> {
  const body: number[] = []
  const directory: number[] = []
  const entries = Object.entries(files)
  for (const [path, content] of entries) {
    const name = new TextEncoder().encode(path)
    const data = typeof content === 'string' ? new TextEncoder().encode(content) : content
    const shared = [
      ...[...le(20, 2), ...le(0, 2), ...le(0, 2), ...UNDATED],
      ...[...le(crc32(data), 4), ...le(data.length, 4), ...le(data.length, 4)],
      ...[...le(name.length, 2), ...le(0, 2)],
    ]
    directory.push(0x50, 0x4b, 1, 2, ...le(20, 2), ...shared)
    directory.push(...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(body.length, 4))
    directory.push(...name)
    body.push(0x50, 0x4b, 3, 4, ...shared, ...name)
    for (const byte of data) {
      body.push(byte)
    }
  }
  return Uint8Array.from([
    ...body,
    ...directory,
    ...[0x50, 0x4b, 5, 6, ...le(0, 2), ...le(0, 2)],
    ...[...le(entries.length, 2), ...le(entries.length, 2)],
    ...[...le(directory.length, 4), ...le(body.length, 4), ...le(0, 2)],
  ])
}
