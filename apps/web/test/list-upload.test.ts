import { describe, expect, it } from 'vitest'
import { readFund } from '../app/lib/fund-file.server'
import { fitsHoldings, readList } from '../app/lib/holdings-import'
import { listIn } from '../app/lib/list-upload.server'
import { fitsHistory } from '../app/lib/transactions-import'

// One file with four sheets, the last of them hidden: written by openpyxl, and saved again by
// LibreOffice, which packs and describes the same cells in another way.
const FILES = import.meta.glob<string>('./fixtures/*.xlsx', {
  query: '?inline',
  import: 'default',
  eager: true,
})

const bytesOf = (name: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob((FILES[`./fixtures/${name}`] ?? '').replace(/^.*,/u, '')), (character) =>
    character.charCodeAt(0),
  )

const sent = (content: BlobPart, name = 'list.xlsx'): FormData => {
  const form = new FormData()
  form.set('file', new File([content], name))
  return form
}

const EMPTY = 'Nothing there.'

const listed = (content: BlobPart, fits = fitsHoldings) => listIn(sent(content), EMPTY, fits)

const read = async (content: BlobPart, fits = fitsHoldings) => {
  const list = await listed(content, fits)
  return 'text' in list ? list.text : list
}

describe('an Excel file', () => {
  it.each(['broker.xlsx', 'broker-calc.xlsx'])(
    'gives the sheet of positions in %s to the import of holdings',
    async (name) => {
      expect(await read(bytesOf(name))).toBe(
        [
          'Report of 28 Dec 2026\t\t\t\t',
          'Name\tSymbol\tQuantity\tAverage price\tCurrency',
          '"Rail & Sons ""A"""\tAAPL\t=1.5\t=150.125\tUSD',
          '"Ștefan Bank\nordinary"\tTLV.RO\t1200\t=0.3\tRON',
          'World fund\tVWCE.DE\t=12.345\t=1.234\tEUR',
        ].join('\n'),
      )
    },
  )

  it.each(['broker.xlsx', 'broker-calc.xlsx'])(
    'gives the history in %s to the import of transactions, with its days',
    async (name) => {
      expect(await read(bytesOf(name), fitsHistory)).toBe(
        [
          'Date\tType\tSymbol\tQuantity\tPrice\tAmount\tCurrency',
          '2025-04-03 14:05:09\tBuy\tAAPL\t2\t=150.125\t=300.25 RON\tUSD',
          '2025-12-31\tDividend\tAAPL\t\t\t=1.234\tUSD',
          '2026-02-01\tSell\tAAPL\t1\t200\t200\tUSD',
        ].join('\n'),
      )
    },
  )
})

const encoder = new TextEncoder()

/** A zip file of parts that are stored as they are. */
function zipOf(parts: Readonly<Record<string, string>>): Uint8Array<ArrayBuffer> {
  const local: number[] = []
  const central: number[] = []
  const two = (value: number) => [value % 256, Math.floor(value / 256) % 256]
  const four = (value: number) => [...two(value % 65_536), ...two(Math.floor(value / 65_536))]
  for (const [name, text] of Object.entries(parts)) {
    const at = local.length
    const [path, body] = [encoder.encode(name), encoder.encode(text)]
    const shared = [...two(0), ...two(0), ...four(0), ...four(0), ...four(body.length)]
    const sizes = [...shared, ...four(body.length), ...two(path.length), ...two(0)]
    local.push(...four(0x04_03_4b_50), ...two(20), ...sizes, ...path)
    for (const byte of body) {
      local.push(byte)
    }
    central.push(...four(0x02_01_4b_50), ...two(20), ...two(20), ...sizes)
    central.push(...two(0), ...two(0), ...two(0), ...four(0), ...four(at), ...path)
  }
  const count = two(Object.keys(parts).length)
  const end = [...four(0x06_05_4b_50), ...two(0), ...two(0), ...count, ...count]
  return Uint8Array.from([
    ...local,
    ...central,
    ...end,
    ...four(central.length),
    ...four(local.length),
    ...two(0),
  ])
}

