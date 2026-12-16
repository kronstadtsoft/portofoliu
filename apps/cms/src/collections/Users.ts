import {
  ACCOUNT_SUSPENDED_CODE,
  type AccountSuspendedData,
  API_PLAN_LABELS,
  API_PLAN_LIMITS,
  API_PLANS,
  type ApiPlan,
  DEFAULT_API_PLAN,
  MIN_PASSWORD_LENGTH,
  SHORT_PASSWORD_MESSAGE,
  SIGNUP_LINK_HOURS,
  SUSPENDED_ACCOUNT_MONTHS,
  USER_ROLE_LABELS,
  USER_ROLES,
  USER_STATUS_LABELS,
  USER_STATUSES,
} from '@portfolio/shared'
import {
  APIError,
  type CollectionAfterChangeHook,
  type CollectionBeforeChangeHook,
  type CollectionBeforeLoginHook,
  type CollectionBeforeOperationHook,
  type CollectionBeforeValidateHook,
  type CollectionConfig,
  createLocalReq,
} from 'payload'
import { sessionOnly, sessionOnlyField } from '../access/apiKey'
import {
  isOwner,
  owner,
  ownerField,
  ownerOrHumanSelf,
  ownerOrSelf,
  privilegedOrSelf,
  selfField,
} from '../access/owner'
import { changePassword } from '../auth/changePassword'
import {
  maskLockedLoginError,
  refuseMemberCredentialWrites,
  refuseUnverifiedReset,
  requireFrontDoorForRecovery,
} from '../auth/credentialGuards'
import { exportAccount } from '../auth/exportAccount'
import { RESETTING_PASSWORD } from '../auth/passwordContext'
import { keyHolderMe, personalApiKey } from '../auth/personalApiKey'
import { provisionAccount } from '../auth/provision'
import { completeSignup, linkAddress, register, resendVerification } from '../auth/signup'
import { refuseUndeliverableAddress } from '../email/deliverable'
import {
  resetPasswordHtml,
  resetPasswordSubject,
  verifyEmailHtml,
  verifyEmailSubject,
} from '../email/templates'
import { artifactBucket, database, erasureLedger, mcpGrantErasure } from '../env'
import { toOptions } from '../fields/options'
import { erasureChain, refuseBulkErasure } from '../hooks/cascade'
import type { User } from '../payload-types'
import { becameUsable } from './standing'

const planAllowance = (plan: ApiPlan): string =>
  `${API_PLAN_LABELS[plan]} allows ${API_PLAN_LIMITS[plan].burstPerMinute} requests a minute ` +
  `and ${API_PLAN_LIMITS[plan].operationsPerDay.toLocaleString('en-GB')} operations a day`

const PLAN_DESCRIPTION = `What this account's personal API keys may spend. ${API_PLANS.map(
  planAllowance,
).join('; ')}. Assigned by hand — there is nothing to buy.`

const requireStrongPassword: CollectionBeforeValidateHook<User> = ({ data }) => {
  const password = (data as { password?: unknown } | undefined)?.password
  if (typeof password === 'string' && password.length < MIN_PASSWORD_LENGTH) {
    throw new APIError(SHORT_PASSWORD_MESSAGE, 400)
  }
  return data
}

const guardResetPassword: CollectionBeforeOperationHook = (hookArgs) => {
  if (hookArgs.operation !== 'resetPassword') {
    return hookArgs.args
  }
  const password = (hookArgs.args.data as { password?: unknown } | undefined)?.password
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new APIError(SHORT_PASSWORD_MESSAGE, 400)
  }
  hookArgs.req.context[RESETTING_PASSWORD] = true
  return hookArgs.args
}

const evictSessionsOnReset: CollectionBeforeValidateHook<User> = ({ data, req }) => {
  if (req.context[RESETTING_PASSWORD] === true && data !== undefined) {
    data.sessions = []
  }
  return data
}

const stampSignupDefaults: CollectionBeforeChangeHook<User> = ({ data, operation, req }) => {
  if (operation !== 'create' || isOwner(req.user)) {
    return data
  }
  return { ...data, role: 'member', status: 'active' }
}

const refuseSelfPrivilegeWrites: CollectionBeforeChangeHook<User> = ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (operation !== 'update' || req.user === null || originalDoc === undefined) {
    return data
  }
  if (req.user.id !== originalDoc.id) {
    return data
  }
  return { ...data, role: originalDoc.role, status: originalDoc.status }
}

const evictSessionsOnRevocation: CollectionBeforeChangeHook<User> = ({
  data,
  operation,
  originalDoc,
}) => {
  if (operation !== 'update' || originalDoc === undefined) {
    return data
  }
  const suspended = originalDoc.status !== 'suspended' && data.status === 'suspended'
  const changesPassword = typeof data.password === 'string' && data.password !== ''
  if (!suspended && !changesPassword) {
    return data
  }
  return { ...data, sessions: [] }
}

const stampSuspension: CollectionBeforeChangeHook<User> = ({ data, originalDoc }) => {
  if (data.status === undefined || data.status === originalDoc?.status) {
    return data
  }
  return {
    ...data,
    suspendedAt: data.status === 'suspended' ? new Date().toISOString() : null,
  }
}

// An account gets its ledger the moment it can first sign in: when a member sets a password
// from the signup link, or when an owner creates one already confirmed. A failure is logged
// with the account id and never undoes the save; the member then sees MISSING_SETTINGS.

