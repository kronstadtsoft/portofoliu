const required = (value: string | undefined, name: string, remedy: string): string => {
  if (value === undefined || value.trim() === '') {
    throw new Error(`${name} is not set on portfolio-backup — ${remedy}`)
  }

  return value
}

const requireSecret = (value: string | undefined, name: string): string =>
  required(value, name, `install it with \`wrangler secret put ${name} --name portfolio-backup\``)

const requireVar = (value: string | undefined, name: string): string =>
  required(value, name, 'it belongs in `vars` in apps/backup/wrangler.jsonc')

export { requireSecret, requireVar }
