import { describe, expect, it } from 'vitest'
import {
  guessColumns,
  guessDayOrder,
  guessDecimalMark,
  guessSigns,
  guessTradeColumns,
  guessTradeMark,
  importRowFrom,
  readImportTable,
  readTradeTable,
  tradeRowFrom,
} from '../src'

const trades = (...lines: readonly string[]) => {
  const table = readTradeTable(lines.join('\n'))
  const columns = guessTradeColumns(table)
  const decimalMark = guessTradeMark(table, columns)
  const reading = {
    columns,
    decimalMark,
    signs: guessSigns(table, columns, decimalMark),
    dayOrder: guessDayOrder(table, columns),
    currency: 'EUR' as const,
  }
  return table.rows.map((row) => tradeRowFrom(row, table.headers, reading))
}

const positions = (...lines: readonly string[]) => {
  const table = readImportTable(lines.join('\n'))
  const columns = guessColumns(table.headers)
  const reading = {
    columns,
    decimalMark: guessDecimalMark(table, columns),
    currency: 'EUR' as const,
  }
  return table.rows.map((row) => importRowFrom(row, table.headers, reading))
}

const BOUGHT = { type: 'buy', day: '2025-02-14', quantity: 5, amount: 643.5, currency: 'EUR' }

const SOLD = { type: 'sell', day: '2025-03-03', quantity: 2, amount: 259, currency: 'EUR' }

const ROWS = [
  '14-02-2025,09:04,VWCE,IE00BK5BQT80,XET,XETA,5,"128,50",EUR,"-642,50",EUR,"-642,50",EUR,,"-1,00",EUR,"-643,50",EUR',
  '03-03-2025,09:04,VWCE,IE00BK5BQT80,XET,XETA,-2,"130,00",EUR,"260,00",EUR,"260,00",EUR,,"-1,00",EUR,"259,00",EUR',
]

describe('a history of trades in another language', () => {
  it.each([
    [
      'German',
      'Datum,Uhrzeit,Produkt,ISIN,Referenzbörse,Ausführungsort,Anzahl,Kurs,,Wert in Lokalwährung,,Wert,,Wechselkurs,Transaktionsgebühren,,Gesamt,',
    ],
    [
      'French',
      "Date,Heure,Produit,Code ISIN,Bourse,Lieu d'exécution,Quantité,Cours,,Montant devise locale,,Montant,,Taux de change,Frais de courtage,,Montant total,",
    ],
    [
      'Dutch',
      'Datum,Tijd,Product,ISIN,Beurs,Uitvoeringsplaats,Aantal,Koers,,Lokale waarde,,Waarde,,Wisselkoers,Transactiekosten en/of,,Totaal,',
    ],
    [
      'Italian',
      'Data,Ora,Prodotto,ISIN,Borsa di,Borsa,Quantità,Quotazione,,Valore locale,,Valore,,Tasso di cambio,Costi di transazione,,Totale,',
    ],
    [
      'Spanish',
      'Fecha,Hora,Producto,ISIN,Bolsa de,Centro de,Número,Precio,,Valor local,,Valor,,Tipo de,Costes de transacción,,Total,',
    ],
  ])('reads one without a column of types in %s', (_language, head) => {
    expect(trades(head, ...ROWS)).toEqual([
      { name: 'VWCE', symbol: '', isin: 'IE00BK5BQT80', time: '09:04:00', read: BOUGHT },
      { name: 'VWCE', symbol: '', isin: 'IE00BK5BQT80', time: '09:04:00', read: SOLD },
    ])
  })

  it.each([
    [
      'Buchungstag;Valuta;Typ;Bezeichnung;ISIN;Stück;Kurs;Betrag;Gebühr;Währung',
      ['Kauf', 'Verkauf', 'Dividende', 'Zinsen', 'Quellensteuer', 'Storno Kauf'],
    ],
    [
      'Date opération;Date valeur;Opération;Libellé;ISIN;Quantité;Cours;Montant net;Frais;Devise',
      ['Achat', 'Vente', 'Dividende', 'Intérêts', 'Frais de tenue', 'Achat annulé'],
    ],
    [
      'Transactiedatum;Valutadatum;Soort;Naam;ISIN;Aantal;Koers;Bedrag;Kosten;Munt',
      ['Koop', 'Verkoop', 'Dividend', 'Rente', 'Dividendbelasting', 'Koop geannuleerd'],
    ],
    [
      'Data operazione;Data valuta;Operazione;Titolo;ISIN;Quantità;Prezzo;Importo;Commissioni;Divisa',
      ['Acquisto', 'Vendita', 'Dividendo', 'Interessi', 'Ritenuta fiscale', 'Acquisto annullato'],
    ],
    [
      'Fecha operación;Fecha valor;Operación;Valor;ISIN;Títulos;Precio;Importe neto;Comisión;Divisa',
      ['Compra', 'Venta', 'Dividendo', 'Intereses', 'Retención', 'Compra anulada'],
    ],
  ])('tells what each row is under %s', (head, types) => {
    const read = trades(
      head,
      ...types.map(
        (type) => `14.02.2025;16.02.2025;${type};Apple;US0378331005;5;128,50;643,50;0,00;USD`,
      ),
    )
    const of = { day: '2025-02-14', amount: 643.5, currency: 'USD' }
    expect(read.map((row) => row.read)).toEqual([
      { ...of, type: 'buy', quantity: 5 },
      { ...of, type: 'sell', quantity: 5 },
      { ...of, type: 'dividend', quantity: null },
      { ...of, type: 'interest', quantity: null },
      { ...of, type: 'fee', quantity: null },
      'type',
    ])
    expect(read[0]).toMatchObject({ name: 'Apple', isin: 'US0378331005' })
  })

  it.each([
    ['3. März 2025', '2025-03-03'],
    ['3 juin 2025', '2025-06-03'],
    ['3 juil. 2025', '2025-07-03'],
    ['3 mrt 2025', '2025-03-03'],
    ['3 ott 2025', '2025-10-03'],
    ['3 ene 2025', '2025-01-03'],
  ])('reads the date %s', (date, day) => {
    expect(trades('Datum;Typ;Stück;Betrag', `${date};Kauf;1;10`)[0]?.read).toMatchObject({ day })
  })
})

describe('a list of holdings in another language', () => {
  it.each([
    ['Bezeichnung;ISIN;Gattung;Stück;Einstandskurs;Kurswert;Währung', 'Aktie'],
    ["Valeur;Code ISIN;Classe d'actifs;Quantité;PRU;Valorisation;Devise", 'Actions'],
    ['Naam;ISIN;Soort;Aantal;Gemiddelde koers;Waarde;Munt', 'Aandelen'],
    [
      'Titolo;Codice ISIN;Tipo strumento;Quantità;Prezzo medio di carico;Controvalore;Valuta',
      'Azioni',
    ],
    ['Valor;ISIN;Tipo de activo;Títulos;Precio medio;Valor de mercado;Divisa', 'Acciones'],
  ])('reads %s', (head, kind) => {
    expect(positions(head, `Apple;US0378331005;${kind};1.200,5;128,50;154264,25;USD`)).toEqual([
      {
        name: 'Apple',
        symbol: '',
        kind: 'stock',
        quantity: 1200.5,
        costBasis: { amount: 154_264.25, currency: 'USD' },
        manualValue: { amount: 154_264.25, currency: 'USD' },
      },
    ])
  })

  it('does not take the number of an order for a quantity', () => {
    expect(guessColumns(['Numero ordine', 'Titolo', 'Valore in EUR'])).toEqual({
      name: 1,
      value: 2,
    })
  })
})
