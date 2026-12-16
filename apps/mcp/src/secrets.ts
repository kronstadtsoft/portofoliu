const requireSecret = (value: string | undefined, name: string): string => {
  if (value === undefined || value.trim() === '') {
    throw new Error(
      `${name} is not set on portfolio-mcp — install it with ` +
        `\`wrangler secret put ${name} --name portfolio-mcp\``,
    )
  }

  return value
}

export { requireSecret }
