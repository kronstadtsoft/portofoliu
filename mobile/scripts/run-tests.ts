import { readdirSync, readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join, relative } from 'node:path'

const ROOT = join(import.meta.dir, '..')
const ROOTS = ['src', 'store']
const TEST_FILE = /\.test\.tsx?$/
const MOCK_MODULE = /\bmock\.module\s*\(/

interface Failure {
  label: string
  output: string
}

function collectTests(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      collectTests(full, out)
    } else if (TEST_FILE.test(entry.name)) {
      out.push(`./${relative(ROOT, full).replaceAll('\\', '/')}`)
    }
  }
}

async function runBatch(files: string[]): Promise<Failure | null> {
  const proc = Bun.spawn(['bun', 'test', ...files], {
    cwd: ROOT,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  if (code === 0) {
    return null
  }
  const label = files.length === 1 ? (files[0] ?? '') : `${files.length} shared-process files`
  return { label, output: stdout + stderr }
}

async function main(): Promise<void> {
  const passed = Bun.argv.slice(2)
  if (passed.length > 0) {
    const proc = Bun.spawn(['bun', 'test', ...passed], {
      cwd: ROOT,
      stdout: 'inherit',
      stderr: 'inherit',
    })
    process.exitCode = await proc.exited
    return
  }
  const all: string[] = []
  for (const dir of ROOTS) {
    collectTests(join(ROOT, dir), all)
  }
  all.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const clean: string[] = []
  const isolated: string[] = []
  for (const file of all) {
    const source = readFileSync(join(ROOT, file), 'utf8')
    if (MOCK_MODULE.test(source)) {
      isolated.push(file)
    } else {
      clean.push(file)
    }
  }
  // Bun shares mock.module() overrides process-wide, so run files that call mock.module() alone.
  const queue: string[][] = [...(clean.length > 0 ? [clean] : []), ...isolated.map((f) => [f])]
  const workers = Math.max(1, Math.min(availableParallelism(), 6, queue.length))
  const failures: Failure[] = []
  let next = 0
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (next < queue.length) {
        const batch = queue[next]
        next += 1
        if (!batch) {
          continue
        }
        const failure = await runBatch(batch)
        if (failure) {
          failures.push(failure)
        }
      }
    }),
  )
  if (failures.length > 0) {
    for (const failure of failures) {
      process.stderr.write(`\n=== FAILED: ${failure.label} ===\n${failure.output}\n`)
    }
    process.exitCode = 1
    return
  }
  process.stdout.write(
    `Mobile tests passed: ${all.length} files (${clean.length} shared, ${isolated.length} isolated).\n`,
  )
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
})
