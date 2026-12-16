// Keep the display title identical for clients reading either MCP title field.
const readTool = (title: string) => ({
  title,
  annotations: {
    title,
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
})

// Every upsert can overwrite data and repeated creates can produce duplicates.
const writeTool = (title: string, openWorldHint: boolean) => ({
  title,
  annotations: {
    title,
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint,
  },
})

export { readTool, writeTool }
