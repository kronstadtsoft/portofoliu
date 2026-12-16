import config from '@payload-config'
import '@payloadcms/next/css'
import {
  REST_DELETE,
  REST_GET,
  REST_OPTIONS,
  REST_PATCH,
  REST_POST,
  REST_PUT,
} from '@payloadcms/next/routes'
import { metered } from '../../../../auth/metered'

export const GET = metered(REST_GET(config))
export const POST = metered(REST_POST(config))
export const DELETE = metered(REST_DELETE(config))
export const PATCH = metered(REST_PATCH(config))
export const PUT = metered(REST_PUT(config))
export const OPTIONS = REST_OPTIONS(config)
