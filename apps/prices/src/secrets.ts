const required = (value: string | undefined, name: string, remedy: string): string => {
  if (value === undefined || value.trim() === '') {
    throw new Error(`${name} is not set on portfolio-prices — ${remedy}`)
  }

  return value
}

const requireSecret = (value: string | undefined, name: string): string =>
  required(value, name, `install it with \`wrangler secret put ${name} --name portfolio-prices\``)

const requireVar = (value: string | undefined, name: string): string =>
  required(value, name, 'it belongs in `vars` in apps/prices/wrangler.jsonc')

export { requireSecret, requireVar }
