import { t } from '../i18n/text'
import { Notice } from './ui'

/** Says which sheet of a file was read, since the member may have meant another one. */
export function SheetNotice({ sheet }: { sheet: string | null }) {
  return sheet === null ? null : (
    <Notice>
      {t('Read from the sheet “{sheet}”. To use another one, start over and paste its cells.', {
        sheet,
      })}
    </Notice>
  )
}
