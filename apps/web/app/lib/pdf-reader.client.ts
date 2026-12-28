// The licence of pdf.js asks for a copy with every build: public/licenses/pdfjs-dist.txt.
import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentProxy,
  Util,
} from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { Piece } from './pdf-list'

GlobalWorkerOptions.workerSrc = workerUrl

/** A statement of a whole year has fewer. */
const MAX_PAGES = 100

/** How much of its length a line of text may rise and still count as level. */
const LEVEL = 0.02

export class TooManyPages extends Error {
  override readonly name = 'TooManyPages'
}

async function piecesOn(document: PDFDocumentProxy, number: number): Promise<readonly Piece[]> {
  const page = await document.getPage(number)
  const { items } = await page.getTextContent()
  const viewport = page.getViewport({ scale: 1 })
  page.cleanup()
  return items.flatMap((item) => {
    if (!('str' in item)) {
      return []
    }
    // As the page is shown, since some are stored on their side. Here a higher figure is lower.
    const [along = 0, turned = 0, slant = 0, height = 0, left = 0, down = 0] = Util.transform(
      viewport.transform,
      item.transform,
    ) as readonly number[]
    // Text on its side is a note in the margin, not a cell.
    return along <= 0 || Math.abs(turned) > along * LEVEL
      ? []
      : [
          {
            text: item.str,
            left,
            right: left + item.width,
            bottom: -down,
            height: Math.hypot(slant, height),
          },
        ]
  })
}

/** The text of each page with its place. The file is read here, in the browser, and sent nowhere. */
export async function pagesOf(file: File): Promise<readonly (readonly Piece[])[]> {
  const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  try {
    const document = await task.promise
    if (document.numPages > MAX_PAGES) {
      throw new TooManyPages()
    }
    const pages: (readonly Piece[])[] = []
    for (let number = 1; number <= document.numPages; number += 1) {
      pages.push(await piecesOn(document, number))
    }
    return pages
  } finally {
    await task.destroy()
  }
}
