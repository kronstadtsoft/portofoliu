import { newGrantKeypair } from '@portfolio/shared/consent-signing'

const { publicKey, signingKey } = await newGrantKeypair()

const instructions = `
Ed25519 keypair for the MCP consent grant.

The private half signs; the public half only verifies. That asymmetry is the whole point:
portfolio-web is the ONLY worker that ever sees the signing key, so a compromise of
portfolio-mcp or portfolio-cms cannot mint a grant naming an arbitrary account.

Both values below are base64 of the DER the WebCrypto API exports and imports directly —
PKCS#8 for the private key, SPKI for the public one, each on a single line.

--- MCP_GRANT_SIGNING_KEY (portfolio-web ONLY — never install this anywhere else) ---
${signingKey}

--- MCP_GRANT_PUBLIC_KEY (portfolio-cms and portfolio-mcp) ---
${publicKey}

Install the PUBLIC half everywhere first, then the private one:

  printf '%s' '${publicKey}' | wrangler secret put MCP_GRANT_PUBLIC_KEY --name portfolio-cms
  printf '%s' '${publicKey}' | wrangler secret put MCP_GRANT_PUBLIC_KEY --name portfolio-mcp

  wrangler secret put MCP_GRANT_SIGNING_KEY --name portfolio-web

The last line is deliberately not a one-liner with the key in it. Run it on its own and
paste the private half at wrangler's interactive prompt: a value piped from an argument
lands in your shell history and is visible in \`ps\` to every process on the machine while
it runs. The public half has neither problem — it is public.

The consent REQUEST leg (portfolio-mcp -> portfolio-web) stays symmetric and is a separate
secret this script does not generate:

  REQ=$(openssl rand -hex 32)
  printf '%s' "$REQ" | wrangler secret put MCP_CONSENT_REQUEST_SECRET --name portfolio-mcp
  printf '%s' "$REQ" | wrangler secret put MCP_CONSENT_REQUEST_SECRET --name portfolio-web

For local development put these values in apps/web/.dev.vars, apps/mcp/.dev.vars,
apps/cms/.dev.vars and apps/cms/.env — each worker getting only the ones it is listed for
above, and MCP_GRANT_SIGNING_KEY going to apps/web/.dev.vars alone.
`

console.log(instructions)
