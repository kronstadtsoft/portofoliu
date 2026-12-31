import { type ExposureField, exposureKeysByLabel, lentName } from '@portfolio/shared'
import { data, Form, redirect, useNavigation } from 'react-router'
import {
  CheckboxField,
  EditedFrom,
  FailureNotice,
  FileField,
  SelectField,
  SubmitRow,
  TextareaField,
} from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { Button, ButtonLink, Notice, PageHeading } from '../components/ui'
import { currentLanguage } from '../i18n/language'
import { counted, said, t } from '../i18n/text'
import { listFundContents } from '../lib/cms-docs.server'
import { cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { CONTENTS, EXPOSURE_WORDS, exposureIn, FORGET_CONTENTS, NOT_KNOWN } from '../lib/exposure'
import { readHoldingExposure } from '../lib/exposure.server'
import { formatNumber } from '../lib/formats'
import { contentsIn, type FundRead, readFund } from '../lib/fund-file.server'
import { EDITED_FROM } from '../lib/ledger-fields'
import { draftAfter, saveEdited } from '../lib/ledger-write.server'
import { FUND_FILES } from '../lib/list-files'
import { draftOf, type FormFailure, NO_FAILURE } from '../lib/payload-errors'
import { notFound, requireRowId } from '../lib/row.server'
import type { Route } from './+types/holdings.$id.exposure'

const BAD_REQUEST = 400

const READ_FILE = 'read-file'

export function meta() {
  return [{ title: t('Sectors and countries — Portofoliu') }]
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const [found, contents] = await Promise.all([
    readHoldingExposure(cms, id),
    listFundContents(cms, { 'where[id][equals]': String(id) }),
  ])
  if (found === null) {
    throw notFound()
  }
  const { updatedAt, ...holding } = found
  return {
    ...holding,
    kept: contents.get(found.id)?.length ?? 0,
    [EDITED_FROM]: updatedAt ?? '',
  }
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const id = requireRowId(params.id)
  const form = await request.formData()
  const refuse = (failure: FormFailure, draft = draftOf(form)) =>
    data({ failure, draft }, { status: BAD_REQUEST })
  if (form.has(READ_FILE)) {
    const read = await readFund(form)
    return 'draft' in read ? { ...read, failure: NO_FAILURE, readAt: Date.now() } : refuse(read)
  }
  return await keepingDraft(async () => {
    const read = exposureIn(form)
    if (!read.ok) {
      return refuse(read.failure)
    }
    const saved = await saveEdited(
      cmsReader(env, request),
      `/api/holdings/${id}`,
      { ...read.value, ...contentsIn(form) },
      form,
    )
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

/** Reads the list of everything the fund owns into the boxes below, where the member saves it. */
function FundFile({ isReading }: { isReading: boolean }) {
  return (
    <div className="space-y-3">
      <FileField
        label={t('File with what the fund holds')}
        name="file"
        accept={FUND_FILES}
        hint={t(
          'Most funds offer their full list of holdings as Excel or CSV on their own page. The sectors and countries are added up from it. Only its largest companies are kept, to show what you own of each.',
        )}
      />
      <Button name={READ_FILE} value="yes" variant="quiet" disabled={isReading}>
        {isReading ? t('Reading…') : t('Read the file')}
      </Button>
    </div>
  )
}

const NAMES_SHOWN = 5

function FundNotice({ count, share, unknown, sheet, missing, kept }: FundRead) {
  return (
    <Notice>
      {t(
        'Added up from {count}, together {share}% of it. Compare the lists below with the page of the fund, then save.',
        {
          share: formatNumber(share, 1),
          count: counted(count, 'holding of the fund', 'holdings of the fund'),
        },
      )}
      {sheet === null ? null : ` ${t('Read from the sheet “{sheet}”.', { sheet })}`}
      {missing.map(
        (field) =>
          ` ${t(
            field === 'sectors'
              ? 'No known sectors were found in the file, so that box is as it was.'
              : 'No known countries were found in the file, so that box is as it was.',
          )}`,
      )}
      {kept === 0
        ? ` ${t('It names no companies, so none are counted from it.')}`
        : ` ${t('Saving also keeps {count} from it.', { count: counted(kept, 'company', 'companies') })}`}
      {unknown.length === 0
        ? null
        : ` ${t('Not recognised, so counted as not known: {names}.', {
            names: [
              ...unknown.slice(0, NAMES_SHOWN),
              ...(unknown.length > NAMES_SHOWN ? ['…'] : []),
            ].join('; '),
          })}`}
    </Notice>
  )
}

export default function HoldingExposure({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const draft = actionData?.draft ?? null
  const fund = actionData !== undefined && 'fund' in actionData ? actionData.fund : null
  const isReading = useNavigation().formData?.has(READ_FILE) === true
  // A box keeps its text when only its first value changes, so a list from a file starts a new one.
  const boxKey = actionData !== undefined && 'readAt' in actionData ? actionData.readAt : ''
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
              : 'Read them from the file of the fund, or paste the lists from its page with a percentage beside each name. Anything that is missing from 100% counts as not known.',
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
      <Form method="post" encType="multipart/form-data" className="space-y-5">
        <FailureNotice failure={failure} />
        {loaderData.isStock ? null : <FundFile isReading={isReading} />}
        <div role="status" className="empty:hidden">
          {fund === null ? null : <FundNotice {...fund} />}
        </div>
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
            <TextareaField key={`${field}${boxKey}`} {...props} rows={11} hint={hintOf(field)} />
          ) : (
            <SelectField
              key={field}
              {...props}
              options={[{ value: '', label: said(NOT_KNOWN) }, ...options]}
            />
          )
        })}
        <input type="hidden" name={CONTENTS} value={draft?.[CONTENTS] ?? ''} />
        {loaderData.kept > 0 && fund === null ? (
          <CheckboxField
            name={FORGET_CONTENTS}
            label={t('Forget the companies of this fund')}
            hint={t('{count} kept from its file. To renew them, read a newer file.', {
              count: counted(loaderData.kept, 'company', 'companies'),
            })}
            defaultChecked={draft !== null && FORGET_CONTENTS in draft}
          />
        ) : null}
        <SubmitRow
          label={t('Save')}
          busyLabel={isReading ? t('Save') : t('Saving…')}
          cancelTo="/exposure"
        />
      </Form>
    </div>
  )
}