const workbook = (cells: string, more: Readonly<Record<string, string>> = {}) =>
  zipOf({
    'xl/workbook.xml':
      '<x:workbook xmlns:x="m" xmlns:r="r"><x:sheets><x:sheet name="A" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships><Relationship Id="rId1" Type="r/worksheet" Target="/xl/worksheets/one.xml"/><Relationship Id="rId2" Type="r/styles" Target="Styles.xml"/></Relationships>',
    'xl/worksheets/one.xml': `<x:worksheet><x:cols><x:col min="1"/></x:cols><x:sheetData>${cells}</x:sheetData></x:worksheet>`,
    ...more,
  })

describe('the cells of an Excel file', () => {
  it('keep their column when the ones before them are missing', async () => {
    const cells =
      '<x:row><x:c r="A1" t="inlineStr"><x:is><x:t>Name</x:t></x:is></x:c><x:c r="C1" t="str"><x:v>Value</x:v></x:c></x:row>' +
      '<x:row><x:c r="C2"><x:v>1.5E3</x:v></x:c></x:row>'
    expect(await read(workbook(cells))).toBe('Name\t\tValue\n\t\t1500')
  })

  it('leave the mark of figures typed as text open, as in a list saved as CSV', async () => {
    const cells =
      '<x:row><x:c t="str"><x:v>Name</x:v></x:c><x:c t="str"><x:v>Quantity</x:v></x:c><x:c t="str"><x:v>Average price</x:v></x:c></x:row>' +
      '<x:row><x:c t="str"><x:v>Banca</x:v></x:c><x:c t="str"><x:v>1.500</x:v></x:c><x:c><x:v>7.25</x:v></x:c></x:row>'
    const text = await read(workbook(cells))
    expect(text).toBe('Name\tQuantity\tAverage price\nBanca\t1.500\t=7.25')
    const list = readList(new FormData(), String(text), 'RON')
    expect(list.guessedMark).toBeNull()
    const chosen = new FormData()
    chosen.set('decimalMark', ',')
    expect(readList(chosen, String(text), 'RON').sent).toMatchObject([
      { quantity: 1500, costBasis: { amount: 10_875, currency: 'RON' } },
    ])
  })

  it('stay unreadable where a formula failed or was never worked out', async () => {
    const cells =
      '<x:row><x:c t="e"><x:v>#DIV/0!</x:v></x:c><x:c><x:f>A1</x:f></x:c><x:c><x:f>A1</x:f><x:v></x:v></x:c><x:c><x:v>2</x:v></x:c></x:row>'
    expect(await read(workbook(cells))).toBe('#DIV/0!\t#N/A\t#N/A\t2')
  })

  it('carry the currency and the percent sign of their format', async () => {
    const styles = `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="[>100]#,##0.00\\ [$lei-418]"/>
      <numFmt numFmtId="165" formatCode="&quot;$&quot;#,##0.00"/><numFmt numFmtId="166" formatCode='0.00" shares"'/></numFmts>
      <cellStyleXfs><xf numFmtId="14"/></cellStyleXfs>
      <cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="10"/><xf numFmtId="166"/></cellXfs>
      <dxfs><dxf><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></dxf></dxfs></styleSheet>`
    const cells = `<x:row>${[1, 2, 3, 4].map((style) => `<x:c s="${style}"><x:v>0.985</x:v></x:c>`).join('')}</x:row>`
    expect(await read(workbook(cells, { 'xl/styles.xml': styles }))).toBe(
      '=0.985 lei\t=0.985 $\t=98.5%\t=0.985 shares',
    )
  })

  it('keep the words of a format that the app does not know, so that the row is reported', async () => {
    const formats = [
      '0.00\\ "zł"',
      '0.00 \\E\\U\\R',
      '[Red]0.00;[Blue]"x"0',
      '0000',
      'General',
      '₺#,##0.00',
    ]
    const styles = `<styleSheet><numFmts>${formats
      .map((code, at) => `<numFmt numFmtId="${200 + at}" formatCode='${code}'/>`)
      .join('')}</numFmts><cellXfs>${formats
      .map((_, at) => `<xf numFmtId="${200 + at}"/>`)
      .join('')}</cellXfs></styleSheet>`
    const values = [1.5, 1.5, 1.5, 700, 1.5, 1.5]
    const cells = `<x:row>${values.map((value, at) => `<x:c s="${at}"><x:v>${value}</x:v></x:c>`).join('')}<x:c t="b"><x:v>1</x:v></x:c></x:row>`
    expect(await read(workbook(cells, { 'xl/styles.xml': styles }))).toBe(
      '=1.5 zł\t=1.5 EUR\t=1.5\t0700\t=1.5\t=1.5 ₺\tTRUE',
    )
  })

  it('refuse the file when a text that they name is missing', async () => {
    const cells = '<x:row><x:c t="s"><x:v>4</x:v></x:c></x:row>'
    expect(await read(workbook(cells))).toMatchObject({ code: 'import-not-text' })
  })
})

