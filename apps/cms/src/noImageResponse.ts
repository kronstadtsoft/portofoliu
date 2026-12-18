// Payload's REST router mounts an Open Graph image route, `/api/og`, which renders with next/og.
// The admin sets `defaultOGImageType: 'off'` and never asks for it, yet the import alone puts
// resvg and yoga (1.4 MB of WebAssembly) into the worker. next.config.ts aliases next/og here.
export class ImageResponse extends Response {
  constructor() {
    super(null, { status: 404 })
  }
}
