/**
 * What this project itself wrote into a ledger: the starter checklists and methodology every
 * member begins with, and the sample portfolio. A text a member changed no longer matches, and
 * stays as the member wrote it.
 */
export const WRITTEN = {
  // Starter checklists
  'Quality compounder': 'Afacere de calitate',
  'What a business has to demonstrate before it is worth owning at any price. Tick what it shows, and put the evidence in the note.':
    'Ce trebuie să arate o afacere înainte să merite deținută, la orice preț. Bifează ce arată și pune dovezile în notă.',
  'Durable moat': 'Avantaj competitiv durabil',
  'High ROIC': 'ROIC ridicat',
  'Balance sheet strength': 'Bilanț solid',
  'Honest, able management': 'Conducere onestă și capabilă',
  'Predictable earnings': 'Profituri previzibile',
  'Pricing power': 'Putere de a stabili prețuri',
  'Reinvestment runway': 'Loc pentru reinvestire',
  'Insider alignment': 'Conducerea are aceleași interese',
  'Downside-first': 'Întâi riscurile',
  'The same reading, from the other end: what has to go wrong, and whether the position survives it.':
    'Aceeași lectură, din celălalt capăt: ce trebuie să meargă prost și dacă poziția rezistă.',
  'Survivable balance sheet': 'Bilanț care rezistă la greu',
  'Earnings predictability': 'Previzibilitatea profiturilor',
  'What must go wrong to lose 50%?': 'Ce trebuie să meargă prost ca să pierzi 50%?',
  'Is a forced seller present?': 'Există un vânzător forțat?',
  'Exit or catalyst path': 'Cale de ieșire sau catalizator',

  // Starter methodology
  'Investment methodology': 'Metodologie de investiții',
  Purpose: 'Scop',
  'What this document is for, and what you promise to do with it. Write the sentence you would want to read back to yourself in a panic.':
    'La ce folosește documentul și ce îți promiți să faci cu el. Scrie propoziția pe care ai vrea să o recitești într-un moment de panică.',
  Principles: 'Principii',
  'The handful of beliefs every decision has to answer to. Few enough to remember without looking.':
    'Cele câteva convingeri de care trebuie să țină fiecare decizie. Destul de puține ca să le știi pe de rost.',
  'Circle of competence': 'Cercul de competență',
  'The businesses you understand well enough to value, and the ones you have decided to leave alone. Name both.':
    'Afacerile pe care le înțelegi destul de bine ca să le evaluezi și cele de care ai hotărât să nu te atingi. Numește-le pe amândouă.',
  'Valuation rules': 'Reguli de evaluare',
  'How you arrive at a number: which method for which kind of business, which assumptions you refuse to make, and what margin of safety you require.':
    'Cum ajungi la o cifră: ce metodă pentru ce fel de afacere, ce ipoteze refuzi să faci și ce marjă de siguranță ceri.',
  'Position sizing': 'Mărimea pozițiilor',
  'How much of the portfolio one idea may take, what raises that ceiling and what lowers it, and the size you never exceed whatever the conviction.':
    'Cât din portofoliu poate ocupa o idee, ce ridică și ce coboară acest plafon și mărimea pe care nu o depășești niciodată, oricât de convins ai fi.',
  'Sell rules': 'Reguli de vânzare',
  'What makes you sell: thesis broken, price beyond value, a better use of the money. Decide it now, not while the position is moving.':
    'Ce te face să vinzi: teza nu mai stă în picioare, prețul a depășit valoarea, banii au o folosire mai bună. Hotărăște acum, nu cât timp poziția se mișcă.',
  'Review cadence': 'Ritmul revizuirilor',
  'How often you reread this document and the notes behind each position, and what you do when the record and the practice disagree.':
    'Cât de des recitești documentul și notele din spatele fiecărei poziții și ce faci când ce ai scris și ce faci nu se potrivesc.',

  // Suggested scenarios
  Bear: 'Pesimist',
  Base: 'De bază',
  Bull: 'Optimist',
} as const satisfies Readonly<Record<string, string>>

