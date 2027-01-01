import { describe, expect, it } from 'vitest'
import { fitsFundFile, readFundFile } from '../src/index'

const read = (...lines: readonly string[]) => readFundFile(lines.join('\n'))

describe('readFundFile', () => {
  it('adds up a list with a title above it and words below it', () => {
    expect(
      read(
        'Fund Holdings as of,"24/Dec/2026"',
        ' ',
        'Ticker,Name,Sector,Asset Class,Market Value,Weight (%),Location,Exchange',
        '"NVDA","NVIDIA CORP","Information Technology","Equity","5,100,000.00","5.10","United States","NASDAQ"',
        '"AAPL","APPLE INC","Information Technology","Equity","4,900,000.00","4.90","United States","NASDAQ"',
        '"ASML","ASML HOLDING NV","Information Technology","Equity","1,000,000.00","1.00","Netherlands","Euronext"',
        '"JPM","JPMORGAN CHASE","Financials","Equity","1,300,000.00","1.30","United States","NYSE"',
        '"USD","USD CASH","Cash and/or Derivatives","Cash","300,000.00","0.30","United States","-"',
        '"EUR","EUR/USD","Cash and/or Derivatives","FX","-300,000.00","-0.30","European Union","-"',
        '',
        '"The content of this file is owned by the fund house, and it may be out of date."',
      ),
    ).toEqual({
      ok: true,
      count: 4,
      share: 12.3,
      sectors: { technology: 11, financials: 1.3 },
      countries: { US: 11.3, NL: 1 },
      contents: [
        { name: 'NVIDIA CORP', weight: 5.1, ticker: 'NVDA' },
        { name: 'APPLE INC', weight: 4.9, ticker: 'AAPL' },
        { name: 'JPMORGAN CHASE', weight: 1.3, ticker: 'JPM' },
        { name: 'ASML HOLDING NV', weight: 1, ticker: 'ASML' },
      ],
      unknown: [],
    })
  })

  it('takes fractions of one, percent signs and decimal commas', () => {
    const shares = { ok: true, sectors: { energy: 60, utilities: 40 }, countries: { RO: 100 } }

    expect(
      read(
        'Name\tISIN\tCountry\tIndustry Classification\tWeighting',
        'Petrom\tROSNPPACNOR9\tRomania\tEnergy\t0.6',
        'Electrica\tROELECACNOR5\tRomania\tUtilities\t0.4',
        '\t\t\t\t1',
      ),
    ).toMatchObject(shares)
    expect(
      read(
        'Name\tCountry\tSector\tWeight',
        'Petrom\tRomania\tEnergy\t=60%',
        'Electrica\tRomania\tUtilities\t=40%',
      ),
    ).toMatchObject(shares)
    expect(
      read(
        'Denumire;Țara;Sector;Pondere (%)',
        'Petrom;România;Energie;60,000',
        'Electrica;România;Utilități;40,000',
      ),
    ).toMatchObject(shares)
  })

  it('names what it does not know, the heaviest first, and reads a list without sectors', () => {
    expect(
      read(
        'Issuer Name,% of net assets,Country',
        'One,30,Freedonia',
        'Two,20,Japan',
        'Three,45,Sylvania',
        'Four,1,-',
        'Five,2,N.A.',
      ),
    ).toMatchObject({
      ok: true,
      count: 3,
      share: 95,
      sectors: null,
      countries: { JP: 20 },
      unknown: ['Sylvania', 'Freedonia'],
    })
  })

  it('refuses a list of another kind and weights that are more than a fund', () => {
    expect(read('Symbol,Quantity,Price', 'A,1,2', 'B,3,4')).toEqual({
      ok: false,
      reason: 'headings',
    })
    expect(read('Name,Sector,Weight')).toEqual({ ok: false, reason: 'rows' })
    expect(read('Name,Sector,Weight', 'A,Energy,80', 'B,Energy,70')).toEqual({
      ok: false,
      reason: 'weights',
    })
    expect(read('Name,Sector,Weight', 'A,Energy,', 'B,Energy,-')).toEqual({
      ok: false,
      reason: 'weights',
    })
  })

  it('takes the unit from every line, and refuses when it stays in doubt', () => {
    const hedged = [
      'Name\tCountry\tType of Security\tIndustry Classification\tWeighting',
      'A\tUnited States\tEquity\tEnergy\t0.6',
      'B\tJapan\tEquity\tUtilities\t0.39',
      'EUR/USD\t-\tFX Forward\tunknown\t0.98',
      'Total\t-\t-\t-\t1',
    ]
    expect(read(...hedged)).toMatchObject({ count: 2, countries: { US: 60, JP: 39 } })
    // Nearly all of this one is in another fund.
    const feeder = ['Name,Weight,Sector', 'A,0.9,Energy', 'Master fund,99.1,-']
    expect(read(...feeder)).toMatchObject({ count: 1, sectors: { energy: 0.9 } })
    expect(read('Name,Weight (%),Sector', 'A,0.6,Energy', 'B,0.4,Energy')).toMatchObject({
      reason: 'weights',
    })
    expect(read('Name,Weight,Sector', 'A,1.6,Energy', 'B,0.4,Energy')).toMatchObject({
      reason: 'weights',
    })
  })

  it('tells cash by its name when the list has no asset classes', () => {
    expect(
      read(
        'Name,Weight,Country',
        'FORWARD AIR CORP,60,United States',
        'CASH CONVERTERS,35,Australia',
        'USD CASH,3,United States',
        'JPY/USD FORWARD,2,Japan',
      ),
    ).toMatchObject({ count: 2, countries: { US: 60, AU: 35 } })
  })

  it('keeps one country within the whole, and refuses names it does not know', () => {
    const third = ',33.34,United States'
    expect(read('Name,Weight,Country', `A${third}`, `B${third}`, `C${third}`)).toMatchObject({
      countries: { US: 100 },
    })
    expect(read('Code,Weight,Country', 'A,60,Welt', 'B,40,Erde')).toEqual({
      ok: false,
      reason: 'names',
    })
  })

  it('leaves deposits, currencies and derivatives out, in Romanian too', () => {
    expect(
      read(
        'Denumire;Tip activ;Țara;Sector;Pondere în activul net (%)',
        'Petrom;Acțiuni;România;Energie;75,00',
        'Depozite bancare;Depozite;România;-;20,00',
        'Conturi curente;Disponibilități;România;-;5,00',
      ),
    ).toMatchObject({ count: 1, share: 75, countries: { RO: 75 } })
    expect(
      read(
        'Name,Asset class,Weight,Country',
        'A,EQUITY,90,Japan',
        'B,CASH_ACCOUNT,5,France',
        'C,Time Deposits,5,France',
      ),
    ).toMatchObject({ countries: { JP: 90 } })
    expect(
      read(
        'Security Name,Percent of Fund,Trade Country Name,Sector Classification',
        'FAMILY DOLLAR,40,United States,Consumer Staples',
        'SAP SE,50,Germany,Information Technology',
        'U.S. DOLLAR,4,United States,Unassigned',
        'EUR,3,Germany,Unassigned',
        'S&P500 EMINI FUT MAR26,3,United States,Unassigned',
      ),
    ).toMatchObject({ countries: { US: 40, DE: 50 }, unknown: [] })
  })

  it('does not take the classes of bonds for sectors, nor a fund for a company', () => {
    expect(
      read(
        'Name,Sector,Asset Class,Weight (%),Location',
        'APPLE,Industrial,Fixed Income,50,United States',
        'PFIZER,Consumer Non-Cyclical,Fixed Income,20,United States',
        'EON,Utility,Fixed Income,30,Germany',
      ),
    ).toMatchObject({
      sectors: { utilities: 30 },
      unknown: ['Industrial', 'Consumer Non-Cyclical'],
    })
    expect(
      read('Name,Asset Class,Weight,Location', 'World,ETF,99,Ireland', 'Bank,Equity,1,Romania'),
    ).toMatchObject({ countries: { RO: 1 }, unknown: ['ETF'] })
  })

  it('refuses a list with weights it cannot read, and takes the short way to write them', () => {
    const heading = 'Name,Sector,Weight,Country'
    expect(
      read(heading, 'Shell,Energy,60,Japan', 'Amazon.com, Inc.,Consumer Cyclical,25,Japan'),
    ).toEqual({ ok: false, reason: 'lines' })
    expect(read(heading, 'A,Energy,60*,Japan', 'B,Energy,40,Japan')).toMatchObject({
      reason: 'lines',
    })
    expect(
      read(heading, 'A,Energy,0.95,Japan', 'B,Energy,5E-02,Japan', 'C,Energy,<0.01,Japan'),
    ).toMatchObject({ count: 2, countries: { JP: 100 } })
  })

  it('does not take a small part beside a swap for a fraction', () => {
    expect(
      read('Name,Asset Class,Sector,Weight', 'A,Equity,Energy,0.8', 'B,Swap,-,99.2'),
    ).toMatchObject({ sectors: { energy: 0.8 }, share: 0.8 })
  })

  it('refuses decimal commas between commas', () => {
    expect(read('Name,Sector,Weight', 'A,Energy,55,32', 'B,Energy,44,68')).toMatchObject({
      reason: 'weights',
    })
  })

  it('tells the sheet with the list from the others', () => {
    expect(fitsFundFile('Fund\tCurrency\nWorld\tEUR')).toBe(0)
    expect(fitsFundFile('Name\tSector\tWeight\nA\tEnergy\t4')).toBeCloseTo(3, 3)
  })
})
