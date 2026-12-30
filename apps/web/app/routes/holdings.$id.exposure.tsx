import { type ExposureField, exposureKeysByLabel, lentName } from '@portfolio/shared'
import { data, Form, redirect } from 'react-router'
import {
  EditedFrom,
  FailureNotice,
  SelectField,
  SubmitRow,
  TextareaField,
} from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { ButtonLink, PageHeading } from '../components/ui'
import { currentLanguage } from '../i18n/language'
import { said, t } from '../i18n/text'
import { cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { EXPOSURE_WORDS, exposureIn, NOT_KNOWN } from '../lib/exposure'
import { readHoldingExposure } from '../lib/exposure.server'
import { EDITED_FROM } from '../lib/ledger-fields'
import { draftAfter, saveEdited } from '../lib/ledger-write.server'
import { draftOf, type FormFailure, NO_FAILURE } from '../lib/payload-errors'
import { notFound, requireRowId } from '../lib/row.server'
import type { Route } from './+types/holdings.$id.exposure'

const BAD_REQUEST = 400

export function meta() {
  return [{ title: t('Sectors and countries — Portofoliu') }]
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const found = await readHoldingExposure(cmsReader(env, request), requireRowId(params.id))
  if (found === null) {
    throw notFound()
  }
  const { updatedAt, ...holding } = found
  return { ...holding, [EDITED_FROM]: updatedAt ?? '' }
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const id = requireRowId(params.id)
  const form = await request.formData()
  const refuse = (failure: FormFailure, draft = draftOf(form)) =>
    data({ failure, draft }, { status: BAD_REQUEST })
  return await keepingDraft(async () => {
    const read = exposureIn(form)
    if (!read.ok) {
      return refuse(read.failure)
    }
    const saved = await saveEdited(cmsReader(env, request), `/api/holdings/${id}`, read.value, form)
    if (!saved.ok) {
      return refuse(saved.failure, draftAfter(form, saved))
    }
    throw redirect(`/exposure?saved=updated&id=${id}`)
  }, refuse)
}

export const ErrorBoundary = RouteErrorBoundary

const hintOf = (field: ExposureField): string =>
  field === 'sectors'
    ? t('One on each line, such as “Technology 25.3”. Known: {names}.', {
        names: exposureKeysByLabel('sectors', currentLanguage())
          .map(({ label }) => label)
          .join(', '),
      })
    : t('One on each line, such as “United States 62.1”. Two-letter codes work too.')

export default function HoldingExposure({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const draft = actionData?.draft ?? null
  const isListed = loaderData.written.some(({ options }) => options === null)
  return (
    <div className="max-w-xl space-y-6">
      <PageHeading
        kicker={loaderData.name}
        title={t('Sectors and countries')}
        aside={
          <ButtonLink to={`/holdings/${loaderData.id}/edit`} variant="quiet">
            {t('Holding')}
          </ButtonLink>
        }
      />
      {isListed ? (
        <p className="text-sm leading-relaxed text-ink-soft">
          {t(
            loaderData.isStock
              ? 'Write a percentage beside each name. Anything that is missing from 100% counts as not known.'
              : 'Paste the lists from the page of the fund, with a percentage beside each name. Anything that is missing from 100% counts as not known.',
          )}
        </p>
      ) : null}
      {loaderData.written.some(({ borrowed }) => borrowed) ? (
        <p className="text-sm leading-relaxed text-ink-soft">
          {t(
            'You wrote these for the same symbol in another holding. What you change here counts for this holding only.',
          )}
        </p>
      ) : null}
      <Form method="post" className="space-y-5">
        <FailureNotice failure={failure} />
        <EditedFrom opened={loaderData[EDITED_FROM]} refused={draft} />
        {loaderData.written.map(({ field, borrowed, text }) =>
          borrowed ? (
            <input
              key={field}
              type="hidden"
              name={lentName(field)}
              value={draft?.[lentName(field)] ?? text}
            />
          ) : null,
        )}
        {loaderData.written.map(({ field, options, text }) => {
          const props = {
            label:
              options === null
                ? `${said(EXPOSURE_WORDS[field].heading)} (%)`
                : field === 'sectors'
                  ? t('Sector')
                  : t('Country'),
            name: field,
            defaultValue: draft?.[field] ?? text,
            error: failure.fields[field],
          }
          return options === null ? (
            <TextareaField key={field} {...props} rows={11} hint={hintOf(field)} />
          ) : (
            <SelectField
              key={field}
              {...props}
              options={[{ value: '', label: said(NOT_KNOWN) }, ...options]}
            />
          )
        })}
        <SubmitRow label={t('Save')} busyLabel={t('Saving…')} cancelTo="/exposure" />
      </Form>
    </div>
  )
}