export const SAMPLE = {
  'I can explain how it makes money': 'Pot explica cum face bani',
  'It earned a profit in each of the last five years':
    'A avut profit în fiecare din ultimii cinci ani',
  'Its debt is below three years of profit': 'Datoria este sub profitul pe trei ani',
  'Managers own shares they bought themselves': 'Conducerea are acțiuni cumpărate din banii ei',
  'World Index Fund': 'Fond pe indicele mondial',
  'Bought in two parts.': 'Cumpărată în două tranșe.',
  'Government bond 2031': 'Titlu de stat 2031',
  'Gold coins': 'Monede de aur',
  Savings: 'Economii',
  Apartment: 'Apartament',
  Mortgage: 'Credit ipotecar',
  'Long-term portfolio': 'Portofoliu pe termen lung',
  'Example Broker': 'Broker de exemplu',
  'Everyday bank': 'Banca de zi cu zi',
  'Example Bank': 'Bancă de exemplu',
  Home: 'Acasă',
  Infrastructure: 'Infrastructură',
  Consumer: 'Consum',
  'I buy businesses I can explain, at a price that leaves room for me to be wrong.':
    'Cumpăr afaceri pe care le pot explica, la un preț care îmi lasă loc să greșesc.',
  'Before I buy, I write a note with a value per share and wait for a price at least a quarter below it.':
    'Înainte să cumpăr, scriu o notă cu o valoare pe acțiune și aștept un preț cu cel puțin un sfert mai mic.',
  'No single company is more than a tenth of what I own. Most of the money sits in one broad fund.':
    'Nicio companie nu depășește o zecime din ce dețin. Cei mai mulți bani sunt într-un singur fond larg.',
  'I sell when the reason I bought is gone, not when the price falls.':
    'Vând când dispare motivul pentru care am cumpărat, nu când scade prețul.',
  'No single company is more than a fifth of what I own.':
    'Nicio companie nu depășește o cincime din ce dețin.',
  'An invented company that runs freight trains between ports and factories.':
    'O companie inventată, cu trenuri de marfă între porturi și fabrici.',
  'The tracks are already built, so each extra train adds more profit than cost.':
    'Șinele sunt deja construite, deci fiecare tren în plus aduce mai mult profit decât cost.',
  'More freight moves from roads to rail.': 'Mai multă marfă trece de pe șosele pe calea ferată.',
  'A long strike, or a recession that empties the trains.':
    'O grevă lungă sau o recesiune care golește trenurile.',
  'At least a quarter below the value per share.': 'Cu cel puțin un sfert sub valoarea pe acțiune.',
  'Freight falls by a tenth': 'Marfa scade cu o zecime',
  'A second port opens': 'Se deschide al doilea port',
  'Half-year report read. Volumes are up and debt is lower.':
    'Am citit raportul semestrial. Volumele au crescut, iar datoria a scăzut.',
  'An invented company that sells planning software to ports.':
    'O companie inventată, care vinde porturilor programe de planificare.',
  'Customers rarely leave, because the software runs their day.':
    'Clienții pleacă rar, fiindcă programul le conduce ziua.',
  'An invented maker of bread and dairy.': 'Un producător inventat de pâine și lactate.',
  'First estimate.': 'Prima estimare.',
  'Two more customers signed long contracts.': 'Încă doi clienți au semnat contracte lungi.',
  'Debt fell faster than expected.': 'Datoria a scăzut mai repede decât mă așteptam.',
  'Read the Northwind Rail half-year report': 'De citit raportul semestrial Northwind Rail',
  'Northwind Rail annual results': 'Rezultatele anuale Northwind Rail',
  'Compare freight volumes with the half-year report.':
    'De comparat volumele de marfă cu raportul semestrial.',
  'Update the apartment value': 'De actualizat valoarea apartamentului',
  'Meadow Foods shareholder meeting': 'Adunarea acționarilor Meadow Foods',
} as const satisfies Readonly<Record<string, string>>
