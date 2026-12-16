import process from 'node:process'
import { $ } from 'bun'

function fail(reason: string): never {
  console.error(`deploy refused: ${reason}`)
  process.exit(1)
}

if ((await $`git status --porcelain`.text()).trim() !== '') {
  fail('the working tree has uncommitted or untracked files. Commit or remove them first.')
}

await $`git fetch -q origin main`

const head = (await $`git rev-parse HEAD`.text()).trim()
const main = (await $`git rev-parse origin/main`.text()).trim()

if (head !== main) {
  fail(
    `HEAD (${head.slice(0, 7)}) is not origin/main (${main.slice(0, 7)}). Deploy main as merged.`,
  )
}
