import { EXPOSURE_FIELDS, type ExposureField, exposureLabel } from '@portfolio/shared'
import { CurrencySplit, ShareBars } from '../components/charts'
import { RouteErrorBoundary } from '../components/route-error'
import {
  AccentLink,
  Card,
  EmptyState,
  KICKER,
  Money,
  PageHeading,
  SavedNotice,
} from '../components/ui'
import { currentLanguage } from '../i18n/language'
import { counted, rich, said, t } from '../i18n/text'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { EXPOSURE_WORDS, NOT_KNOWN } from '../lib/exposure'
import { readExposurePage } from '../lib/exposure.server'
import { formatNumber } from '../lib/formats'
import { savedOf } from '../lib/ledger-fields'
import type { Route } from './+types/exposure'

export function meta() {
  return [{ title: t('Sectors and countries — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const { currency, currencies, names, split, look } = await readExposurePage(
    cmsReader(env, request),
  )
  const saved = savedOf(new URL(request.url).searchParams)
  return {
    currency,
    currencies,
    split,
    look,
    savedName: names.get(saved?.id ?? 0) ?? null,
    // Built here, since browsers name some countries differently from the server.
    labels: Object.fromEntries(
      EXPOSURE_FIELDS.flatMap((field) =>
        split[field].parts.map(({ key }) => [key, exposureLabel(field, key, currentLanguage())]),
      ),
    ),
  }
}

export const ErrorBoundary = RouteErrorBoundary

// A last card without a neighbour takes the whole row.
const PAIRS = 'grid items-start gap-6 lg:grid-cols-2 lg:[&>:last-child:nth-child(odd)]:col-span-2'

type Split = Route.ComponentProps['loaderData']['split']

function Side({
  field,
  split,
  labels,
  currency,
}: {
  field: ExposureField
  split: Split
  labels: Readonly<Record<string, string>>
  currency: string
}) {
  const { one, heading } = EXPOSURE_WORDS[field]
  const { parts, unknown } = split[field]
  return (
    <Card className="p-6 max-sm:p-5">
      <h2 className={KICKER}>{said(heading)}</h2>
      <div className="mt-4">
        <ShareBars
          caption={t(
            field === 'sectors'
              ? 'Your stocks and funds, by sector'
              : 'Your stocks and funds, by country',
          )}
          heading={said(one)}
          currency={currency}
          rows={[
            ...parts.map(({ key, value }) => ({ key, value, name: labels[key] ?? key })),
            ...(unknown > 0
              ? [{ key: '', value: unknown, name: said(NOT_KNOWN), faint: true }]
              : []),
          ]}
        />
      </div>
    </Card>
  )
}

type Look = Route.ComponentProps['loaderData']['look']

function Overlaps({ look }: { look: Look }) {
  return (
    <Card className="p-6 max-sm:p-5">
      <h3 className={KICKER}>{t('What your funds have in common')}</h3>
      {look.overlaps.length === 0 ? (
        <p className="mt-4 text-sm text-ink-soft">
          {t('No company is among the largest of two of your funds.')}
        </p>
      ) : (
        <ul className="mt-4 space-y-3 text-sm">
          {look.overlaps.map(({ one, other, share, companies }) => (
            <li key={`${one}|${other}`} className="flex items-baseline justify-between gap-4">
              <span className="[overflow-wrap:anywhere]">
                {t('{one} and {other}', { one, other })}
                <span className="block text-xs text-ink-faint">
                  {counted(companies, 'company in both', 'companies in both')}
                </span>
              </span>
              <span className="tabular-nums">{formatNumber(share, 1)}%</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-xs text-ink-faint">
        {t(
          'The part of each fund that is in the same companies, at the smaller of the two weights. Only the largest companies of each are compared, so the real figure can be higher.',
        )}
      </p>
    </Card>
  )
}

/** What the member owns of each company, directly and through funds. */
function Companies({ look, total, currency }: { look: Look; total: number; currency: string }) {
  const listed = look.companies.reduce((sum, { value }) => sum + value, 0)
  return (
    <section aria-label={t('Companies you own the most of')} className="space-y-4">
      <h2 className={KICKER}>{t('Companies you own the most of')}</h2>
      {look.compared === 0 ? null : (
        <div className={PAIRS}>
          <Card className="p-6 max-sm:p-5">
            <ShareBars
              caption={t('What you own of each company, directly and through funds')}
              heading={t('Company')}
              currency={currency}
              rows={[
                ...look.companies.map(({ name, value, direct, within }) => ({
                  key: `${name}|${within.join('|')}`,
                  name,
                  value,
                  note:
                    direct === value
                      ? t('Owned directly')
                      : direct === 0
                        ? t('In {names}', { names: within.join(', ') })
                        : rich('{money} directly, the rest through funds', {
                            money: <Money amount={direct} currency={currency} whole={true} />,
                          }),
                })),
                ...(total > listed
                  ? [{ key: '', name: t('Everything else'), value: total - listed, faint: true }]
                  : []),
              ]}
            />
          </Card>
          {look.compared > 1 ? <Overlaps look={look} /> : null}
        </div>
      )}
      {look.unread.length === 0 ? null : (
        <div className="space-y-2 text-sm">
          <p className="max-w-xl text-ink-soft">
            {t(
              'Read the file with what a fund holds, and its companies are counted here. These have none yet:',
            )}
          </p>
          <ul className="space-y-1">
            {look.unread.map(({ id, name }) => (
              <li key={id} className="[overflow-wrap:anywhere]">
                <AccentLink to={`/holdings/${id}/exposure`}>{name}</AccentLink>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function Missing({ split, currency }: { split: Split; currency: string }) {
  if (split.missing.length === 0) {
    return null
  }
  return (
    <section aria-label={t('To describe')} className="space-y-3">
      <h2 className={KICKER}>{t('To describe')}</h2>
      <p className="max-w-xl text-sm text-ink-soft">
        {t(
          'The page of a fund lists its sectors and countries, and you can paste them. A connected assistant can do it for you too.',
        )}
      </p>
      <ul className="space-y-2 text-sm">
        {split.missing.map(({ id, name, value, lacks }) => (
          <li key={id} className="[overflow-wrap:anywhere]">
            <AccentLink to={`/holdings/${id}/exposure`}>{name}</AccentLink>
            <span className="block text-xs text-ink-faint">
              {rich(
                lacks.length > 1
                  ? '{money} without sectors and countries'
                  : lacks[0] === 'sectors'
                    ? '{money} without sectors'
                    : '{money} without countries',
                { money: <Money amount={value} currency={currency} whole={true} /> },
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function Exposure({ loaderData }: Route.ComponentProps) {
  const { split, look, labels, currency, currencies, savedName } = loaderData
  return (
    <div className="space-y-8">
      <PageHeading kicker={t('Holdings')} title={t('Sectors and countries')} />
      {savedName === null ? null : (
        <SavedNotice to="/exposure">{t('Updated {savedName}.', { savedName })}</SavedNotice>
      )}
      {split.total === 0 ? (
        <EmptyState title={t('No stock or fund with a value')}>
          {t(
            'Add a stock or a fund. This page then shows which sectors and countries your money is in.',
          )}
        </EmptyState>
      ) : (
        <>
          <p className="-mt-4 max-w-2xl text-xs text-ink-faint">
            {rich(
              '{money} in stocks and funds, by the shares you wrote for each. Property, bonds, cash and the rest are left out.',
              { money: <Money amount={split.total} currency={currency} whole={true} /> },
            )}
            {split.unvalued === 0
              ? null
              : ` ${t('{count} no value today and not counted.', { count: counted(split.unvalued, 'holding has', 'holdings have') })}`}
          </p>
          <div className={PAIRS}>
            {EXPOSURE_FIELDS.map((field) => (
              <Side key={field} field={field} split={split} labels={labels} currency={currency} />
            ))}
            <Card className="p-6 max-sm:p-5">
              <h2 className={KICKER}>{t('By currency')}</h2>
              <div className="mt-4">
                <CurrencySplit
                  shares={currencies}
                  currency={currency}
                  caption={t('Your stocks and funds, by currency')}
                />
              </div>
              <p className="mt-4 text-xs text-ink-faint">
                {t(
                  'The currency each holding is priced in. A fund priced in one currency can own assets in others.',
                )}
              </p>
            </Card>
          </div>
          {look.hasFunds ? <Companies look={look} total={split.total} currency={currency} /> : null}
          <Missing split={split} currency={currency} />
        </>
      )}
    </div>
  )
}
