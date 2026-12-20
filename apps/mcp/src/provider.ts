import type {
  ClientRegistrationCallbackOptions,
  ClientRegistrationCallbackResult,
  OAuthProviderOptions,
} from '@cloudflare/workers-oauth-provider'
import { API_KEY_SCOPES, MCP_CONNECTION_TTL_SECONDS, MCP_ROUTE, MCP_URL } from '@portfolio/shared'
import { consentHandler } from './authorize'
import { validateRedirectUri } from './redirectUri'
import { MAX_REGISTERED_CLIENT_NAME } from './registerGuard'
import { mcpHandler, SERVER_NAME } from './server'

const ACCESS_TOKEN_TTL_SECONDS = 3600

const REFRESH_TOKEN_TTL_SECONDS = MCP_CONNECTION_TTL_SECONDS

const CLIENT_REGISTRATION_TTL_SECONDS = REFRESH_TOKEN_TTL_SECONDS

const MAX_REDIRECT_URIS = 10

const MAX_METADATA_URI_LENGTH = 512

const MAX_CONTACTS = 5

const MAX_CONTACT_LENGTH = 254

const BAD_REQUEST = 400

const DISPLAY_URI_FIELDS = ['client_uri', 'logo_uri', 'policy_uri', 'tos_uri', 'jwks_uri'] as const

const validHttpsMetadataUri = (value: string): boolean => {
  if (value.length > MAX_METADATA_URI_LENGTH) {
    return false
  }

  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

const validateClientRegistration = ({
  clientMetadata,
}: ClientRegistrationCallbackOptions): ClientRegistrationCallbackResult | undefined => {
  const redirectUris = clientMetadata['redirect_uris']

  if (
    !Array.isArray(redirectUris) ||
    redirectUris.length === 0 ||
    redirectUris.length > MAX_REDIRECT_URIS
  ) {
    return {
      code: 'invalid_client_metadata',
      description: `redirect_uris must contain between 1 and ${MAX_REDIRECT_URIS} entries.`,
      status: BAD_REQUEST,
    }
  }

  for (const entry of redirectUris) {
    if (typeof entry !== 'string') {
      return {
        code: 'invalid_redirect_uri',
        description: 'Each redirect_uri must be a string.',
        status: BAD_REQUEST,
      }
    }

    const checked = validateRedirectUri(entry)

    if (!checked.ok) {
      return {
        code: 'invalid_redirect_uri',
        description: checked.reason,
        status: BAD_REQUEST,
      }
    }
  }

  const clientName = clientMetadata['client_name']

  if (
    clientName !== undefined &&
    (typeof clientName !== 'string' || clientName.length > MAX_REGISTERED_CLIENT_NAME)
  ) {
    return {
      code: 'invalid_client_metadata',
      description: `client_name must be a string of at most ${MAX_REGISTERED_CLIENT_NAME} characters.`,
      status: BAD_REQUEST,
    }
  }

  for (const field of DISPLAY_URI_FIELDS) {
    const value = clientMetadata[field]

    if (value !== undefined && (typeof value !== 'string' || !validHttpsMetadataUri(value))) {
      return {
        code: 'invalid_client_metadata',
        description: `${field} must be a valid https URI of at most ${MAX_METADATA_URI_LENGTH} characters.`,
        status: BAD_REQUEST,
      }
    }
  }

  const contacts = clientMetadata['contacts']

  if (
    contacts !== undefined &&
    (!Array.isArray(contacts) ||
      contacts.length > MAX_CONTACTS ||
      contacts.some(
        (contact) => typeof contact !== 'string' || contact.length > MAX_CONTACT_LENGTH,
      ))
  ) {
    return {
      code: 'invalid_client_metadata',
      description: `contacts must contain at most ${MAX_CONTACTS} entries.`,
      status: BAD_REQUEST,
    }
  }

  if (Object.keys(clientMetadata).some((key) => key.includes('#'))) {
    return {
      code: 'invalid_client_metadata',
      description: 'Localized client metadata fields are not supported.',
      status: BAD_REQUEST,
    }
  }

  return undefined
}

const providerOptions: OAuthProviderOptions<Env> = {
  apiRoute: MCP_ROUTE,
  apiHandler: mcpHandler,
  defaultHandler: consentHandler,
  authorizeEndpoint: '/authorize',
  tokenEndpoint: '/token',
  clientRegistrationEndpoint: '/register',
  scopesSupported: [...API_KEY_SCOPES],
  accessTokenTTL: ACCESS_TOKEN_TTL_SECONDS,
  refreshTokenTTL: REFRESH_TOKEN_TTL_SECONDS,
  clientRegistrationTTL: CLIENT_REGISTRATION_TTL_SECONDS,
  clientRegistrationCallback: validateClientRegistration,
  // A grant carries one approved scope in its encrypted properties. If a client sends a
  // disjoint scope at /token (for example, defaultScopes=["read-write"] after a member
  // approved only "read"), fall back to the grant's approved scope rather than failing.
  tokenExchangeCallback: ({ requestedScope, scope }) => {
    if (requestedScope.length === 0) {
      return { accessTokenScope: scope }
    }
    return undefined
  },
  allowPlainPKCE: false,
  clientIdMetadataDocumentEnabled: true,
  resourceMetadata: {
    resource: MCP_URL,
    resource_name: SERVER_NAME,
    scopes_supported: [...API_KEY_SCOPES],
    bearer_methods_supported: ['header'],
  },
}

export {
  guardRegisterRequest,
  MAX_REGISTER_BODY_BYTES,
  MAX_REGISTERED_CLIENT_NAME,
} from './registerGuard'
export {
  CLIENT_REGISTRATION_TTL_SECONDS,
  MAX_REDIRECT_URIS,
  providerOptions,
  validateClientRegistration,
}
