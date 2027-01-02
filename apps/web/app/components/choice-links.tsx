import { useLocation } from 'react-router'

const LINK =
  "relative rounded-sm underline-offset-2 hover:text-ink hover:underline after:absolute after:-inset-x-1.5 after:-inset-y-3 after:content-['']"

/**
 * The same page with another choice in its address, which the server keeps in a cookie. These load
 * the page again, so they work without JavaScript, and the page comes back to where it was.
 */
export function ChoiceLinks<Value extends string>({
  label,
  param,
  chosen,
  choices,
  id,
  className = 'text-xs',
}: {
  label: string
  param: string
  chosen: Value
  choices: readonly { readonly value: Value; readonly label: string; readonly lang?: string }[]
  /** Where the browser scrolls to once the page is back, for a choice far down a page. */
  id?: string | undefined
  className?: string | undefined
}) {
  const { pathname, search } = useLocation()
  const hrefFor = (value: string): string => {
    const params = new URLSearchParams(search)
    params.set(param, value)
    return `${pathname}?${params.toString()}${id === undefined ? '' : `#${id}`}`
  }
  return (
    <nav
      id={id}
      aria-label={label}
      className={`flex scroll-mt-40 gap-x-4 text-ink-soft ${className}`}
    >
      {choices.map((choice) => (
        <a
          key={choice.value}
          href={hrefFor(choice.value)}
          lang={choice.lang}
          aria-current={choice.value === chosen ? 'true' : undefined}
          className={`${LINK} ${choice.value === chosen ? 'font-medium text-ink' : ''}`}
        >
          {choice.label}
        </a>
      ))}
    </nav>
  )
}
