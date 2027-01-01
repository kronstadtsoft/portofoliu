/**
 * Texts that reach a page from outside this app: the labels of the shared package and the answers
 * of the ledger. They come as finished sentences, so nothing here can be checked by the compiler;
 * a text that is missing or was reworded there shows in English.
 */
export const ANSWERS = {
  // Holdings
  Stock: 'Acțiune',
  ETF: 'ETF',
  Fund: 'Fond',
  Bond: 'Obligațiune',
  Crypto: 'Cripto',
  'Real estate': 'Imobiliare',
  Other: 'Altele',
  Liability: 'Datorie',
  'Price feed': 'Preț automat',
  Manual: 'Manual',
  'Trading normally': 'Tranzacționare normală',
  'Trading suspended': 'Tranzacționare suspendată',
  Delisted: 'Delistată',
  Broker: 'Broker',
  Bank: 'Bancă',
  Commodity: 'Mărfuri',
  // Transactions
  Purchase: 'Cumpărare',
  Buy: 'Cumpărare',
  Sale: 'Vânzare',
  Sell: 'Vânzare',
  Dividend: 'Dividend',
  Interest: 'Dobândă',
  Fee: 'Comision',
  // Calendar
  Earnings: 'Rezultate',
  'Ex-dividend': 'Ex-dividend',
  AGM: 'AGA',
  Guidance: 'Prognoză',
  Checkpoint: 'Verificare',
  Macro: 'Macro',
  Custom: 'Personalizat',
  // Research
  Watchlist: 'De urmărit',
  Researching: 'În analiză',
  Owned: 'Deținută',
  Passed: 'Respinsă',
  DCF: 'DCF',
  Multiples: 'Multipli',
  NAV: 'Activ net',
  'Annual report': 'Raport anual',
  'Quarterly report': 'Raport trimestrial',
  'DCF model': 'Model DCF',
  News: 'Știri',
  Transcript: 'Transcriere',
  Presentation: 'Prezentare',
  'Point estimate': 'Estimare punctuală',
  'Scenario expected value': 'Valoarea așteptată a scenariilor',
  // Methodology
  Draft: 'Ciornă',
  Current: 'Curent',
  // Alerts
  'Enters the buy zone': 'Intră în zona de cumpărare',
  'Crosses above a price': 'Urcă peste un preț',
  'Crosses below a price': 'Scade sub un preț',
  'Moves more than a % from the previous close':
    'Se mișcă cu peste un % față de închiderea precedentă',
  // Returns
  '1 month': '1 lună',
  '3 months': '3 luni',
  'This year': 'Anul acesta',
  '3 years': '3 ani',
  '5 years': '5 ani',
  'From the start': 'De la început',
  // API plans and keys
  Free: 'Gratuit',
  'Read only': 'Doar citire',
  'Read and write': 'Citire și scriere',

  // Numbers
  'Write a number, such as 1234.56 or 1.234,56.':
    'Scrie un număr, de exemplu 1234,56 sau 1.234,56.',
  'Write the number out in full; 1e5 notation is not read.':
    'Scrie numărul întreg; forma 1e5 nu este citită.',
  'The thousands groups do not look right. Write it as 1234.56 or 1,234.56.':
    'Grupele de mii nu arată bine. Scrie-l ca 1234,56 sau 1.234,56.',
  'Read as {read}: a single comma before three digits groups thousands. For {other}, type it with a point.':
    'Citit ca {read}: o singură virgulă înainte de trei cifre separă miile. Pentru {other}, scrie-l cu punct.',
  'Read as {read}: a single point is a decimal point. For {other}, type it without the point.':
    'Citit ca {read}: un singur punct separă zecimalele. Pentru {other}, scrie-l fără punct.',
  'This could mean {one} or {other}. Type it without a thousands separator so it reads one way only.':
    'Poate însemna {one} sau {other}. Scrie-l fără separator de mii, ca să se citească într-un singur fel.',

  // Passwords
  'At least {least} characters. Leave out your address, your name, common words and runs like 1234.':
    'Cel puțin {least:de} caractere. Fără adresa ta, numele tău, cuvinte obișnuite și șiruri ca 1234.',
  'Use a password of at least {least} characters.':
    'Folosește o parolă de cel puțin {least:de} caractere.',
  'Use a password of at most {most} characters.':
    'Folosește o parolă de cel mult {most:de} caractere.',
  'This password uses too few different characters. Mix in more of them.':
    'Parola are prea puține caractere diferite. Folosește mai multe.',
  'This password is built from words on every list of common passwords. Choose something less predictable.':
    'Parola este formată din cuvinte aflate pe orice listă de parole obișnuite. Alege ceva mai greu de ghicit.',
  'This password is built from your email address. Choose one that has nothing to do with it.':
    'Parola este formată din adresa ta de e-mail. Alege una fără legătură cu ea.',
  'This password is built from your name. Choose one that has nothing to do with it.':
    'Parola este formată din numele tău. Alege una fără legătură cu el.',
  'This password is built from the name Portofoliu. Choose one that has nothing to do with it.':
    'Parola este formată din numele Portofoliu. Alege una fără legătură cu el.',
  'This password is mostly a run or a repeat, such as 1234, abcd, qwerty or a year. Add something less predictable.':
    'Parola este mai ales un șir sau o repetiție, ca 1234, abcd, qwerty sau un an. Adaugă ceva mai greu de ghicit.',
  'Current password is incorrect.': 'Parola actuală nu este corectă.',
  'Too many password attempts in the last minute. Wait a minute, then try again.':
    'Prea multe încercări de parolă în ultimul minut. Așteaptă un minut, apoi încearcă din nou.',
  'Your assistants and API keys were disconnected, but the change did not finish. Sign in again: if the new password is refused, the old one still works.':
    'Asistenții și cheile API au fost deconectate, dar schimbarea nu s-a încheiat. Autentifică-te din nou: dacă parola nouă este refuzată, cea veche funcționează încă.',
  'Your assistants and API keys were disconnected, but the password was changed elsewhere after you entered the current one, so this change was not saved. Sign in with the newer password.':
    'Asistenții și cheile API au fost deconectate, dar parola a fost schimbată în altă parte după ce ai scris-o pe cea actuală, deci schimbarea nu s-a salvat. Autentifică-te cu parola mai nouă.',

  // Signing in and joining
  'Confirm your email address first, using the link in the message we sent when you signed up. A password can be reset only on a confirmed account.':
    'Confirmă întâi adresa de e-mail, cu linkul din mesajul trimis la înscriere. O parolă poate fi resetată doar la un cont confirmat.',
  'Too many sign-in attempts for this address in the last minute. Wait a minute, then try again.':
    'Prea multe încercări pentru această adresă în ultimul minut. Așteaptă un minut, apoi încearcă din nou.',
  'Sign in again with Apple or Google before deleting your membership.':
    'Autentifică-te din nou cu Apple sau Google înainte să îți ștergi contul.',
  'Sign in again with Apple or Google before setting a password.':
    'Autentifică-te din nou cu Apple sau Google înainte să setezi o parolă.',
  'Sign in again with Apple or Google before creating a key.':
    'Autentifică-te din nou cu Apple sau Google înainte să creezi o cheie.',
  'Sign in again with Apple or Google before approving this connection.':
    'Autentifică-te din nou cu Apple sau Google înainte să aprobi conexiunea.',
  'That address is on a reserved domain that can never receive mail, so the confirmation message would go nowhere. Use an address you can actually read.':
    'Adresa este pe un domeniu rezervat, care nu poate primi mesaje. Folosește o adresă pe care o poți citi.',
  'That link has already been used or was never valid.':
    'Linkul a fost deja folosit sau nu a fost niciodată valabil.',
  'That link is older than {hours} hours.': 'Linkul este mai vechi de {hours:de} ore.',
  'That link has already been used or has expired.': 'Linkul a fost deja folosit sau a expirat.',
  'This account is suspended.': 'Contul este suspendat.',
  'Too many requests from this connection. Wait a minute and try again.':
    'Prea multe cereri de pe această conexiune. Așteaptă un minut și încearcă din nou.',
  'You must be logged in to make this request.': 'Trebuie să fii în cont ca să faci asta.',

  // Two-step sign-in
  'Two-step sign-in is already on.': 'Autentificarea în doi pași este deja activă.',
  'Two-step sign-in is not on.': 'Autentificarea în doi pași nu este activă.',
  'That setup was replaced by a newer one. Start again.':
    'Configurarea a fost înlocuită de una mai nouă. Începe din nou.',
  'Type a code from your app, or a recovery code.':
    'Scrie un cod din aplicație sau un cod de recuperare.',
  'This account uses two-step sign-in. Type the six-digit code from your app right after your password.':
    'Contul folosește autentificarea în doi pași. Scrie codul din șase cifre din aplicație imediat după parolă.',
  'That code is not right, or was already used. Wait for the next one in your app, then try again.':
    'Codul nu este corect sau a fost deja folosit. Așteaptă codul următor din aplicație și încearcă din nou.',
  'Too many codes were tried. Wait 15 minutes, then try again.':
    'Au fost încercate prea multe coduri. Așteaptă 15 minute, apoi încearcă din nou.',
  'That took too long. Sign in again.': 'A durat prea mult. Autentifică-te din nou.',

  // Keys, connections and the calendar link
  'That link could not be made. Try again.': 'Linkul nu a putut fi creat. Încearcă din nou.',
  'The link could not be turned off, and still works. Try again.':
    'Linkul nu a putut fi dezactivat și funcționează încă. Încearcă din nou.',
  'That approval could not be verified, or it has expired. Start the connection again.':
    'Aprobarea nu a putut fi verificată sau a expirat. Începe din nou conectarea.',
  'The sign-in that approved this connection has ended, for example because the password was changed. Nothing was connected. Start the connection again from your assistant.':
    'Sesiunea care a aprobat conexiunea s-a încheiat, de exemplu fiindcă parola a fost schimbată. Nimic nu a fost conectat. Începe din nou conectarea din asistent.',
  'That key could not be created. Try again.': 'Cheia nu a putut fi creată. Încearcă din nou.',
  'Give the key a name of at most {most} characters, so you can tell it apart from the others later.':
    'Dă-i cheii un nume de cel mult {most:de} caractere, ca să o deosebești mai târziu de celelalte.',
  'That approval has already been used. An approval works exactly once, and a key was minted the first time. Start the connection again from your MCP client.':
    'Aprobarea a fost deja folosită. Ea funcționează o singură dată, iar cheia a fost creată prima oară. Începe din nou conectarea din clientul MCP.',

  // Imports
  'That account is archived, so it cannot hold open positions. Unarchive it first.':
    'Contul este arhivat, deci nu poate avea dețineri deschise. Dezarhivează-l întâi.',
  'No account with that id exists in this ledger.': 'Contul nu există în acest registru.',
  'Too many imports in a short time. Wait a minute and try again.':
    'Prea multe importuri într-un timp scurt. Așteaptă un minut și încearcă din nou.',
  'Nothing was saved: the rows or the ledger changed after the preview. Preview the import again.':
    'Nu s-a salvat nimic: rândurile sau registrul s-au schimbat după verificare. Verifică din nou lista.',
  'Not saved: this holding changed while the import was running. Import the rows again: it comes back as unchanged if it is already right.':
    'Nesalvat: deținerea s-a schimbat în timpul importului. Importă din nou rândurile: apare ca neschimbată dacă este deja corectă.',
  'This row could not be saved.': 'Rândul nu a putut fi salvat.',
  'Not saved: the import ran out of time. Import the rows again to finish.':
    'Nesalvat: importul nu a mai avut timp. Importă din nou rândurile ca să termini.',
  'This row is not a transaction.': 'Rândul nu este o tranzacție.',

  // Alerts and buy zones
  'The "{rule}" rule needs a number to compare against.':
    'Regula „{rule}” are nevoie de un număr de comparat.',
  'The "{rule}" rule compares a price, so it needs the currency that price is quoted in.':
    'Regula „{rule}” compară un preț, deci are nevoie de moneda în care este exprimat.',
  'A price to cross has to be greater than zero. No quote crosses zero or less, so the alert would never fire.':
    'Pragul trebuie să fie mai mare decât zero. Altfel alerta nu s-ar declanșa niciodată.',
  'A percentage move has to be greater than zero. A threshold of zero or less is met by every quote, including one that did not move at all.':
    'Procentul trebuie să fie mai mare decât zero. Altfel alerta s-ar declanșa la orice preț.',
  'Alerts only watch price-feed holdings. Switch this holding to price-feed with a symbol before activating an alert on it.':
    'Alertele urmăresc doar dețineri cu preț automat. Treci deținerea pe preț automat, cu un simbol, înainte să activezi o alertă.',
  'This holding is closed, so an alert on it cannot fire. Reopen the holding or pause the alert instead.':
    'Deținerea este închisă, deci alerta nu se poate declanșa. Redeschide deținerea sau pune alerta pe pauză.',
  'This holding is marked delisted, so an alert on it cannot fire. Pause the alert or update the holding lifecycle first.':
    'Deținerea este marcată ca delistată, deci alerta nu se poate declanșa. Pune alerta pe pauză sau schimbă întâi starea deținerii.',
  'This holding has no price-feed symbol, so an alert on it cannot fire. Add a symbol before activating this alert.':
    'Deținerea nu are un simbol de preț, deci alerta nu se poate declanșa. Adaugă un simbol înainte să activezi alerta.',
  'This note has no buy zone, so "enters-buy-zone" can never fire against it. Give the note a buy zone with at least one edge before pointing this alert at it.':
    'Nota nu are zonă de cumpărare, deci alerta nu s-ar declanșa niciodată. Scrie întâi o zonă cu cel puțin o limită.',
  'This research note has no quote symbol, so an alert on it cannot fire. Set a quote symbol on the note before activating this alert.':
    'Nota nu are simbol, deci alerta nu se poate declanșa. Scrie un simbol în notă înainte să activezi alerta.',
  'A buy zone needs a currency — a price range without one cannot be compared with a quote.':
    'Zona de cumpărare are nevoie de o monedă: fără ea nu poate fi comparată cu un preț.',
  'The low edge of the buy zone must not sit above the high edge.':
    'Limita de jos a zonei nu poate fi peste cea de sus.',

  // Holdings and accounts
  'You already have a tag called "{name}".': 'Ai deja o etichetă numită „{name}”.',
  '{field} is set but currency is empty — an amount without a currency cannot be converted or totalled.':
    'Suma este scrisă, dar moneda lipsește: fără ea nu poate fi convertită sau adunată.',
  'This {what} is too long to save: it may take up at most {limit} KB. Split it into several documents or trim it.':
    'Textul este prea lung: poate avea cel mult {limit} KB. Împarte-l în mai multe documente sau scurtează-l.',
  'That account is archived, and an archived account holds no open holdings. Unarchive the account first, or set the holding to Held directly.':
    'Contul este arhivat, iar un cont arhivat nu are dețineri deschise. Dezarhivează întâi contul sau alege Deținut direct.',
  'This holding is in an archived account. Unarchive the account first, then reopen the holding. Unarchiving reopens nothing by itself.':
    'Deținerea este într-un cont arhivat. Dezarhivează întâi contul, apoi redeschide deținerea. Dezarhivarea nu redeschide nimic singură.',
  'A cost basis cannot be negative — it is the total amount paid, not a signed adjustment. {rest}':
    'Costul nu poate fi negativ: este totalul plătit, nu o ajustare.',
  'Nothing prices a debt, so a liability is valued by hand. Set valuation to manual and record the outstanding balance as a positive manual value.':
    'O datorie nu are preț, deci este evaluată manual. Alege Evaluat manual și scrie soldul rămas ca număr pozitiv.',
  'A price-feed symbol is 1 to 24 letters, digits and . = ^ _ - only, as in AAPL, ASML.AS or GC=F.':
    'Un simbol are între 1 și 24 de litere, cifre și semnele . = ^ _ -, ca AAPL, ASML.AS sau GC=F.',
  'Too many new symbol checks in a short time. Please wait a minute and try again.':
    'Prea multe simboluri noi verificate într-un timp scurt. Așteaptă un minut și încearcă din nou.',
  'No price source recognises the symbol {symbol}. {rest}':
    'Nicio sursă de prețuri nu recunoaște simbolul {symbol}. Verifică scrierea și terminația bursei, de exemplu AAPL, ASML.AS, TLV.RO sau GC=F.',
  'The symbol {symbol} is priced in a currency this portfolio does not support yet. {rest}':
    'Simbolul {symbol} are prețul într-o monedă pe care Portofoliu nu o acceptă încă.',
  'A price-feed holding needs a symbol.': 'O deținere cu preț automat are nevoie de un simbol.',
  'A manually valued holding needs an amount.': 'O deținere evaluată manual are nevoie de o sumă.',
  'A manually valued holding needs a currency.':
    'O deținere evaluată manual are nevoie de o monedă.',
  'That day is not on the calendar. Pick the day the holding closed.':
    'Ziua aceea nu există în calendar. Alege ziua în care s-a închis deținerea.',
  'That day has not come yet. Pick the day the holding closed.':
    'Ziua aceea nu a venit încă. Alege ziua în care s-a închis deținerea.',

  // Limits
  'You have reached the limit of {count} {noun} in your ledger. {rest}':
    'Ai ajuns la limita registrului: {count:de} {noun}. Șterge ce nu îți mai trebuie sau scrie-ne pentru o limită mai mare.',
  'You are already pricing {count} research notes, which is as many as one ledger can watch. {rest}':
    'Ai deja prețuri la {count:de} note de cercetare, cât poate urmări un registru. Șterge simbolul uneia pe care nu o mai urmărești.',
  'That file reports a size that cannot be right. Upload it again.':
    'Mărimea fișierului nu poate fi corectă. Încarcă-l din nou.',
  'That file is larger than {size}, which is the most one upload can be.':
    'Fișierul este mai mare de {size}, cât poate avea o încărcare.',
  'Your documents already take up close to {size}, which is all the space your ledger has. {rest}':
    'Documentele tale ocupă deja aproape {size}, tot spațiul registrului. Șterge ce nu îți mai trebuie.',
  documents: 'documente',
  'checklist templates': 'șabloane de verificare',
  'calendar entries': 'evenimente',
  'open holdings': 'dețineri deschise',
  'policy documents': 'documente de metodologie',
  'research notes': 'note de cercetare',
  'research notes not marked passed': 'note de cercetare active',
  tags: 'etichete',

  // Saving and deleting
  'This was saved somewhere else after you opened it, so your changes were not saved.':
    'Înregistrarea a fost salvată în altă parte după ce ai deschis-o, deci modificările tale nu s-au salvat.',
  'Your membership was not deleted: the deletion could not be recorded. Nothing was removed. Try again in a few minutes.':
    'Contul nu a fost șters: ștergerea nu a putut fi înregistrată. Nimic nu a fost eliminat. Încearcă din nou peste câteva minute.',
  'Not deleted: something attached to it could not be removed. Try again in a moment.':
    'Neștears: ceva atașat nu a putut fi eliminat. Încearcă din nou peste câteva momente.',

  // Transactions
  'That day is not on the calendar. Pick the day it happened.':
    'Ziua aceea nu există în calendar. Alege ziua în care a avut loc.',
  'That day has not come yet. Record it once it has happened.':
    'Ziua aceea nu a venit încă. Înregistreaz-o după ce are loc.',
  'Enter the amount, greater than zero.': 'Scrie suma, mai mare decât zero.',
  'The amount cannot be below zero.': 'Suma nu poate fi sub zero.',
  'No holding with that id exists in this ledger.': 'Deținerea nu există în acest registru.',
  'A debt has no transactions. Change its balance on the holding instead.':
    'O datorie nu are tranzacții. Modifică soldul ei din deținere.',
  'This holding is closed, so a trade cannot change it. Reopen it first, or record the trade as one the holding already includes.':
    'Deținerea este închisă, deci o tranzacție nu o poate modifica. Redeschide-o sau bifează că deținerea o include deja.',
  'That is more units than the holding has. Correct the quantity, or record the sale as one the holding already includes.':
    'Sunt mai multe unități decât ai în deținere. Corectează cantitatea sau bifează că deținerea include deja vânzarea.',
  'The symbol of this holding has split. Answer the split on the Holdings page first, so that the quantity counts new units. Then record the trade.':
    'Acțiunea acestei dețineri s-a divizat. Răspunde întâi la divizare, în Dețineri, apoi înregistrează tranzacția.',
  'Not saved: the holding changed while the trade was being recorded. Record it again.':
    'Nesalvat: deținerea s-a schimbat în timp ce înregistrai tranzacția. Înregistreaz-o din nou.',
  'The cost of this holding is in {currency}, and no exchange rate is stored for that day. Enter the amount in {same}, or record the purchase as one the holding already includes.':
    'Costul acestei dețineri este în {currency} și nu avem cursul valutar din acea zi. Scrie suma în {same} sau bifează că deținerea include deja cumpărarea.',

  // Settings
  'Use a time zone name from the list, spelled as listed, such as Europe/Bucharest or UTC. An offset such as +02:00 is not a time zone.':
    'Folosește un fus orar din listă, de exemplu Europe/Bucharest sau UTC. O diferență ca +02:00 nu este un fus orar.',
  'Give each category a share above zero, and make the shares add up to 100%.':
    'Dă fiecărei categorii o pondere peste zero și adu ponderile la 100%.',
} as const satisfies Readonly<Record<string, string>>