const SUSPENDED_LOGIN_MESSAGE = 'This account is suspended.'
const provisionWhenUsable: CollectionAfterChangeHook<User> = async ({ doc, previousDoc, req }) => {
  if (!becameUsable(doc, previousDoc)) {
    return doc
  }
  try {
    await provisionAccount(
      doc.id,
      await createLocalReq({ user: { ...doc, collection: 'users' } }, req.payload),
    )
  } catch (error) {
    req.payload.logger.error({ msg: 'provisioning failed', err: error, userId: doc.id })
  }
  return doc
}

const refuseSuspendedLogin: CollectionBeforeLoginHook<User> = ({ user }) => {
  if (user.status !== 'suspended') {
    return user
  }
  const details: AccountSuspendedData = { code: ACCOUNT_SUSPENDED_CODE }
  throw new APIError(SUSPENDED_LOGIN_MESSAGE, 403, details, true)
}

export const Users: CollectionConfig = {
  slug: 'users',
  access: {
    create: ({ req }) => isOwner(req.user),
    delete: sessionOnly(ownerOrHumanSelf),
    read: privilegedOrSelf,
    unlock: sessionOnly(owner),
    update: sessionOnly(ownerOrSelf),
    admin: ({ req }) => isOwner(req.user),
  },
  admin: {
    defaultColumns: ['name', 'email', 'role', 'status'],
    group: 'System',
    useAsTitle: 'email',
  },
  auth: {
    useAPIKey: true,
    strategies: [personalApiKey],
    maxLoginAttempts: 5,
    lockTime: 600_000,
    cookies: { secure: true },
    verify: {
      generateEmailHTML: ({ token, user }) => verifyEmailHtml({ token: token ?? '', user }),
      generateEmailSubject: () => verifyEmailSubject(),
    },
    forgotPassword: {
      generateEmailHTML: (args) =>
        resetPasswordHtml({ token: args?.token ?? '', user: args?.user }),
      generateEmailSubject: () => resetPasswordSubject(),
    },
  },
  disableBulkDelete: true,
  endpoints: [
    register,
    completeSignup,
    linkAddress,
    resendVerification,
    exportAccount,
    changePassword,
  ],
  hooks: {
    afterChange: [provisionWhenUsable],
    afterError: [maskLockedLoginError],
    beforeChange: [
      refuseMemberCredentialWrites,
      stampSignupDefaults,
      refuseSelfPrivilegeWrites,
      stampSuspension,
      evictSessionsOnRevocation,
    ],
    beforeDelete: erasureChain({
      database,
      files: artifactBucket,
      grants: mcpGrantErasure,
      ledger: erasureLedger,
    }),
    beforeOperation: [refuseBulkErasure, requireFrontDoorForRecovery, guardResetPassword],
    beforeValidate: [
      refuseUndeliverableAddress,
      requireStrongPassword,
      refuseUnverifiedReset,
      evictSessionsOnReset,
    ],
    beforeLogin: [refuseSuspendedLogin],
    me: [keyHolderMe],
  },
  fields: [
    {
      name: 'name',
      type: 'text',
    },
    {
      name: 'role',
      type: 'select',
      required: true,
      defaultValue: 'member',
      index: true,
      options: toOptions(USER_ROLES, USER_ROLE_LABELS),
      access: {
        create: ownerField,
        update: ownerField,
      },
      admin: {
        description:
          'Owners manage users and settings. Agents are machine identities. Members are signed-up humans.',
      },
    },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'active',
      index: true,
      options: toOptions(USER_STATUSES, USER_STATUS_LABELS),
      access: {
        create: ownerField,
        update: ownerField,
      },
      admin: {
        description: `A suspended account can do nothing and is signed out at once. It is deleted ${SUSPENDED_ACCOUNT_MONTHS} months after the suspension.`,
      },
    },
    {
      name: 'suspendedAt',
      type: 'date',
      index: true,
      access: {
        create: ownerField,
        update: ownerField,
      },
      admin: {
        readOnly: true,
        description: 'Set when the account is suspended, cleared when it is active again.',
      },
    },
    {
      name: 'verificationRequestedAt',
      type: 'date',
      access: {
        read: ownerField,
        create: ownerField,
        update: ownerField,
      },
      admin: {
        readOnly: true,
        description: `When the last confirmation link was sent. A link works for ${SIGNUP_LINK_HOURS} hours.`,
      },
    },
    {
      name: 'plan',
      type: 'select',
      required: true,
      defaultValue: DEFAULT_API_PLAN,
      index: true,
      options: toOptions(API_PLANS, API_PLAN_LABELS),
      access: {
        create: ownerField,
        update: ownerField,
      },
      admin: {
        description: PLAN_DESCRIPTION,
      },
    },
    {
      name: '_verified',
      type: 'checkbox',
      access: {
        create: ownerField,
        update: ownerField,
      },
    },
    {
      name: 'enableAPIKey',
      type: 'checkbox',
      access: {
        read: sessionOnlyField(selfField),
        create: ownerField,
        update: ownerField,
      },
    },
    {
      name: 'apiKey',
      type: 'text',
      access: {
        read: sessionOnlyField(selfField),
        create: ownerField,
        update: ownerField,
      },
    },
  ],
}
