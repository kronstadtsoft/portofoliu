import {
  API_PLAN_LABELS,
  API_PLAN_LIMITS,
  API_PLANS,
  type ApiPlan,
  DEFAULT_API_PLAN,
  SESSION_SECONDS,
  SIGNUP_LINK_HOURS,
  SOCIAL_PROVIDER_LABELS,
  SOCIAL_PROVIDERS,
  SUSPENDED_ACCOUNT_MONTHS,
  USER_ROLE_LABELS,
  USER_ROLES,
  USER_STATUS_LABELS,
  USER_STATUSES,
} from '@portfolio/shared'
import {
  type CollectionAfterChangeHook,
  type CollectionBeforeChangeHook,
  type CollectionBeforeLoginHook,
  type CollectionBeforeOperationHook,
  type CollectionConfig,
  createLocalReq,
} from 'payload'
import { sessionOnly, sessionOnlyField } from '../access/apiKey'
import { isOwner, ownerField, ownerOrSelf, privilegedOrSelf, selfField } from '../access/owner'
import { changePassword } from '../auth/changePassword'
import {
  refuseMemberCredentialWrites,
  refusePublicMemberLogin,
  refuseUnverifiedReset,
  requireFrontDoorForRecovery,
} from '../auth/credentialGuards'
import { deleteMembership, farewell, ownerOrConfirmedSelf } from '../auth/deleteMembership'
import { exportAccount } from '../auth/exportAccount'
import { oauthLogin, twoStepLogin } from '../auth/oauthLogin'
import {
  endAccessOnReset,
  endResetLink,
  guardResetPassword,
  normaliseIncomingPassword,
  noticeOfChange,
  noticeOfReset,
  requireStrongPassword,
} from '../auth/passwordRules'
import { keyHolderMe, personalApiKey } from '../auth/personalApiKey'
import { provisionAccount } from '../auth/provision'
import { usersSessionStore } from '../auth/sessionStore'
import {
  completeSignup,
  linkAddress,
  register,
  requestReset,
  resendVerification,
} from '../auth/signup'
import { accountSuspended } from '../auth/suspended'
import { nameUnconfirmedLogin } from '../auth/unconfirmed'
import { refuseUndeliverableAddress } from '../email/deliverable'
import { artifactBucket, database, erasureLedger, mcpGrantErasure } from '../env'
import { toOptions } from '../fields/options'
import { erasureChain, refuseBulkErasure } from '../hooks/cascade'
import { announceNewAccount } from '../hooks/newAccountNotice'
import type { User } from '../payload-types'
import { becameUsable } from './standing'

const planAllowance = (plan: ApiPlan): string =>
  `${API_PLAN_LABELS[plan]} allows ${API_PLAN_LIMITS[plan].burstPerMinute} requests a minute ` +
  `and ${API_PLAN_LIMITS[plan].operationsPerDay.toLocaleString('en-GB')} operations a day`

const PLAN_DESCRIPTION = `What this account's personal API keys may spend. ${API_PLANS.map(
  planAllowance,
).join('; ')}. Assigned by hand — there is nothing to buy.`

// Sign-up mail is sent by auth/signup.ts, with its plain-text part and its cooldown. Payload's
// own would go out on every create, an owner's included, and say neither.
const silencePayloadVerificationMail: CollectionBeforeOperationHook = ({ args, operation }) =>
  operation === 'create' ? { ...args, disableVerificationEmail: true } : args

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

