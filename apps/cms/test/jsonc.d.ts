declare module '*.jsonc?raw' {
  const source: string
  // biome-ignore lint/style/noDefaultExport: Vite's `?raw` suffix hands the file's text back as the module's default export — the shape is Vite's, not ours.
  export default source
}

declare module '*.ts?raw' {
  const source: string
  // biome-ignore lint/style/noDefaultExport: Vite's `?raw` suffix hands the file's text back as the module's default export — the shape is Vite's, not ours.
  export default source
}
