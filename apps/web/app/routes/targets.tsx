import { data, Form, redirect } from 'react-router'
import { CheckboxField, DecimalField, FailureNotice, SubmitRow } from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { Button, PageHeading } from '../components/ui'
import { currentLanguage } from '../i18n/language'
import { said, t } from '../i18n/text'
import { CATEGORIES } from '../lib/categories'
import { type CmsReader, cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { textOf } from '../lib/ledger-fields'
import { writeDoc } from '../lib/ledger-write.server'
import { draftOf, type FormFailure, NO_FAILURE } from '../lib/payload-errors'
import { missingSettings, readSettings } from '../lib/settings-fields'
import { targetsDraft, targetsIn } from '../lib/targets'
import type { Route } from './+types/targets'

const BAD_REQUEST = 400

const REMOVE = 'remove'

export function meta() {
  return [{ title: t('Targets — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const settings = readSettings(await cmsReader(env, request).read('/api/user-settings/mine'))
  return { draft: targetsDraft(settings), isSet: settings.targets !== null }
}

async function saveTargets(cms: CmsReader, form: FormData): Promise<FormFailure | null> {
  const read =
    textOf(form, 'intent') === REMOVE
      ? {
          ok: true as const,
          value: { allocationTargets: null, driftPoints: null, driftEmail: false },
        }
      : targetsIn(form)
  if (!read.ok) {
    return read.failure
  }
  const { id, emailLanguage } = readSettings(await cms.read('/api/user-settings/mine'))
  if (id === null) {
    return { message: missingSettings(), fields: {} }
  }
  const saved = await writeDoc(cms, `/api/user-settings/${id}`, 'PATCH', {
    ...read.value,
    // The first email asked for keeps the language of the page. The settings can change it.
    ...(read.value.driftEmail && emailLanguage === null
      ? { emailLanguage: currentLanguage() }
      : {}),
  })
  return saved.ok ? null : saved.failure
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  const failure = await keepingDraft(
    () => saveTargets(cms, form),
    (kept) => kept,
  )
  if (failure !== null) {
    return data({ failure, draft: draftOf(form) }, { status: BAD_REQUEST })
  }
  throw redirect('/')
}

export const ErrorBoundary = RouteErrorBoundary

export default function Targets({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const draft = actionData?.draft ?? loaderData.draft
  return (
    <div className="max-w-xl space-y-6">
      <PageHeading kicker={t('Allocation')} title={t('Targets')} />

      <p className="text-sm leading-relaxed text-ink-soft">
        {t(
          'Write the share of everything you own that you want in each category. Net worth then shows how far each one is from it. Debts are left out.',
        )}
      </p>

      <Form method="post" className="space-y-5">
        <FailureNotice failure={failure} />
        <div className="grid gap-5 sm:grid-cols-2">
          {CATEGORIES.map(({ key, label }) => (
            <DecimalField
              key={key}
              name={key}
              label={`${said(label)} (%)`}
              defaultValue={draft[key]}
              error={failure.fields[key]}
            />
          ))}
        </div>
        <DecimalField
          name="driftPoints"
          label={t('Tell me when a category is this many points from its target')}
          hint={t(
            'From 1 to 50, or empty for never. It is said on Net worth and under Alerts, and again after 30 days if it lasts. While a holding has no value or waits for your answer on a stock split, nothing is compared.',
          )}
          defaultValue={draft['driftPoints']}
          error={failure.fields['driftPoints']}
        />
        <CheckboxField
          name="driftEmail"
          label={t('Send me an email too')}
          hint={t('It names the category, how far it is from its target, and the target.')}
          defaultChecked={draft['driftEmail'] === 'true'}
        />
        <SubmitRow label={t('Save targets')} busyLabel={t('Saving…')} cancelTo="/" />
      </Form>

      {loaderData.isSet ? (
        <Form method="post" className="border-t border-hairline pt-5">
          <input type="hidden" name="intent" value={REMOVE} />
          <Button variant="quiet">{t('Remove the targets')}</Button>
        </Form>
      ) : null}
    </div>
  )
}