describe('the sheet that is read', () => {
  const row = (texts: readonly string[]) =>
    `<x:row>${texts.map((text) => `<x:c t="str"><x:v>${text}</x:v></x:c>`).join('')}</x:row>`
  const sheets: Readonly<Record<string, readonly string[]>> = {
    Closed: ['Symbol', 'Type', 'Volume', 'Open time', 'Open price', 'Close time', 'Close price'],
    Open: ['Symbol', 'Type', 'Volume', 'Open time', 'Open price', 'Market price'],
    Cash: ['ID', 'Type', 'Time', 'Comment', 'Symbol', 'Amount'],
  }
  const names = Object.keys(sheets)
  const file = zipOf({
    'xl/workbook.xml': `<workbook><sheets>${names.map((name) => `<sheet name="${name}" r:id="${name}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': names
      .map((name) => `<Relationship Id="${name}" Type="r/worksheet" Target="${name}.xml"/>`)
      .join(''),
    ...Object.fromEntries(
      Object.entries(sheets).map(([name, headings]) => [`xl/${name}.xml`, row(headings)]),
    ),
  })

  it('is the one of open positions for holdings, and the payments for a history', async () => {
    expect(await listed(file)).toMatchObject({ sheet: { name: 'Open', all: names } })
    expect(await listed(file, fitsHistory)).toMatchObject({ sheet: { name: 'Cash' } })
  })

  it('is the one the member asks for, when the file has it', async () => {
    const asking = async (sheet: string) => {
      const form = new FormData()
      form.set('file', new File([file], 'list.xlsx'))
      form.set('sheet', sheet)
      return await listIn(form, 'empty', fitsHoldings)
    }
    expect(await asking('Closed')).toMatchObject({
      text: expect.stringContaining('Close price'),
      sheet: { name: 'Closed' },
    })
    expect(await asking('Gone')).toMatchObject({ sheet: { name: 'Open' } })
  })

  it('leaves the others to choose from when it is too long', async () => {
    const line = `<tr><td>${'x'.repeat(1000)}</td><td>1</td></tr>`
    const long = `<table><tr><td>Symbol</td><td>Quantity</td></tr>${line.repeat(600)}</table>`
    const other = '<table><tr><td>Name</td><td>Value</td></tr><tr><td>A</td><td>1</td></tr></table>'
    expect(await listed(new Blob([long, other]))).toMatchObject({
      code: 'import-too-large',
      sheet: { name: 'Table 1', all: ['Table 1', 'Table 2'] },
    })
  })

  it.each([
    [
      ['Denumire', 'Valoare'],
      ['Simbol', 'Denumire', 'Cantitate', 'Pret mediu', 'Sold'],
    ],
    [
      ['Symbol', 'Quantity', 'Cost basis', 'Proceeds', 'Realized gain', 'Currency', 'Name'],
      ['Date', 'Symbol', 'Quantity', 'Average price'],
    ],
  ])('is not a summary or a list of what was sold: %j', (other, positions) => {
    expect(fitsHoldings(positions.join('\t'))).toBeGreaterThan(fitsHoldings(other.join('\t')))
  })

  it('is not named when there is only one', async () => {
    expect(await listed(workbook(row(['Name', 'Value'])))).toMatchObject({ sheet: null })
  })
})

