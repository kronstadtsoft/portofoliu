import type { CollectionBeforeValidateHook } from 'payload'
import { APIError } from 'payload'
import { isOwner } from '../access/owner'
import type { User } from '../payload-types'

const RESERVED_SUFFIXES = ['.invalid', '.test', '.example', '.localhost'] as const

const RESERVED_DOMAINS = ['example.com', 'example.net', 'example.org'] as const

const UNDELIVERABLE_ADDRESS_MESSAGE =
  'That address is on a reserved domain that can never receive mail, so the confirmation ' +
  'message would go nowhere. Use an address you can actually read.'

const isUndeliverableAddress = (address: string): boolean => {
  const domain = address.split('@').pop()?.trim().toLowerCase() ?? ''
  return (
    RESERVED_DOMAINS.includes(domain as (typeof RESERVED_DOMAINS)[number]) ||
    RESERVED_SUFFIXES.some((suffix) => domain.endsWith(suffix))
  )
}

const refuseUndeliverableAddress: CollectionBeforeValidateHook<User> = ({
  data,
  originalDoc,
  req,
}) => {
  const asked = data?.email
  if (typeof asked !== 'string' || asked === originalDoc?.email || isOwner(req.user)) {
    return data
  }
  if (isUndeliverableAddress(asked)) {
    throw new APIError(UNDELIVERABLE_ADDRESS_MESSAGE, 400)
  }
  return data
}

export { isUndeliverableAddress, refuseUndeliverableAddress, UNDELIVERABLE_ADDRESS_MESSAGE }
