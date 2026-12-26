import {
  EXPOSURE_FIELDS,
  type ExposureField,
  exposureKeysByLabel,
  hasExposure,
  sameShares,
  sharesFor,
} from '@portfolio/shared'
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
import { listHoldings } from '../lib/cms-docs.server'
import { type CmsReader, cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import {
  EXPOSURE_WORDS,
  exposureDraft,
  exposureIn,
  exposureOptions,
  isWhole,
} from '../lib/exposure'
import { EDITED_FROM } from '../lib/ledger-fields'
import { draftAfter, saveEdited } from '../lib/ledger-write.server'
import { draftOf, type FormFailure, NO_FAILURE } from '../lib/payload-errors'
import { notFound, requireRowId } from '../lib/row.server'
import type { Route } from './+types/holdings.$id.exposure'

const BAD_REQUEST = 400

export function meta() {
  return [{ title: 'Sectors and countries — Portofoliu' }]
}

async function described(cms: CmsReader, id: number) {
  const holdings = await listHoldings(cms)
  const holding = holdings.find((one) => one.id === id && hasExposure(one.kind))
  if (holding === undefined) {
    throw notFound()
  }
  return { holding, holdings }
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const id = Number(requireRowId(params.id))
  const { holding, holdings } = await described(cmsReader(env, request), id)
  const written = EXPOSURE_FIELDS.map((field) => {
    // Shown as written for the same symbol elsewhere, since the totals already count it so.
    const shares = sharesFor(field, holding, holdings)
    const picks = holding.kind === 'stock' && isWhole(shares)
    return {
      field,
      text: exposureDraft(field, shares, picks),
      borrowed: holding[field] === null && shares !== null,
      // Built here, since browsers name some countries differently from the server.
      options: picks ? exposureOptions(field) : null,
    }
  })
  return {
    id,
    name: holding.name,
    isStock: holding.kind === 'stock',
    written,
    [EDITED_FROM]: holding.updatedAt ?? '',
  }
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
    const cms = cmsReader(env, request)
    const { holding, holdings } = await described(cms, Number(id))
    // What another holding of the same symbol lends stays lent, so an edit there still reaches here.
    const own = EXPOSURE_FIELDS.filter(
      (field) =>
        holding[field] !== null ||
        !sameShares(read.value[field], sharesFor(field, holding, holdings)),
    )
    const body = Object.fromEntries(own.map((field) => [field, read.value[field]]))
    const saved = await saveEdited(cms, `/api/holdings/${id}`, body, form)
    if (!saved.ok) {
      return refuse(saved.failure, draftAfter(form, saved))
    }
    throw redirect(`/exposure?saved=updated&id=${id}`)
  }, refuse)
}

export const ErrorBoundary = RouteErrorBoundary

const HINTS: Record<ExposureField, string> = {
  sectors: `One on each line, such as “Technology 25.3”. Known: ${exposureKeysByLabel('sectors')
    .map(({ label }) => label)
    .join(', ')}.`,
  countries: 'One on each line, such as “United States 62.1”. Two-letter codes work too.',
}

export default function HoldingExposure({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const draft = actionData?.draft ?? null
  const isListed = loaderData.written.some(({ options }) => options === null)
  return (
    <div className="max-w-xl space-y-6">
      <PageHeading
        kicker={loaderData.name}
        title="Sectors and countries"
        aside={
          <ButtonLink to={`/holdings/${loaderData.id}/edit`} variant="quiet">
            Holding
          </ButtonLink>
        }
      />
      {isListed ? (
        <p className="text-sm leading-relaxed text-ink-soft">
          {loaderData.isStock
            ? 'Write a percentage beside each name.'
            : 'Paste the lists from the page of the fund, with a percentage beside each name.'}{' '}
          Anything that is missing from 100% counts as not known.
        </p>
      ) : null}
      {loaderData.written.some(({ borrowed }) => borrowed) ? (
        <p className="text-sm leading-relaxed text-ink-soft">
          You wrote these for the same symbol in another holding. What you change here counts for
          this holding only.
        </p>
      ) : null}
      <Form method="post" className="space-y-5">
        <FailureNotice failure={failure} />
        <EditedFrom opened={loaderData[EDITED_FROM]} refused={draft} />
        {loaderData.written.map(({ field, options, text }) => {
          const props = {
            label:
              options === null
                ? `${EXPOSURE_WORDS[field].heading} (%)`
                : field === 'sectors'
                  ? 'Sector'
                  : 'Country',
            name: field,
            defaultValue: draft?.[field] ?? text,
            error: failure.fields[field],
          }
          return options === null ? (
            <TextareaField key={field} {...props} rows={11} hint={HINTS[field]} />
          ) : (
            <SelectField key={field} {...props} options={options} />
          )
        })}
        <SubmitRow label="Save" busyLabel="Saving…" cancelTo="/exposure" />
      </Form>
    </div>
  )
}