describe('the holdings of a fund', () => {
  const heading = ['Name', 'Country', 'Industry Classification', 'Weighting']
  const line = (cells: readonly string[]) =>
    `<x:row>${cells.map((text) => `<x:c t="str"><x:v>${text}</x:v></x:c>`).join('')}</x:row>`
  const fund = (count: number) => {
    const one = [`A company with a long name ${'x'.repeat(60)}`, 'Japan', 'Energy']
    const weight = `<x:c><x:v>${1 / count}</x:v></x:c></x:row>`
    return workbook(line(heading) + line(one).replace('</x:row>', weight).repeat(count))
  }
  const readFile = async (file: Uint8Array<ArrayBuffer>) => {
    const form = new FormData()
    form.set('file', new File([file], 'fund.xlsx'))
    return await readFund(form)
  }

  it('can be longer than a statement, which stays within its own limit', async () => {
    expect(await readFile(fund(4000))).toEqual({
      fund: { count: 4000, share: 100, unknown: [], sheet: null, missing: [], kept: 1 },
      draft: {
        contents: expect.stringMatching(/^\[\{"name":"A company [^{]*"weight":100\}\]$/u),
        sectors: 'Energy 100',
        countries: 'Japan 100',
      },
    })
    expect(await listed(fund(9000), fitsHistory)).toMatchObject({ code: 'import-too-large' })
  })

  it('are refused when they are too long or are something else', async () => {
    expect(await readFile(workbook(line(['Name', 'Value'])))).toMatchObject({
      message: expect.stringContaining('No list of holdings'),
    })
    const words = 'x'.repeat(1000)
    const sheet = line(heading) + line([words, 'Japan', 'Energy', '1']).repeat(4300)
    expect(await readFile(workbook(sheet))).toMatchObject({ code: 'fund-too-large' })
  })

  it('are never read in part', async () => {
    const rows = line(['A', 'Japan', 'Energy', '1']).repeat(20_001)
    expect(await readFile(workbook(line(heading) + rows))).toMatchObject({
      code: 'fund-too-large',
    })
    const page = (count: number) => {
      const row = (cells: readonly string[]) => `<tr><td>${cells.join('</td><td>')}</td></tr>`
      const one = row([`A company with a long name ${'x'.repeat(60)}`, 'Japan', 'Energy', '0.02'])
      return new TextEncoder().encode(`<table>${row(heading)}${one.repeat(count)}</table>`)
    }
    expect(await readFile(page(5000))).toMatchObject({ draft: { countries: 'Japan 100' } })
    const other = '<table><tr><td>Name</td><td>Value</td></tr><tr><td>A</td><td>1</td></tr></table>'
    const beside = new Blob([other, page(5000)])
    expect(await listed(beside, (text) => (text.startsWith('Name\tValue') ? 1 : 0))).toMatchObject({
      sheet: { name: 'Table 1' },
    })
    expect(await readFile(page(20_001))).toMatchObject({ code: 'fund-too-large' })
  })
})

describe('a file made to take long', () => {
  const times = 100_000
  it.each([
    ['rows that never end', workbook('<x:row '.repeat(times))],
    ['cells that never end', workbook('<x:row><x:c><x:v>1'.repeat(times))],
    ['quotes that never end', workbook('<x:c r="'.repeat(times + 1))],
    ['comments that never end', new TextEncoder().encode(`<table>${'<!--'.repeat(times)}`)],
    [
      'cells over the whole table',
      new TextEncoder().encode(`<table>${'<tr><td colspan=9999 rowspan=9999>x'.repeat(times / 4)}`),
    ],
  ])('is done with at once: %s', async (_name, bytes) => {
    const start = performance.now()
    await read(bytes)
    expect(performance.now() - start).toBeLessThan(3000)
  })

  it('is refused when one long text fills every cell', async () => {
    const cells = `<x:row>${'<x:c t="s"><x:v>0</x:v></x:c>'.repeat(90)}</x:row>`.repeat(2000)
    const text = `<sst><si><t>${'x'.repeat(1000)}</t></si></sst>`
    const links =
      '<Relationship Id="rId1" Type="r/worksheet" Target="worksheets/one.xml"/><Relationship Id="rId2" Type="r/sharedStrings" Target="SharedStrings.xml"/>'
    const file = workbook(cells, {
      'xl/sharedStrings.xml': text,
      'xl/_rels/workbook.xml.rels': links,
    })
    expect(await read(file)).toMatchObject({ code: 'import-too-large' })
  })
})

describe('a file that is no list', () => {
  it.each([
    ['an older Excel file', [0xd0, 0xcf, 0x11, 0xe0, 0xa1], /older Excel file/u],
    ['a PDF', [0x25, 0x50, 0x44, 0x46, 0x2d], /PDF/u],
    ['a broken Excel file', [0x50, 0x4b, 0x03, 0x04, 0x01], /cannot be read/u],
    ['a picture', [0x89, 0x50, 0x4e, 0x47, 0x00], /cannot be read/u],
  ])('is refused by name: %s', async (_name, bytes, message) => {
    expect(await read(Uint8Array.from(bytes))).toMatchObject({
      message: expect.stringMatching(message),
      code: 'import-not-text',
    })
  })

  it('is refused when it is a zip of something else', async () => {
    expect(await read(zipOf({ 'photo.txt': 'x' }))).toMatchObject({ code: 'import-not-text' })
  })
})

describe('a web page under the name of an Excel file', () => {
  it('gives the table that fits best', async () => {
    const page = `<html><head><style>td{}</style></head><body><TABLE><tr><td>Client</td></tr></TABLE>
      <table border=1><tr><th>Denumire</th><th>Simbol</th><th>Cantitate</th></tr>
      <tr><td>Banca <b>Transilvania</b></td><td>TLV</td><td>1.200,50&nbsp;</td></tr></table></body></html>`
    expect(await read(page)).toBe('Denumire\tSimbol\tCantitate\nBanca Transilvania\tTLV\t1.200,50')
  })

  it('keeps the columns of cells that cover others', async () => {
    const page = `<table><tr><th>Name</th><th>Symbol</th><th>Quantity</th></tr>
      <tr><td colspan="2">Apple</td><td>10</td></tr>
      <tr><td rowspan=2>Bank</td><td>TLV</td><td>1</td></tr><tr><td>BRD</td><td>2</td></tr></table>`
    expect(await read(page)).toBe('Name\tSymbol\tQuantity\nApple\t\t10\nBank\tTLV\t1\n\tBRD\t2')
  })

  it('joins the tables that are one list, and names the one it read', async () => {
    const cells = (texts: string) =>
      `<tr>${texts
        .split(' ')
        .map((text) => `<td>${text}</td>`)
        .join('')}</tr>`
    const page = `<script>for (i = 0; i<n; i++) {}</script>${'<table><tr><td>Client</td></tr></table>'.repeat(30)}
      <table>${cells('Name Symbol Quantity')}${cells('Apple AAPL 1')}</table>
      <table>${cells('Name Symbol Quantity')}${cells('Bank TLV 2')}</table>`
    expect(await listed(new TextEncoder().encode(page))).toEqual({
      text: 'Name\tSymbol\tQuantity\nApple\tAAPL\t1\nBank\tTLV\t2',
      sheet: { name: 'Table 31', all: expect.arrayContaining(['Table 1', 'Table 31']) },
    })
  })

  it('never makes one figure of two that stand on two lines', async () => {
    const page =
      '<table><tr><td>Name</td><td>Quantity</td></tr><tr><td>Apple<br>Inc</td><td>10<br>150</td></tr></table>'
    expect(await read(page)).toBe('Name\tQuantity\nApple Inc\t10 / 150')
  })

  it('is refused when it is a workbook of Excel 2003', async () => {
    const page =
      '<?xml version="1.0"?>\n<?mso-application progid="Excel.Sheet"?>\n<Workbook><Worksheet/></Workbook>'
    expect(await read(page)).toMatchObject({ message: expect.stringMatching(/older Excel/u) })
  })
})
