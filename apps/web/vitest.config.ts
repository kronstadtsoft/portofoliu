import { defineConfig } from 'vitest/config'

export default defineConfig({
  // The Excel files that the import tests read.
  assetsInclude: ['**/*.xlsx'],
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
})