// A new password ends every session too; the patched payload does that in the same save.
const endSessionsOnSuspension: CollectionAfterChangeHook<User> = async ({
  data,
  doc,
  previousDoc,
  req,
}) => {
  // `doc` holds only the fields the request selected.
  if (data.status === 'suspended' && previousDoc?.status !== 'suspended') {
    await usersSessionStore.revoke({ payload: req.payload, userId: doc.id })
  }
  return doc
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
// `doc` holds only the fields a caller selected, so the account is pieced together from all three;
// the request carries only what access control reads, never the stored hash or a password.

const provisionWhenUsable: CollectionAfterChangeHook<User> = async ({
  data,
  doc,
  previousDoc,
  req,
}) => {
  const account: User = { ...previousDoc, ...data, ...doc }
  if (!becameUsable(account, previousDoc)) {
    return doc
  }
  try {
    await provisionAccount(
      account.id,
      await createLocalReq(
        {
          user: {
            id: account.id,
            email: account.email,
            role: account.role,
            status: account.status,
            _verified: account._verified,
            collection: 'users',
          } as User & { collection: 'users' },
        },
        req.payload,
      ),
    )
  } catch (error) {
    req.payload.logger.error({ msg: 'provisioning failed', err: error, userId: account.id })
  }
  return doc
}

const refuseSuspendedLogin: CollectionBeforeLoginHook<User> = ({ user }) => {
  if (user.status !== 'suspended') {
    return user
  }
  throw accountSuspended()
}

export const Users: CollectionConfig = {
  slug: 'users',
  access: {
    create: ({ req }) => isOwner(req.user),
    delete: sessionOnly(ownerOrConfirmedSelf),
    read: privilegedOrSelf,
    // No account is ever locked, so there is nothing to unlock. Left out, Payload's default would
    // open the operation to every signed-in caller.
    unlock: () => false,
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
    maxLoginAttempts: 0,
    tokenExpiration: SESSION_SECONDS,
    cookies: { secure: true },
    verify: true,
  },
  custom: { sessionStore: usersSessionStore },
  disableBulkDelete: true,
  endpoints: [
    register,
    completeSignup,
    linkAddress,
    resendVerification,
    requestReset,
    exportAccount,
    changePassword,
    deleteMembership,
    oauthLogin,
    twoStepLogin,
  ],
  hooks: {
    afterChange: [provisionWhenUsable, endSessionsOnSuspension, announceNewAccount, noticeOfChange],
    afterDelete: [farewell],
    afterError: [nameUnconfirmedLogin],
    afterOperation: [noticeOfReset],
    beforeChange: [
      refuseMemberCredentialWrites,
      stampSignupDefaults,
      refuseSelfPrivilegeWrites,
      stampSuspension,
      endResetLink,
    ],
    beforeDelete: erasureChain({
      database,
      files: artifactBucket,
      grants: mcpGrantErasure,
      ledger: erasureLedger,
    }),
    beforeOperation: [
      refuseBulkErasure,
      normaliseIncomingPassword,
      silencePayloadVerificationMail,
      refusePublicMemberLogin,
      requireFrontDoorForRecovery,
      guardResetPassword,
    ],
    beforeValidate: [
      refuseUndeliverableAddress,
      requireStrongPassword,
      refuseUnverifiedReset,
      endAccessOnReset,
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
      name: 'hasPassword',
      type: 'checkbox',
      defaultValue: true,
      access: {
        read: selfField,
        create: ownerField,
        update: ownerField,
      },
      admin: {
        readOnly: true,
        description:
          'False when a member created their account via Apple or Google and has not chosen a password yet.',
      },
    },
    {
      name: 'identities',
      type: 'array',
      access: {
        read: sessionOnlyField(selfField),
        create: () => false,
        update: () => false,
      },
      admin: {
        readOnly: true,
        description: 'Apple and Google identities linked to this membership.',
      },
      fields: [
        {
          name: 'provider',
          type: 'select',
          required: true,
          options: toOptions(SOCIAL_PROVIDERS, SOCIAL_PROVIDER_LABELS),
        },
        {
          name: 'subject',
          type: 'text',
          required: true,
          access: {
            read: ownerField,
            create: () => false,
            update: () => false,
          },
        },
        {
          name: 'email',
          type: 'text',
        },
        {
          name: 'revocationToken',
          type: 'text',
          access: {
            read: () => false,
            create: () => false,
            update: () => false,
          },
        },
      ],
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
