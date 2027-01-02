/**
 * The texts of the site in Romanian. The English text is the key, so a text that is new or
 * reworded does not compile until it has its translation here. They are in the order of the files
 * that use them; one used in more places is under the first.
 */
export const RO = {
  // components/account-form.tsx
  Name: 'Nume',
  Type: 'Tip',
  Currency: 'Monedă',
  'What the account itself is denominated in.': 'Moneda în care este ținut contul.',
  Institution: 'Instituție',
  Optional: 'Opțional',
  Notes: 'Notițe',

  // components/alert-inbox.tsx
  'Manage the alert': 'Gestionează alerta',
  Acknowledge: 'Confirmă',
  Alerts: 'Alerte',
  'and {more} more': 'și încă {more}',

  // components/alert-ui.tsx
  'Alerts it already sent stay in the inbox; they just lose their link to this rule.':
    'Alertele trimise deja rămân în listă; își pierd doar legătura cu această regulă.',
  'Nothing is watched on this {noun} yet. An alert reads the latest price and fires when the price arrives from the other side of the line. It then does not fire again for its cooldown, and a crossing that lands inside that window goes unreported.':
    'Nimic nu este urmărit încă pentru această {noun}. O alertă citește ultimul preț și se declanșează când prețul trece de prag venind din cealaltă parte. Apoi nu se mai declanșează în perioada de pauză, iar o trecere din acel interval nu este semnalată.',
  ' · paused': ' · în pauză',
  Resume: 'Reia',
  Pause: 'Pauză',
  Delete: 'Șterge',
  'Yes, delete this alert': 'Da, șterge alerta',
  'Alert me when it enters the buy zone': 'Anunță-mă când intră în zona de cumpărare',
  'Add an alert rule': 'Adaugă o alertă',
  Rule: 'Regulă',
  Threshold: 'Prag',
  'Cooldown, hours': 'Pauză între alerte, ore',
  'Add rule': 'Adaugă regula',

  // components/amounts.tsx
  'amount hidden': 'sumă ascunsă',
  'Show amounts': 'Arată sumele',
  'Hide amounts': 'Ascunde sumele',

  // components/auth-layout.tsx
  'The quiet ledger of{br}everything you own.': 'Registrul liniștit al{br}averii tale.',
  'Net worth across brokers, currencies and continents. Research with a margin of safety.':
    'Averea netă din toate conturile, monedele și țările. Cercetare cu marjă de siguranță.',
  'That request was refused': 'Cererea a fost refuzată',
  'It did not come from this site.': 'Nu a venit de pe acest site.',
  'A sign-in or password form only works when it is submitted from a page on this site. Open the page again and retry from there.':
    'Un formular de autentificare sau de parolă merge doar când este trimis de pe o pagină a acestui site. Deschide din nou pagina și încearcă de acolo.',
  'Back to sign in': 'Înapoi la autentificare',
  'This is on us': 'E vina noastră',
  'The sign-in service did not answer.': 'Serviciul de autentificare nu a răspuns.',
  'Nothing was changed and nothing was sent. Try again in a moment; if it keeps happening, it is on our side, not yours.':
    'Nimic nu s-a schimbat și nimic nu a fost trimis. Încearcă din nou peste câteva momente; dacă se repetă, problema este la noi, nu la tine.',

  // components/bars.tsx
  '{span}Latest price {money}': '{span}Ultimul preț {money}',
  'up to {money}': 'până la {money}',
  'from {money}': 'de la {money}',
  '{money} to {money2}': '{money} – {money2}',
  '{span}Buy zone {zoneEdges}': '{span}Zona de cumpărare {zoneEdges}',

  // components/buy-zone-ui.tsx
  'The zone is compared against the latest price only when both are in the same currency.':
    'Zona este comparată cu ultimul preț doar când ambele sunt în aceeași monedă.',
  'Derived from the expected value of {money} per share.':
    'Calculată din valoarea așteptată de {money} pe acțiune.',
  'Derived from a value of {money} per share.': 'Calculată dintr-o valoare de {money} pe acțiune.',
  'Zone low': 'Limita de jos a zonei',
  'Zone high': 'Limita de sus a zonei',
  'Why this range': 'De ce acest interval',
  'In the zone': 'În zonă',
  'The valuation has moved since this zone was written.':
    'Evaluarea s-a schimbat de când a fost scrisă zona.',
  'The valuation has moved since this zone was written. The buy zone alert does not fire until the zone is written again.':
    'Evaluarea s-a schimbat de când a fost scrisă zona. Alerta pentru zona de cumpărare nu se declanșează până când zona este scrisă din nou.',
  'Revisit it': 'Revizuiește zona',
  'Confirm the zone': 'Confirmă zona',
  'Buy zone {zoneEdges}{uncomparedBecause}': 'Zona de cumpărare {zoneEdges}{uncomparedBecause}',
  'Price vs zone': 'Preț față de zonă',
  'Edit the zone': 'Modifică zona',
  'Buy zone': 'Zona de cumpărare',
  'No buy zone written yet. <a>Write one</a> and the distance from the latest price to it is drawn here.':
    'Nicio zonă de cumpărare scrisă încă. <a>Scrie una</a>, iar aici apare distanța de la ultimul preț până la ea.',

  // components/calendar-feed.tsx
  'A private link that shows your calendar entries in Apple, Google or Outlook Calendar. It holds their titles, days and types, and no notes, holdings or amounts.':
    'Un link privat care îți arată evenimentele în calendarul Apple, Google sau Outlook. Conține titlurile, zilele și tipurile lor, fără notițe, dețineri sau sume.',
  'Your calendar link': 'Linkul calendarului tău',
  'Open in my calendar app': 'Deschide în aplicația mea de calendar',
  'Copy it now: it is not shown again. In Google Calendar, use Other calendars, From URL. Anyone with the link can read these entries. A calendar app reads it again a few times a day, so a change can take some hours to appear.':
    'Copiază-l acum: nu mai este afișat. În Google Calendar, folosește Alte calendare, De la adresa URL. Oricine are linkul poate citi aceste evenimente. O aplicație de calendar îl recitește de câteva ori pe zi, deci o modificare poate apărea după câteva ore.',
  'A link made on {since} is in use. A new one ends it.':
    'Este în uz un link creat pe {since}. Unul nou îl înlocuiește.',
  'Create a link': 'Creează un link',
  'Replace the link': 'Înlocuiește linkul',
  'Turn the link off': 'Dezactivează linkul',

  // components/calendar-grid.tsx
  Mon: 'lun.',
  Tue: 'mar.',
  Wed: 'mie.',
  Thu: 'joi',
  Fri: 'vin.',
  Sat: 'sâm.',
  Sun: 'dum.',
  'Add an event on {iso}': 'Adaugă un eveniment pe {iso}',
  event: 'eveniment',
  events: 'evenimente',
  'expected dividend': 'dividend estimat',
  'expected dividends': 'dividende estimate',
  '{count} on {iso}': '{count} pe {iso}',
  'Expected dividend — {name}': 'Dividend estimat — {name}',
  'Expected dividend': 'Dividend estimat',
  'Previous month': 'Luna anterioară',
  'Next month': 'Luna următoare',
  Today: 'Azi',
  'Filter by event type': 'Filtrează după tipul evenimentului',
  All: 'Toate',

  // components/charts.tsx
  Value: 'Valoare',
  Share: 'Pondere',
  'What you own, by category': 'Ce deții, pe categorii',
  Category: 'Categorie',
  'What you own, by the currency it is priced in': 'Ce deții, după moneda în care are preț',

  // components/checklist-ui.tsx
  'Choosing another template copies its items onto this note when you save, keeping the tick and the evidence of anything the two share. Editing the template later never rewrites this note.':
    'Dacă alegi alt șablon, întrebările lui se copiază în această notă când salvezi, iar bifa și dovezile celor comune se păstrează. Modificarea ulterioară a șablonului nu rescrie niciodată nota.',
  Met: 'Îndeplinit',
  '{label} — met': '{label} — îndeplinit',
  Item: 'Întrebare',
  Remove: 'Elimină',
  Evidence: 'Dovezi',
  '{label} — evidence': '{label} — dovezi',
  'Evidence, in a few words': 'Dovezi, în câteva cuvinte',
  Template: 'Șablon',
  'No template': 'Fără șablon',
  'Manage templates': 'Gestionează șabloanele',
  'Nothing to answer yet. Attach a template above, or write the tests this business has to pass one at a time.':
    'Nimic de completat încă. Alege un șablon mai sus sau scrie, una câte una, probele pe care trebuie să le treacă această afacere.',
  'Thirty items is the most one note carries.': 'O notă poate avea cel mult treizeci de întrebări.',
  'Add an item': 'Adaugă o întrebare',

  // components/dividends.tsx
  'Ex-dividend {day}. The amount is not known.': 'Ex-dividend pe {day}. Suma nu este cunoscută.',
  'Ex-dividend {day}, when you held {quantity} at {each} {currency} each: about {money} before tax.':
    'Ex-dividend pe {day}, când dețineai {quantity} la {each} {currency} fiecare: aproximativ {money} înainte de impozit.',
  'Dividends to record': 'Dividende de înregistrat',
  'Skip the dividend of {name}': 'Sari peste dividendul de la {name}',
  Skip: 'Sari peste',
  'Record the dividend of {name}': 'Înregistrează dividendul de la {name}',
  Record: 'Înregistrează',

  // components/error-page.tsx
  '{documentTitle} — Portofoliu': '{documentTitle} — Portofoliu',

  // components/event-form.tsx
  Repeats: 'Se repetă',
  'Does not repeat': 'Nu se repetă',
  'Every month': 'În fiecare lună',
  'Every 3 months': 'La fiecare 3 luni',
  'Every 6 months': 'La fiecare 6 luni',
  'Every year': 'În fiecare an',
  'When you mark it done, the next one is added to the calendar.':
    'Când îl marchezi ca încheiat, următorul se adaugă în calendar.',
  Title: 'Titlu',
  Date: 'Data',
  'Link to': 'Leagă de',

  // components/expected-dividends.tsx
  'Expected dividends': 'Dividende estimate',
  'Estimated from the ex-dividend days and amounts of the last year, before tax. The real day can be some weeks away, and a company can change or stop its dividend. When it announces the day, open the dividend here and save it as an event.':
    'Estimare după zilele ex-dividend și sumele din ultimul an, înainte de impozit. Ziua reală poate fi cu câteva săptămâni mai devreme sau mai târziu, iar o companie își poate schimba sau opri dividendul. Când anunță ziua, deschide dividendul de aici și salvează-l ca eveniment.',
  'around {day}': 'în jur de {day}',
  'Expected income of the next 12 months': 'Venitul estimat pentru următoarele 12 luni',

  // components/expected-income.tsx
  'What you recorded in the last 12 months': 'Ce ai înregistrat în ultimele 12 luni',
  '{count}, {quantity} {currency} a unit': '{count}, {quantity} {currency} pe unitate',
  dividend: 'dividend',
  dividends: 'dividende',
  '{count} not in these figures': '{count} în afara acestor cifre',
  'holding is': 'deținere este',
  'holdings are': 'dețineri sunt',
  'Nothing is known about what they pay: the source has no dividends for them or no amount to trust, as for shares priced in pence, or a stock split is recent. New holdings are read during the night. Income you record for them counts here.':
    'Nu se știe nimic despre ce plătesc: sursa nu are dividende pentru ele sau nu are o sumă de încredere, ca la acțiunile cu preț în pence, ori acțiunea s-a divizat de curând. Deținerile noi sunt citite noaptea. Veniturile pe care le înregistrezi pentru ele contează aici.',
  'Expected income': 'Venituri așteptate',
  'Expected in the next 12 months': 'Așteptat în următoarele 12 luni',
  'There is nothing to estimate from yet.': 'Nu există încă date pentru o estimare.',
  'An estimate at today’s exchange rates: what you hold now, if each holding pays the same as in its last year. Dividends from the price source are before tax. Income you recorded counts as you wrote it. A company can change or stop its dividend.':
    'O estimare la cursul de azi: ce deții acum, dacă fiecare deținere plătește ca în ultimul an. Dividendele de la sursa de prețuri sunt înainte de impozit. Veniturile înregistrate contează așa cum le-ai scris. O companie își poate schimba sau opri dividendul.',
  'Expected income by holding': 'Venituri așteptate pe dețineri',
  Add: 'Adaugă',
  Holding: 'Deținere',
  Yield: 'Randament',
  'On cost': 'Față de cost',
  Expected: 'Așteptat',
  'All that pay': 'Toate cele care plătesc',
  'By month': 'Pe luni',
  'A dividend is in the month of its ex-dividend day. The money usually comes some weeks later.':
    'Un dividend apare în luna zilei ex-dividend. Banii vin de obicei cu câteva săptămâni mai târziu.',
  'Expected income by month': 'Venituri așteptate pe luni',
  Month: 'Luna',

  // components/form.tsx
  'Read as <span>{echoOf}</span>': 'Citit ca <span>{echoOf}</span>',
  '{label} currency': 'Moneda pentru {label}',
  'That was not saved, for these reasons:': 'Nu s-a salvat, din aceste motive:',
  'Yes, delete it': 'Da, șterge',
  Cancel: 'Anulează',

  // components/holding-form.tsx
  'Delisted stops the last price counting toward net worth. Switch to valued by hand, zero included, to record what it ended up worth. Suspended keeps valuing it. Leave it trading normally if you are unsure.':
    'Delistată: ultimul preț nu mai intră în averea netă. Treci pe evaluare manuală, inclusiv zero, ca să notezi cât a valorat la final. Suspendată: este evaluată în continuare. Dacă ai dubii, las-o la tranzacționare normală.',
  'Priced by feed': 'Preț automat',
  'The price feed fetches the price of this symbol for you.':
    'Prețul acestui simbol este adus automat.',
  'Valued by hand': 'Evaluat manual',
  'A figure you write down and revisit.': 'O cifră pe care o scrii și o revezi tu.',
  Account: 'Cont',
  Kind: 'Tip',
  Status: 'Stare',
  'A liability is always valued by hand — nothing prices a mortgage. Enter the balance still owed as a positive figure; net worth subtracts it.':
    'O datorie este întotdeauna evaluată manual: nimic nu dă un preț unui credit ipotecar. Scrie soldul rămas ca număr pozitiv; averea netă îl scade.',
  Valuation: 'Evaluare',
  Symbol: 'Simbol',
  'As the price feed knows it, e.g. VWRA.L. Checked against the price sources on save.':
    'Cum îl cunoaște sursa de prețuri, de ex. VWRA.L. Este verificat la salvare.',
  Quantity: 'Cantitate',
  Advanced: 'Avansat',
  'Unit multiplier': 'Multiplicator pe unitate',
  'value = price × quantity × multiplier. Gold held in grams against a per-ounce feed needs 0.0321507.':
    'valoare = preț × cantitate × multiplicator. Pentru aurul ținut în grame, cu preț pe uncie, este 0,0321507.',
  'Balance owed': 'Sold datorat',
  'Current value': 'Valoare curentă',
  'What is still outstanding today, as a positive number.':
    'Cât mai este de plătit azi, ca număr pozitiv.',
  'What the whole holding is worth today.': 'Cât valorează azi întreaga deținere.',
  'Left at 1 for anything valued as a whole.': 'Rămâne 1 pentru orice este evaluat ca întreg.',
  'Cost basis': 'Cost de achiziție',
  'Total paid, not per unit.': 'Totalul plătit, nu pe unitate.',

  // components/holdings-ledger.tsx
  'Valued by hand, not per unit': 'Evaluat manual, nu pe unitate',
  Reopen: 'Redeschide',
  'price not refreshed since': 'preț neactualizat din',
  'FX rate not refreshed since': 'curs neactualizat din',
  'manual value from': 'valoare manuală din',
  'Stale manual value. Last updated {stamp}. The figure may be out of date.':
    'Valoare manuală veche. Ultima actualizare: {stamp}. Cifra poate fi depășită.',
  'FX rate': 'Curs valutar',
  price: 'Preț',
  'Stale {subject}. No refresh has succeeded since {stamp}. The figure may be out of date.':
    '{subject}: date vechi. Nicio actualizare nu a reușit din {stamp}. Cifra poate fi depășită.',
  'closed {closedOn}': 'închisă pe {closedOn}',
  'Research note on {name}': 'Nota de cercetare pentru {name}',
  'Research note': 'Notă de cercetare',
  Cost: 'Cost',
  "Gain on cost, at today's rates": 'Câștig față de cost, la cursul de azi',
  Gain: 'Câștig',
  Weight: 'Pondere',
  '{unvaluedCount} not valued': '{unvaluedCount} fără valoare',
  'on cost': 'față de cost',

  // components/instrument-finder.tsx
  'The search did not answer. Try again, or type the symbol yourself.':
    'Căutarea nu a răspuns. Încearcă din nou sau scrie tu simbolul.',
  'You are signed out. Reload the page to sign in again.':
    'Sesiunea s-a încheiat. Reîncarcă pagina ca să intri din nou în cont.',
  'Searching…': 'Se caută…',
  'Filled in {name} ({symbol}). Add the quantity below.':
    'S-a completat {name} ({symbol}). Adaugă mai jos cantitatea.',
  'Nothing found. Try the ticker or the ISIN, or fill in the form yourself.':
    'Nu s-a găsit nimic. Încearcă simbolul sau codul ISIN, ori completează tu formularul.',
  'Pick the listing you own. The same share or fund can trade in several currencies.':
    'Alege listarea pe care o deții. Aceeași acțiune sau același fond se poate tranzacționa în mai multe monede.',
  'Find a share or fund': 'Caută o acțiune sau un fond',
  'Its name, ticker or ISIN': 'Numele, simbolul sau codul ISIN',
  Find: 'Caută',
  'Optional. What you type here goes to Yahoo Finance, without your name or anything else.':
    'Opțional. Ce scrii aici ajunge la Yahoo Finance, fără numele tău sau altceva.',

  // components/language-links.tsx
  Language: 'Limbă',

  // components/legal.tsx
  'This page is available only in English.': 'Această pagină există doar în engleză.',

  // components/list-file-field.tsx
  'That PDF is too large.': 'PDF-ul este prea mare.',
  'That PDF has a password. Save a copy without one, and choose that.':
    'PDF-ul are parolă. Salvează o copie fără parolă și alege copia.',
  'That PDF cannot be read.': 'PDF-ul nu poate fi citit.',
  'No list with the headings this import needs was found in that PDF. Download it as Excel or CSV, or give the PDF to a connected assistant, which can import it.':
    'În PDF nu s-a găsit o listă cu titlurile de coloană de care are nevoie importul. Descarcă lista ca Excel sau CSV ori dă PDF-ul unui asistent conectat, care o poate importa.',
  'Reading the PDF…': 'Se citește PDF-ul…',
  'A PDF is read in your browser, and the file is not sent.':
    'Un PDF este citit în browserul tău, iar fișierul nu este trimis.',
  'Found {rows} in the PDF. They are in the box below: compare them with the statement, then check the list.':
    'S-au găsit {rows} în PDF. Sunt în caseta de mai jos: compară-le cu extrasul, apoi verifică lista.',
  row: 'rând',
  rows: 'rânduri',
  'Not read, because its headings are not the same: {headings}.':
    'Necitit, pentru că titlurile de coloană nu sunt aceleași: {headings}.',

  // components/onboarding.tsx
  'Start your ledger': 'Începe registrul',
  'Connect your assistant.': 'Conectează asistentul.',
  'Connected. See how to ask': 'Conectat. Vezi cum întrebi',
  'Connect an assistant': 'Conectează un asistent',
  'Let Claude, ChatGPT or another assistant do the typing. Connect it once, then tell it what you own and owe. It writes the ledger for you.':
    'Lasă-l pe Claude, pe ChatGPT sau pe alt asistent să scrie. Conectează-l o dată, apoi spune-i ce deții și ce datorezi. El completează registrul pentru tine.',
  'Or add a holding yourself.': 'Sau adaugă tu o deținere.',
  'Add a holding': 'Adaugă o deținere',
  'Import a list': 'Importă o listă',
  'A holding is one asset or one debt in your ledger: shares under a symbol, a flat, gold, or a mortgage. Enter a figure by hand when there is no symbol.':
    'O deținere este un activ sau o datorie din registru: acțiuni cu un simbol, un apartament, aur sau un credit ipotecar. Când nu există simbol, scrii tu valoarea.',
  'Group them into accounts.': 'Grupează-le în conturi.',
  'Manage accounts': 'Gestionează conturile',
  'Create an account': 'Creează un cont',
  'Optional. An account is where a holding sits: a broker, a bank. Holdings you hold directly need no account.':
    'Opțional. Un cont este locul în care stă o deținere: un broker, o bancă. Ce deții direct nu are nevoie de cont.',

  // components/password-field.tsx
  'Those two passwords are not the same.': 'Cele două parole nu sunt la fel.',
  Hide: 'Ascunde',
  Show: 'Arată',
  password: 'parola',

  // components/research-form.tsx
  'Not chosen': 'Nealeasă',
  Tags: 'Etichete',
  'No tags yet. Name one below and it is created with this note.':
    'Nicio etichetă încă. Scrie una mai jos și este creată odată cu nota.',
  'New tag': 'Etichetă nouă',
  'Created and attached when you save. Separate several with commas.':
    'Creată și atașată când salvezi. Separă mai multe cu virgule.',
  Company: 'Companie',
  Ticker: 'Ticker',
  'How you refer to it, e.g. ASML': 'Cum îi spui tu, de ex. ASML',
  'As the price feed knows it, e.g. ASML.AS. Leave empty for no live price.':
    'Cum îl cunoaște sursa de prețuri, de ex. ASML.AS. Lasă gol dacă nu vrei preț automat.',
  Description: 'Descriere',
  'One paragraph: what the business actually does.': 'Un paragraf: ce face, de fapt, compania.',
  'Intrinsic value': 'Valoare intrinsecă',
  Method: 'Metodă',
  'Valuation notes': 'Notițe despre evaluare',
  'Revision note': 'Motivul revizuirii',
  'Expected return %': 'Randament așteptat %',
  'Annualized.': 'Pe an.',
  'Horizon years': 'Orizont, în ani',
  'Expected return notes': 'Notițe despre randamentul așteptat',
  Scenarios: 'Scenarii',
  'What a share is worth in each outcome, in {shownCurrency}. Probabilities need not sum to 100 — the note says so when they do not.':
    'Cât valorează o acțiune în fiecare scenariu, în {shownCurrency}. Probabilitățile nu trebuie să însumeze 100: nota îți spune când nu o fac.',
  Checklist: 'Listă de verificare',
  Indicators: 'Indicatori',

  // components/research-sort.tsx
  'Company, A to Z': 'Companie, A–Z',
  'Company, Z to A': 'Companie, Z–A',
  'Checklist, most met first': 'Listă de verificare, întâi cele mai complete',
  'Checklist, fewest met first': 'Listă de verificare, întâi cele mai incomplete',
  'Expected return, high to low': 'Randament așteptat, descrescător',
  'Expected return, low to high': 'Randament așteptat, crescător',
  'Vs zone, high to low': 'Față de zonă, descrescător',
  'Vs zone, low to high': 'Față de zonă, crescător',
  'Margin of safety, high to low': 'Marjă de siguranță, descrescător',
  'Margin of safety, low to high': 'Marjă de siguranță, crescător',
  'Sort by': 'Ordonează după',

  // components/research-ui.tsx
  'Files up to 25 MB.': 'Fișiere de până la 25 MB.',
  '{met} of {total} checklist points met': '{met} din {total:de} puncte îndeplinite',
  ' — met': ' — îndeplinit',
  ' — not met': ' — neîndeplinit',
  'No updates logged yet.': 'Nicio actualizare încă.',
  'at {money}': 'la {money}',
  'No documents filed. Reports, transcripts and models attached here stay private to this ledger.':
    'Niciun document. Rapoartele, transcrierile și modelele atașate aici rămân private, în registrul tău.',
  Download: 'Descarcă',
  'Delete {name}': 'Șterge {name}',
  'The file is deleted for good. The note itself stays.':
    'Fișierul se șterge definitiv. Nota rămâne.',
  'Add an update': 'Adaugă o actualizare',
  Note: 'Notă',
  'What changed, and what it means for the thesis.': 'Ce s-a schimbat și ce înseamnă pentru teză.',
  'Price at the time': 'Prețul de atunci',
  'Optional.': 'Opțional.',
  'Adding…': 'Se adaugă…',
  'Add update': 'Adaugă actualizarea',
  'Attach a document': 'Atașează un document',
  Document: 'Document',
  'Drop a file here, or choose one.': 'Trage un fișier aici sau alege unul.',
  Year: 'An',
  'Uploading…': 'Se încarcă…',
  'Attach document': 'Atașează documentul',

  // components/return-over-time.tsx
  'Day on the chart': 'Ziua de pe grafic',
  'Your investments': 'Investițiile tale',
  '{signedPct} a year': '{signedPct} pe an',
  'Return over each period': 'Randament pe fiecare perioadă',
  Period: 'Perioadă',
  'since {day}': 'din {day}',
  '{day} to {day2}': '{day} – {day2}',
  'They have no daily prices that match their trades. Those of a new holding arrive overnight. One you price by hand has none, and neither has gold by the ounce or a Romanian government bond.':
    'Nu au prețuri zilnice care să se potrivească cu tranzacțiile lor. Cele ale unei dețineri noi sosesc peste noapte. O deținere evaluată manual nu are, și nici aurul la uncie sau un titlu de stat românesc.',
  'The return over time cannot be shown right now, because the daily prices did not load.':
    'Randamentul în timp nu poate fi afișat acum, fiindcă prețurile zilnice nu s-au încărcat.',
  'Over time': 'În timp',
  'No holding has daily prices to follow yet. For a holding with a price symbol they arrive overnight, and then this part shows how your investments did over a month, a year and longer.':
    'Nicio deținere nu are încă prețuri zilnice. Pentru o deținere cu simbol, ele sosesc peste noapte, iar aici apare apoi cum au mers investițiile tale într-o lună, într-un an și mai mult.',
  'Compare with {choiceLinks}': 'Compară cu {choiceLinks}',
  Index: 'Indice',
  '{labelOf}: {OWN} {signedPct}. The table below has every period.':
    '{labelOf}: {OWN} {signedPct}. Tabelul de mai jos are toate perioadele.',
  'Time-weighted, from the daily closing prices of {count}: money you added or took out does not change it, so you can compare it with a fund or an index.':
    'Ponderat în timp, din prețurile zilnice de închidere pentru {count}: banii adăugați sau retrași nu îl schimbă, deci îl poți compara cu un fond sau cu un indice.',
  holding: 'deținere',
  holdings: 'dețineri',
  'The return per year above does count when your money went in.':
    'Randamentul pe an de mai sus ține cont de momentul în care ai pus banii.',
  'Dividends count on the day you recorded them, or on the last day you held the holding if they came after you sold all of it.':
    'Dividendele contează în ziua în care le-ai înregistrat sau, dacă au venit după ce ai vândut tot, în ultima zi în care ai avut deținerea.',

  // components/returns.tsx
  '{names} is read from a fund, so its costs are included.':
    '{names} este citit dintr-un fond, deci costurile lui sunt incluse.',
  '{names} are read from a fund, so their costs are included.':
    '{names} sunt citite din fonduri, deci costurile lor sunt incluse.',
  'The same money in an index': 'Aceiași bani într-un indice',
  'Return per year': 'Randament pe an',
  Return: 'Randament',
  'Gained in total': 'Câștig total',
  'All accounts': 'Toate conturile',
  'A holding you moved between accounts counts with its whole history in the account it is in now.':
    'O deținere mutată între conturi contează cu tot istoricul ei în contul în care este acum.',
  '{share} of everything you own.': '{share} din tot ce deții.',
  'Less what you owe here:': 'Fără datoriile de aici:',
  'See what it needs': 'Vezi ce lipsește',
  '{count} not counted.': '{count} în afara calculului.',
  'Since {start}.': 'Din {start}.',
  'No holdings here yet': 'Nicio deținere aici încă',
  'Add one, or open a holding you already have and choose this account.':
    'Adaugă una sau deschide o deținere pe care o ai deja și alege acest cont.',
  'Figures of this account': 'Cifrele acestui cont',
  'Gain on cost': 'Câștig față de cost',
  'Return over time, by holding and against an index':
    'Randamentul în timp, pe dețineri și față de un indice',
  'Holdings in this account': 'Deținerile din acest cont',
  'Each amount you paid or received goes in or out of the index on the same day, dividends reinvested. {fundNote}An index is left out when it has no prices for those days, or could not have paid what you took out. A comparison with the past, not advice.':
    'Fiecare sumă plătită sau primită intră în indice sau iese din el în aceeași zi, cu dividendele reinvestite. {fundNote}Un indice lipsește când nu are prețuri pentru acele zile sau când nu ar fi putut plăti cât ai retras. O comparație cu trecutul, nu o recomandare.',

  // components/revision-timeline.tsx
  'No reason given': 'Fără motiv scris',
  'The values from before the change of currency are not shown: they are not on the same scale.':
    'Valorile dinainte de schimbarea monedei nu apar: nu se pot compara cu cele de acum.',
  'The valuation has not moved yet. Revisions appear here once it does.':
    'Evaluarea nu s-a schimbat încă. Revizuirile apar aici după ce se schimbă.',
  'This note has more saved versions than the timeline reads, so anything older than what is drawn here is missing.':
    'Nota are mai multe versiuni salvate decât citește această cronologie, deci lipsește tot ce este mai vechi decât ce vezi aici.',
  'The valuation has been tracking the price for its last {streak} revisions — review the reasons.':
    'Evaluarea a urmat prețul la ultimele {streak:de} revizuiri: recitește-ți motivele.',
  EV: 'VA',
  'Valuation revisions against the price series': 'Revizuirile evaluării față de preț',
  '{length} recent revisions': '{length:de} revizuiri recente',
  '{length} revisions': '{length:de} revizuiri',
  'Valuation timeline': 'Istoricul evaluării',

  // components/route-error.tsx
  Holdings: 'Dețineri',
  Research: 'Cercetare',
  Settings: 'Setări',
  'Net worth': 'Avere netă',
  Methodology: 'Metodologie',
  Calendar: 'Calendar',
  'Not found': 'Negăsit',
  'There is nothing at this address. It may have been deleted, or the link may be wrong.':
    'Nu există nimic la această adresă. Poate a fost șters sau linkul este greșit.',
  'Not allowed': 'Fără acces',
  'Out of reach': 'Indisponibil',
  'Error {status}': 'Eroare {status}',
  'This page could not be loaded. Reload in a moment.':
    'Pagina nu a putut fi încărcată. Reîncarc-o peste câteva momente.',
  'Nothing came back': 'Niciun răspuns',
  'This page could not reach your ledger. Nothing is out of date; the data is missing from this page only. Reload in a moment. If it keeps happening, write to {supportLink}.':
    'Pagina nu a putut ajunge la registrul tău. Datele tale nu sunt învechite; lipsesc doar de pe această pagină. Reîncarc-o peste câteva momente. Dacă se repetă, scrie la {supportLink}.',
  '{title} — Portofoliu': '{title} — Portofoliu',
  'Back to {label}': 'Înapoi la {label}',

  // components/sample-banner.tsx
  'Every company, price and account here is invented. Look around as much as you like: nothing you change is saved.':
    'Toate companiile, prețurile și conturile de aici sunt inventate. Uită-te cât vrei: nimic din ce modifici nu se salvează.',
  'That was not saved, because this is a sample. Sign up free to keep a portfolio of your own.':
    'Nu s-a salvat, fiindcă acesta este un exemplu. Înscrie-te gratuit ca să ai propriul portofoliu.',
  'Sample portfolio': 'Portofoliu de exemplu',
  'You are in a sample portfolio': 'Ești într-un portofoliu de exemplu',
  'Already a member? Sign in': 'Ai deja cont? Intră în cont',
  'Sign up free': 'Înscrie-te gratuit',
  'Leave the sample': 'Ieși din exemplu',

  // components/scenario-ui.tsx
  'No scenarios yet. Start with bear, base and bull at 25 / 50 / 25 and write what a share is worth in each — the expected value and the up/down ratio follow from them.':
    'Niciun scenariu încă. Începe cu pesimist, de bază și optimist, la 25 / 50 / 25, și scrie cât valorează o acțiune în fiecare. Din ele rezultă valoarea așteptată și raportul dintre câștig și pierdere.',
  'Add scenarios': 'Adaugă scenarii',
  bear: 'pesimist',
  bull: 'optimist',
  'all upside': 'doar câștig',
  'all downside': 'doar pierdere',
  'Expected value': 'Valoare așteptată',
  'Downside at bear': 'Pierdere în scenariul pesimist',
  'Upside / downside': 'Câștig / pierdere',
  'The probabilities sum to {number}%, not 100%. Write one against each scenario and the expected value follows from them.':
    'Probabilitățile însumează {number}%, nu 100%. Scrie câte una la fiecare scenariu, iar valoarea așteptată rezultă din ele.',
  'The probabilities sum to {number}%, not 100%. The expected value above is normalised by that sum, so it still reads as a value per share.':
    'Probabilitățile însumează {number}%, nu 100%. Valoarea așteptată de mai sus este raportată la această sumă, deci se citește tot ca valoare pe acțiune.',
  Bear: 'Pesimist',
  'Value per share': 'Valoare pe acțiune',
  'Probability %': 'Probabilitate %',
  'No scenarios yet. Add bear, base and bull and the expected value follows from them.':
    'Niciun scenariu încă. Adaugă pesimist, de bază și optimist, iar valoarea așteptată rezultă din ele.',
  'Six scenarios is the most a note carries.': 'O notă poate avea cel mult șase scenarii.',
  'Add a scenario': 'Adaugă un scenariu',

  // components/settings-ui.tsx
  'Base currency': 'Monedă de bază',
  'Margin of safety basis': 'Baza marjei de siguranță',
  'Language of the emails about your ledger': 'Limba emailurilor despre registrul tău',
  'Send me a summary by email': 'Trimite-mi un rezumat pe email',
  'What changed in your net worth and why, with amounts and the names of holdings. The weekly one goes on Monday morning with your calendar for the next 7 days, the monthly one on the first of the month.':
    'Ce s-a schimbat în averea ta netă și de ce, cu sume și numele deținerilor. Cel săptămânal vine luni dimineața, cu calendarul tău pentru următoarele 7 zile, iar cel lunar în prima zi a lunii.',
  Never: 'Niciodată',
  'Every week': 'În fiecare săptămână',
  'Send me an email too': 'Trimite-mi și un email',
  'It names the category, how far it is from its target, and the target.':
    'Scrie care este categoria, cât de departe este de țintă și care este ținta.',
  'Write a number of points too, or clear the box for the email.':
    'Scrie și un număr de puncte sau debifează emailul.',
  'Time zone': 'Fus orar',
  'Colour — {name}': 'Culoare — {name}',
  'Name — {name}': 'Nume — {name}',
  Save: 'Salvează',
  'Yes, remove {name}': 'Da, elimină {name}',
  'No tags yet. They are created from a research note, and appear here once one exists.':
    'Nicio etichetă încă. Se creează dintr-o notă de cercetare și apar aici după ce există una.',
  'You sign in with Apple or Google, so no password is needed. Confirm with a new sign-in first, then finish here within five minutes.':
    'Te autentifici cu Apple sau Google, deci nu ai nevoie de parolă. Confirmă întâi printr-o autentificare nouă, apoi termină aici în cinci minute.',
  'Current password': 'Parola actuală',
  'Laptop scripts': 'Scripturi pe laptop',
  'A name only you see. It tells you which key to remove later. At most {MAX_API_KEY_LABEL} characters.':
    'Un nume pe care îl vezi doar tu. Îți spune ce cheie să elimini mai târziu. Cel mult {MAX_API_KEY_LABEL} de caractere.',
  'A read-only key is refused every write. Neither scope reaches another member’s ledger.':
    'O cheie doar pentru citire nu poate scrie nimic. Niciuna nu ajunge la registrul altui membru.',
  'A new key can read your ledger, so it takes your password.':
    'O cheie nouă îți poate citi registrul, deci cere parola.',
  'Creating…': 'Se creează…',
  'Create a key': 'Creează o cheie',
  'Never used': 'Nefolosită încă',
  'Last used {lastUsed}': 'Folosită ultima dată {lastUsed}',
  'Yes, remove {label}': 'Da, elimină {label}',
  'No keys yet. A key lets a program use your ledger without your password.':
    'Nicio cheie încă. Cu o cheie, un program îți folosește registrul fără parola ta.',
  'Type {email} to confirm.': 'Scrie {email} pentru confirmare.',
  'Deleting…': 'Se șterge…',
  'Delete this membership': 'Șterge contul de membru',
  'New password': 'Parola nouă',
  'Repeat the new password': 'Repetă parola nouă',
  'Also disconnect assistants, API keys and the calendar link':
    'Deconectează și asistenții, cheile API și linkul calendarului',
  'Recommended if you think someone else knew the old password. Every other device is signed out either way.':
    'Recomandat dacă crezi că altcineva știa parola veche. Oricum, toate celelalte dispozitive sunt deconectate.',

  // components/sheet-notice.tsx
  'Sheet of the file': 'Foaia din fișier',
  'Read this sheet': 'Citește foaia aceasta',
  'Read from the sheet “{sheet}”. To use another one, start over and paste its cells.':
    'Citit din foaia „{sheet}”. Ca să folosești alta, ia-o de la capăt și lipește celulele ei.',

  // components/shell.tsx
  'Portofoliu<span>.</span>': 'Portofoliu<span>.</span>',
  'AI assistants': 'Asistenți AI',
  'GitHub<span> (opens in a new tab)</span>': 'GitHub<span> (se deschide într-o filă nouă)</span>',
  Privacy: 'Confidențialitate',
  Terms: 'Termeni',
  'Sign out': 'Deconectează-te',
  'Skip to content': 'Sari la conținut',
  Loading: 'Se încarcă',
  Main: 'Principal',
  'Admin ↗': 'Admin ↗',

  // components/showcase.tsx
  'Total net worth in your base currency, gross assets vs debt, category breakdown, and a daily trend series.':
    'Averea netă totală în moneda ta de bază, activele brute față de datorii, împărțirea pe categorii și evoluția zilnică.',
  'Portofoliu Net worth screen of a sample portfolio, with the total, the day’s move, what is owed, and the split by category.':
    'Ecranul Avere netă din Portofoliu, cu un portofoliu de exemplu: totalul, schimbarea zilei, datoriile și împărțirea pe categorii.',
  'Multi-broker and multi-currency positions grouped by account or category, including global ETFs, US/EU stocks and BVB (.RO) tickers.':
    'Poziții la mai mulți brokeri și în mai multe monede, grupate pe conturi sau categorii: ETF-uri globale, acțiuni din SUA și UE și simboluri de la BVB (.RO).',
  'Portofoliu Holdings screen of a sample portfolio, grouped by account, with the value and the weight of each holding.':
    'Ecranul Dețineri din Portofoliu, cu un portofoliu de exemplu grupat pe conturi, cu valoarea și ponderea fiecărei dețineri.',
  'Keep your thesis, DCF or multiples estimate, margin of safety, Bear/Base/Bull scenarios, buy zone, and price alerts beside each position.':
    'Ține lângă fiecare poziție teza, estimarea prin DCF sau multipli, marja de siguranță, scenariile pesimist, de bază și optimist, zona de cumpărare și alertele de preț.',
  'Portofoliu Research note for Northwind Rail, an invented company, with its margin of safety, its expected return and its buy zone.':
    'Nota de cercetare din Portofoliu pentru Northwind Rail, o companie inventată, cu marja de siguranță, randamentul așteptat și zona de cumpărare.',
  'With Claude': 'Cu Claude',
  'Connect Claude, ChatGPT or any MCP client over OAuth 2.1 with read-only or read-write consent. It never moves money.':
    'Conectează Claude, ChatGPT sau orice client MCP prin OAuth 2.1, cu acord doar pentru citire sau pentru citire și scriere. Nu mută niciodată bani.',
  'In zone · 52-66': 'În zonă · 52–66',
  'Above · 15-19': 'Peste · 15–19',
  'Above · 130-160': 'Peste · 130–160',
  'Claude · Portofoliu connector (read-only scope)': 'Claude · conectorul Portofoliu (doar citire)',
  'What is my net worth in EUR after debt, and are any of my researched stocks in their buy zone?':
    'Care este averea mea netă în EUR după datorii și este vreuna dintre acțiunile analizate în zona de cumpărare?',
  'Called portfolio_summary · list_research': 'A folosit portfolio_summary · list_research',
  'Your net worth is <b>200,785 EUR</b> (<span>275,285 EUR</span> gross assets minus the <span2>74,500 EUR</span2> you owe). All 8 holdings are valued. One value is old: the apartment’s, last confirmed on 16 May.':
    'Averea ta netă este de <b>200.785 EUR</b> (<span>275.285 EUR</span> active brute minus datoriile de <span2>74.500 EUR</span2>). Toate cele 8 dețineri au valoare. Una este veche: cea a apartamentului, confirmată ultima dată pe 16 mai.',
  Price: 'Preț',
  Target: 'Țintă',
  '<b>Northwind Rail</b> (26.4% margin of safety) is inside your saved buy zone. <b2>Meadow Foods</b2> is 10.0% above the upper edge of its zone, and Harbor Software is 34.1% above.':
    '<b>Northwind Rail</b> (marjă de siguranță 26,4%) este în zona de cumpărare salvată de tine. <b2>Meadow Foods</b2> este cu 10,0% peste limita de sus a zonei, iar Harbor Software cu 34,1%.',
  'ChatGPT, Claude Code and Cursor setup': 'Configurare pentru ChatGPT, Claude Code și Cursor',
  'Inside the ledger · invented demo figures': 'În registru · cifre demonstrative inventate',
  'Product screens': 'Ecrane din aplicație',
  'Every member’s ledger starts empty. Demo figures are invented.':
    'Registrul fiecărui membru începe gol. Cifrele demonstrative sunt inventate.',

  // components/social-auth.tsx
  'Sign-in was cancelled. Nothing was changed.':
    'Autentificarea a fost anulată. Nimic nu s-a schimbat.',
  'Could not complete sign-in with your provider. Try again or use email and password.':
    'Autentificarea la furnizorul tău nu s-a putut încheia. Încearcă din nou sau folosește e-mailul și parola.',
  'Registration is full for now. Portofoliu admits a limited number of members while it grows.':
    'Înscrierile sunt închise deocamdată. Portofoliu primește un număr limitat de membri cât timp crește.',
  'Too many sign-in attempts from this connection. Wait a minute and try again.':
    'Prea multe încercări de autentificare de pe această conexiune. Așteaptă un minut și încearcă din nou.',
  'That sign-in method is not enabled on this server.':
    'Această metodă de autentificare nu este activă pe acest server.',
  'That account is not linked to this membership. Nothing was changed. Choose the account you joined with.':
    'Acel cont nu este legat de contul tău de aici. Nimic nu s-a schimbat. Alege contul cu care te-ai înscris.',
  'You signed in again. Finish within five minutes.':
    'Te-ai autentificat din nou. Termină în cinci minute.',
  'You have no password here, and this site cannot sign you in with Apple or Google in a browser. <a>Set a password by email</a> first.':
    'Nu ai o parolă aici, iar site-ul nu te poate autentifica cu Apple sau Google în browser. <a>Setează întâi o parolă prin e-mail</a>.',
  'Sign in again with {value}': 'Autentifică-te din nou cu {value}',
  'Continue with Apple': 'Continuă cu Apple',
  'Continue with Google': 'Continuă cu Google',
  or: 'sau',

  // components/targets-card.tsx
  Targets: 'Ținte',
  'Change targets': 'Modifică țintele',
  'Distance from the targets': 'Distanța față de ținte',
  Now: 'Acum',
  Distance: 'Distanță',
  'on target': 'la țintă',
  '{number} points over': 'cu {number} puncte peste',
  '{number} points under': 'cu {number} puncte sub',

  // components/template-ui.tsx
  'Left blank, a key is derived from the label. Ticks and evidence follow the key when a note switches template, so keep it once it is in use.':
    'Dacă rămâne goală, cheia se formează din etichetă. Bifele și dovezile urmează cheia când o notă schimbă șablonul, deci păstreaz-o după ce este folosită.',
  Label: 'Etichetă',
  'Durable moat': 'Avantaj competitiv durabil',
  Key: 'Cheie',
  Hint: 'Indiciu',
  'Optional — what this item is really asking': 'Opțional: ce întreabă, de fapt, acest punct',
  'Quality compounder': 'Afacere de calitate',
  'One paragraph: the reading this checklist belongs to.':
    'Un paragraf: metoda de care ține această listă.',
  'No items yet. Write the tests a business has to pass, one item for each test.':
    'Nicio întrebare încă. Scrie probele pe care trebuie să le treacă o afacere, câte una de fiecare.',
  'Twenty items is the most a template carries.':
    'Un șablon poate avea cel mult douăzeci de întrebări.',

  // components/sign-buttons.tsx
  Formatting: 'Formatare',
  Bold: 'Aldin',
  Italic: 'Cursiv',
  Heading: 'Titlu',
  List: 'Listă',
  'Numbered list': 'Listă numerotată',
  Quote: 'Citat',
  Link: 'Link',

  // components/transaction-form.tsx
  'Pick a holding': 'Alege o deținere',
  'This holding is valued by hand. Its value stays as it is, so update that on the holding too.':
    'Deținerea este evaluată manual. Valoarea ei rămâne aceeași, deci actualizeaz-o și pe ea.',
  'The units bought or sold.': 'Unitățile cumpărate sau vândute.',
  Amount: 'Sumă',
  'Tax withheld': 'Impozit reținut',
  'Optional, in the same currency. It is not part of the amount above.':
    'Opțional, în aceeași monedă. Nu face parte din suma de mai sus.',
  'The holding already includes this': 'Deținerea o include deja',
  'Leave it off to change the quantity and cost of the holding now. Turn it on for past trades that its quantity already counts.':
    'Lasă nebifat ca să se schimbe acum cantitatea și costul deținerii. Bifează pentru tranzacții din trecut pe care cantitatea le cuprinde deja.',

  // components/transactions-table.tsx
  Transactions: 'Tranzacții',
  Transaction: 'Tranzacție',
  'Holding {holdingId}': 'Deținerea {holdingId}',
  'tax {amount}': 'impozit {amount}',

  // components/turnstile.tsx
  'Checking…': 'Se verifică…',
  'Bot protection': 'Protecție împotriva roboților',
  'This form is closed until its human check is configured. Nothing you type here would be sent.':
    'Formularul este închis până când este configurată verificarea. Nimic din ce scrii aici nu ar fi trimis.',
  'Human check': 'Verificare umană',
  'This form needs JavaScript for its human check. Turn JavaScript on and reload the page.':
    'Formularul are nevoie de JavaScript pentru verificare. Pornește JavaScript și reîncarcă pagina.',
  'The human check could not finish. Nothing was sent. <button>Run it again</button>':
    'Verificarea nu s-a putut încheia. Nimic nu a fost trimis. <button>Încearcă din nou</button>',

  // components/ui.tsx
  '(opens in a new tab)': '(se deschide într-o filă nouă)',
  'not refreshed since': 'neactualizat din',
  'Stale. No refresh has succeeded since {stamp}. The figure may be out of date.':
    'Date vechi. Nicio actualizare nu a reușit din {stamp}. Cifra poate fi depășită.',
  Email: 'E-mail',
  Dismiss: 'Închide',

  // lib/account-status.ts
  'This membership is suspended': 'Acest cont de membru este suspendat',
  'Access has been withdrawn.': 'Accesul a fost retras.',
  'A suspension takes effect at once: every open session closed the moment it was applied. Nothing has been deleted yet; a suspended membership is deleted {time} after the suspension. To ask about it, or for a copy of its data, write to privacy@portofoliu.app.':
    'O suspendare are efect imediat: toate sesiunile deschise s-au închis în momentul aplicării. Nimic nu a fost șters încă; un cont suspendat este șters la {time} după suspendare. Pentru întrebări sau pentru o copie a datelor, scrie la privacy@portofoliu.app.',
  month: 'lună',
  months: 'luni',
  'The new password is in place, but this membership is suspended, so it cannot be used.':
    'Parola nouă este salvată, dar contul de membru este suspendat, deci nu poate fi folosită.',
  'A password change does not lift a suspension. Every session the membership had is closed.':
    'Schimbarea parolei nu ridică o suspendare. Toate sesiunile contului sunt închise.',

  // lib/alert-health.ts
  'There is no buy zone on this note, so this alert has nothing to compare a price against.':
    'Nota nu are zonă de cumpărare, deci alerta nu are cu ce compara prețul.',
  'The zone is written in {written} and the latest price is in {quote}, so this alert cannot fire.':
    'Zona este în {written}, iar ultimul preț este în {quote}, deci alerta nu se poate declanșa.',
  'This alert is written in {written} and the latest price is in {quote}, so it cannot fire.':
    'Alerta este în {written}, iar ultimul preț este în {quote}, deci nu se poate declanșa.',
  'The price is already below this level. The alert fires the next time the price rises above it and falls back below.':
    'Prețul este deja sub prag. Alerta se declanșează după ce prețul urcă peste el și scade din nou.',
  'The price is already above this level. The alert fires the next time the price falls below it and rises back above.':
    'Prețul este deja peste prag. Alerta se declanșează după ce prețul scade sub el și urcă din nou.',
  'That alert is already on this {noun}.': 'Această {noun} are deja alerta respectivă.',

  // lib/alerts.server.ts
  'That alert was not saved.': 'Alerta nu a fost salvată.',
  'That alert could not be cleared from the inbox.': 'Alerta nu a putut fi scoasă din listă.',
  'That confirmation was not saved.': 'Confirmarea nu a fost salvată.',
  'A buy zone is written on a research note, so its alert belongs there.':
    'Zona de cumpărare se scrie într-o notă de cercetare, deci alerta ei stă acolo.',
  'Pick one of the price rules.': 'Alege una dintre regulile de preț.',
  'There is no buy zone on this note to confirm.': 'Nota nu are o zonă de cumpărare de confirmat.',
  'This note carries no valuation, so there is nothing to confirm the zone against.':
    'Nota nu are o evaluare, deci zona nu are cu ce fi confirmată.',

  // lib/alerts.ts
  'Alerts could not be read just now. Nothing has been lost.':
    'Alertele nu au putut fi citite acum. Nimic nu s-a pierdut.',
  'at an unknown time': 'la o oră necunoscută',
  'Alerts when the price enters the buy zone.': 'Anunță când prețul intră în zona de cumpărare.',
  'Alerts when the price crosses above {threshold}.': 'Anunță când prețul urcă peste {threshold}.',
  'Alerts when the price crosses above a price — no number is written, so it never fires.':
    'Anunță când prețul urcă peste un prag — nu este scris niciun număr, deci nu se declanșează niciodată.',
  'Alerts when the price crosses below {threshold}.': 'Anunță când prețul scade sub {threshold}.',
  'Alerts when the price crosses below a price — no number is written, so it never fires.':
    'Anunță când prețul scade sub un prag — nu este scris niciun număr, deci nu se declanșează niciodată.',
  'Alerts when the price moves more than {threshold} from the previous close.':
    'Anunță când prețul se mișcă cu peste {threshold} față de închiderea precedentă.',
  'Alerts when the price moves more than a % from the previous close — no number is written, so it never fires.':
    'Anunță când prețul se mișcă cu peste un % față de închiderea precedentă — nu este scris niciun număr, deci nu se declanșează niciodată.',
  'at most once a week': 'cel mult o dată pe săptămână',
  'at most once every {time}': 'cel mult o dată la {time}',
  week: 'săptămână',
  weeks: 'săptămâni',
  'at most once a day': 'cel mult o dată pe zi',
  day: 'zi',
  days: 'zile',
  'at most once an hour': 'cel mult o dată pe oră',
  hour: 'oră',
  hours: 'ore',
  '{time} ago': 'acum {time}',
  'just now': 'chiar acum',
  'has not fired yet': 'nu s-a declanșat încă',
  'last fired {ago}': 'declanșată ultima dată {ago}',
  'This note carries no symbol, so there is no price to watch it against.':
    'Nota nu are simbol, deci nu există un preț de urmărit.',
  'This holding has no price feed, so there is no price to watch it against.':
    'Deținerea nu are preț automat, deci nu există un preț de urmărit.',
  'This holding is closed, so its alerts no longer run. Reopen it to watch the price again.':
    'Deținerea este închisă, deci alertele ei nu mai rulează. Redeschide-o ca să urmărești din nou prețul.',
  'This holding is marked delisted, so no new price comes in. Change its status to watch the price again.':
    'Deținerea este marcată ca delistată, deci nu mai vine niciun preț. Schimbă-i starea ca să urmărești din nou prețul.',
  note: 'notă',
  'Write a buy zone first and this alert can watch the price against it.':
    'Scrie întâi o zonă de cumpărare, apoi alerta poate urmări prețul față de ea.',
  '{symbol} entered the buy zone at {price}': '{symbol} a intrat în zona de cumpărare, la {price}',
  '{symbol} crossed above {value} at {price}': '{symbol} a urcat peste {value}, la {price}',
  '{symbol} crossed below {value} at {price}': '{symbol} a scăzut sub {value}, la {price}',
  '{symbol} moved {value}% from the previous close, at {price}':
    '{symbol} s-a mișcat cu {value}% față de închiderea precedentă, la {price}',

  // lib/api-keys.ts
  'A key lets a program or an assistant use your ledger without your password. Whatever it may do, it reaches your ledger and no other.':
    'Cu o cheie, un program sau un asistent îți folosește registrul fără parola ta. Orice ar avea voie să facă, ajunge doar la registrul tău.',
  'This is the only time the key is shown. Copy it now. Nobody can read it back later, not even the administrator.':
    'Cheia este afișată doar acum. Copiaz-o. Nimeni nu o mai poate citi mai târziu, nici măcar administratorul.',
  'The key stops working at once. Anything that uses it is refused from then on.':
    'Cheia nu mai funcționează imediat. Tot ce o folosește este refuzat de acum înainte.',
  'Connected application': 'Aplicație conectată',
  'A key marked as a connected application was created when you approved a connection. Remove it and that application is disconnected at once. There is nothing else to disconnect.':
    'O cheie marcată ca aplicație conectată a fost creată când ai aprobat o conexiune. Dacă o elimini, aplicația este deconectată imediat. Nu mai ai nimic altceva de deconectat.',
  'Last use is recorded at most once every five minutes. A key used a moment ago may still say never used.':
    'Ultima folosire se notează cel mult o dată la cinci minute. O cheie folosită chiar acum poate apărea încă drept nefolosită.',
  'What this key is for': 'La ce folosește cheia',
  'What it may do': 'Ce are voie să facă',
  'Unknown scope. Remove this key if you do not know what it is for.':
    'Acces necunoscut. Elimină cheia dacă nu știi la ce folosește.',
  'Give the key a name, so you can tell it from the others later.':
    'Dă-i cheii un nume, ca să o deosebești mai târziu de celelalte.',
  'A key is read only, or read and write.':
    'O cheie este doar pentru citire sau pentru citire și scriere.',
  'No operations today': 'Nicio operațiune azi',
  '1 operation today': '1 operațiune azi',
  '{number} operations today': '{number:de} operațiuni azi',
  '{plan} plan: {burst} requests a minute, {daily} operations a day. You have used {used} today. The count resets at midnight UTC. Plans are set by hand, so there is nothing to buy.':
    'Planul {plan}: {burst:de} cereri pe minut, {daily:de} operațiuni pe zi. Ai folosit {used} azi. Numărătoarea o ia de la capăt la miezul nopții UTC. Planurile sunt stabilite manual, deci nu ai nimic de cumpărat.',
  'Use at most {most} characters.': 'Folosește cel mult {most:de} caractere.',

  // lib/assistant.ts
  'Set up once': 'Configurezi o singură dată',
  'Connect your assistant': 'Conectează-ți asistentul',
  'Connect Claude, ChatGPT or another MCP assistant once. Then tell it what you own and owe, and it records it here. Portofoliu keeps the record and shows the totals.':
    'Conectează o dată Claude, ChatGPT sau alt asistent MCP. Apoi spune-i ce deții și ce datorezi, iar el notează aici. Portofoliu ține evidența și arată totalurile.',
  'Server address': 'Adresa serverului',
  'Paste this address where Claude asks for the connector URL.':
    'Lipește această adresă unde Claude cere adresa URL a conectorului.',
  Copy: 'Copiază',
  Copied: 'Copiat',
  'Open Portofoliu in the Claude Connectors directory':
    'Deschide Portofoliu în catalogul de conectori Claude',
  'Portofoliu is listed in the official Claude Connectors directory. Open it there, choose Connect, sign in to Portofoliu and approve.':
    'Portofoliu este în catalogul oficial de conectori Claude. Deschide-l acolo, alege Connect, intră în contul Portofoliu și aprobă.',
  'Or add it manually in Claude': 'Sau adaugă-l manual în Claude',
  'Open the connector settings.': 'Deschide setările pentru conectori.',
  'In claude.ai or the Claude desktop app, open Customize (or Settings), then Connectors. Choose Add custom connector.':
    'În claude.ai sau în aplicația Claude pentru desktop, deschide Customize (sau Settings), apoi Connectors. Alege Add custom connector.',
  'Name it, paste the address and add.': 'Dă-i un nume, lipește adresa și adaugă.',
  'Name: Portofoliu. MCP server URL: the address above. Continue, leave the detected OAuth client settings (automatic registration or CIMD, and Sign in now when shown) unchanged, and confirm with Add.':
    'Nume: Portofoliu. Adresa URL a serverului MCP: cea de mai sus. Continuă, lasă neschimbate setările OAuth detectate (înregistrare automată sau CIMD, și Sign in now când apare) și confirmă cu Add.',
  'Connect and approve.': 'Conectează și aprobă.',
  'Choose Connect next to Portofoliu if sign-in does not start automatically. Claude opens Portofoliu. Sign in if asked, review the approval screen, then approve.':
    'Alege Connect lângă Portofoliu dacă autentificarea nu pornește singură. Claude deschide Portofoliu. Intră în cont dacă ți se cere, citește ecranul de aprobare, apoi aprobă.',
  'Ask in a chat.': 'Întreabă într-o conversație.',
  'Start a new chat. If Portofoliu is off in the tools menu, turn it on. Then type a request.':
    'Începe o conversație nouă. Dacă Portofoliu este oprit în meniul de instrumente, pornește-l. Apoi scrie o cerere.',
  'A connector added on claude.ai is also in the Claude desktop app, on the same Claude account. Add it once.':
    'Un conector adăugat pe claude.ai apare și în aplicația Claude pentru desktop, în același cont Claude. Îl adaugi o singură dată.',
  'When Claude asks to read and write, the approval screen lets you allow reading and writing, allow reading only, or decline.':
    'Când Claude cere să citească și să scrie, pe ecranul de aprobare poți permite citirea și scrierea, doar citirea, sau poți refuza.',
  'What Claude can do': 'Ce poate face Claude',
  'Read your net worth and daily history, accounts, holdings and debts, transactions and returns, the sectors, countries and companies you own, exchange rates, research notes in full, your calendar, price alerts and the price fetch log.':
    'Citește averea netă și istoricul zilnic, conturile, deținerile și datoriile, tranzacțiile și randamentele, sectoarele, țările și companiile pe care le deții, cursurile valutare, notele de cercetare complete, calendarul, alertele de preț și jurnalul prețurilor.',
  'With read and write: create and update accounts, holdings and debts, transactions, calendar entries, research notes (including the thesis, bull and bear case) and price alerts, set your allocation targets, import holdings and past transactions from a statement, and delete price alerts with confirmation.':
    'Cu citire și scriere: creează și modifică conturi, dețineri și datorii, tranzacții, evenimente din calendar, note de cercetare (inclusiv teza și scenariile optimist și pesimist) și alerte de preț, stabilește țintele de alocare, importă dețineri și tranzacții din trecut dintr-un extras și șterge alerte de preț, cu confirmare.',
  'It cannot move money. It cannot reach any other member’s ledger.':
    'Nu poate muta bani. Nu poate ajunge la registrul altui membru.',
  'Things to ask': 'Ce poți cere',
  'Record my mortgage: 180,000 EUR owed.': 'Notează creditul meu ipotecar: 180.000 EUR de plată.',
  'Add 40 shares of ASML in my DEGIRO account.': 'Adaugă 40 de acțiuni ASML în contul meu DEGIRO.',
  'I sold 10 VWCE yesterday for 1,250 EUR. What did I earn on it?':
    'Am vândut ieri 10 VWCE cu 1.250 EUR. Cât am câștigat?',
  'Note on ASML: buy below 600 EUR. Alert me when it gets there.':
    'Notă despre ASML: cumpăr sub 600 EUR. Anunță-mă când ajunge acolo.',
  'What is my net worth, and which holdings have no price?':
    'Care este averea mea netă și ce dețineri nu au preț?',
  Disconnect: 'Deconectare',
  'Open Settings. Under API keys, the connection is the key marked Connected application. Choose Remove, then confirm. Claude loses access at once. Removing the connector in Claude ends the key too.':
    'Deschide Setările. La cheile API, conexiunea este cheia marcată Aplicație conectată. Alege Elimină, apoi confirmă. Claude pierde accesul imediat. Dacă elimini conectorul în Claude, dispare și cheia.',
  'Open Settings': 'Deschide Setările',
  'An AI assistant is connected to your membership. The key is listed in Settings under API keys.':
    'Un asistent AI este conectat la contul tău. Cheia lui este în Setări, la cheile API.',
  'Works with Claude, ChatGPT and other MCP clients that support remote Streamable HTTP with OAuth.':
    'Funcționează cu Claude, ChatGPT și alți clienți MCP care acceptă Streamable HTTP la distanță, cu OAuth.',
  'Connect Claude, ChatGPT or another MCP assistant to your membership. It records holdings, debts, transactions, accounts, research notes, calendar events, price alerts and allocation targets when you ask.':
    'Conectează Claude, ChatGPT sau alt asistent MCP la contul tău. La cererea ta, notează dețineri, datorii, tranzacții, conturi, note de cercetare, evenimente, alerte de preț și ținte de alocare.',
  'An AI assistant is connected. The key is listed under API keys below.':
    'Un asistent AI este conectat. Cheia lui este mai jos, la cheile API.',

  // lib/categories.ts
  'Stocks and funds': 'Acțiuni și fonduri',
  Property: 'Proprietăți',
  Bonds: 'Obligațiuni',
  Gold: 'Aur',
  Cash: 'Numerar',
  Crypto: 'Cripto',
  Other: 'Altele',

  // lib/checklist-templates.server.ts
  'The starter templates could not be added.': 'Șabloanele de început nu au putut fi adăugate.',

  // lib/checklist-templates.ts
  'Checklist {id}': 'Lista de verificare {id}',

  // lib/cms-auth.server.ts
  'Enter the code from your authenticator app to finish signing in.':
    'Scrie codul din aplicația de autentificare ca să termini.',
  'We could not reach the sign-in service. Nothing was changed. Try again in a moment.':
    'Serviciul de autentificare nu a putut fi contactat. Nimic nu s-a schimbat. Încearcă din nou peste câteva momente.',
  'Wrong email or password.': 'Adresa de e-mail sau parola este greșită.',
  'Confirm your email address first. For a new link, choose “Forgotten your password?” and enter your address.':
    'Confirmă mai întâi adresa de e-mail. Pentru un link nou, alege „Ai uitat parola?” și scrie adresa.',

  // lib/cms-docs.server.ts
  'Holding {id}': 'Deținerea {id}',
  'Account {id}': 'Contul {id}',
  'Research {id}': 'Nota {id}',
  '{name} (archived)': '{name} (arhivat)',

  // lib/cms-read.server.ts
  'You were signed out. Sign in again in another tab, then save.':
    'Sesiunea s-a încheiat. Autentifică-te din nou în altă filă, apoi salvează.',
  'Your ledger did not answer, so this may not have been saved. What you typed is still here. Try again in a moment.':
    'Registrul nu a răspuns, deci este posibil să nu se fi salvat. Ce ai scris este încă aici. Încearcă din nou peste câteva momente.',

  // lib/cms-read.ts
  'You are signed in and your session is fine. You are not allowed to see this, so reloading will not change the answer.':
    'Sesiunea ta este în regulă. Nu ai voie să vezi această pagină, deci reîncărcarea nu schimbă răspunsul.',
  'Your ledger could not be reached just now. You are still signed in, and nothing was changed. Reload in a moment.':
    'Registrul nu a putut fi accesat acum. Sesiunea ta este în continuare deschisă și nimic nu s-a schimbat. Reîncarcă pagina peste câteva momente.',

  // lib/connect.ts
  'Approve this connection?': 'Aprobi această conexiune?',
  'Connection request': 'Cerere de conectare',
  'An application asks to connect to your ledger. Check the two facts below before you approve.':
    'O aplicație cere să se conecteze la registrul tău. Verifică cele două informații de mai jos înainte să aprobi.',
  'Name it gave': 'Numele pe care și l-a dat',
  'Any application can give any name, including one you trust. Portofoliu checked the address below, not the name.':
    'Orice aplicație își poate da orice nume, inclusiv unul în care ai încredere. Portofoliu a verificat adresa de mai jos, nu numele.',
  'Checked address': 'Adresa verificată',
  'Approving sends the key to this address and to no other. Decline if you do not know this address, or if it is not where you started.':
    'Dacă aprobi, cheia este trimisă la această adresă și la nicio alta. Refuză dacă nu o cunoști sau dacă nu de acolo ai pornit.',
  'What you grant': 'Ce permiți',
  'It can': 'Poate',
  'It cannot': 'Nu poate',
  'Read your ledger': 'Citește registrul tău',
  'Net worth and daily history, accounts, holdings and debts, transactions, exchange rates, research notes, your current methodology, calendar, price alerts and the price fetch log. (The underlying API key belongs strictly to your own membership.)':
    'Averea netă și istoricul zilnic, conturile, deținerile și datoriile, tranzacțiile, cursurile valutare, notele de cercetare, metodologia curentă, calendarul, alertele de preț și jurnalul prețurilor. (Cheia API aparține strict contului tău.)',
  'Create and update holdings, transactions, accounts, research notes, calendar events, price alerts and allocation targets':
    'Creează și modifică dețineri, tranzacții, conturi, note de cercetare, evenimente, alerte de preț și ținte de alocare',
  'Price alerts can be deleted, with explicit confirmation, and allocation targets can be removed. Nothing else is ever deleted this way.':
    'Alertele de preț pot fi șterse, cu confirmare explicită, iar țintele de alocare pot fi eliminate. Nimic altceva nu se șterge pe această cale.',
  'Change or delete anything': 'Modifica sau șterge ceva',
  'Reach any other member’s ledger': 'Ajunge la registrul altui membru',
  'Move money. Nothing in Portofoliu can.': 'Muta bani. Nimic din Portofoliu nu poate.',
  'Signed in as': 'Contul folosit',
  'Approve the connection': 'Aprobă conexiunea',
  'Allow read and write': 'Permite citirea și scrierea',
  'Allow read only': 'Permite doar citirea',
  'Approving…': 'Se aprobă…',
  Decline: 'Refuză',
  'Declining…': 'Se refuză…',
  'It asked to read and write. Allow read only and it can read your ledger but change nothing.':
    'A cerut să citească și să scrie. Dacă permiți doar citirea, îți poate citi registrul, dar nu poate schimba nimic.',
  'You signed in more than an hour ago, so approving asks for your password.':
    'Te-ai autentificat acum mai bine de o oră, deci aprobarea îți cere parola.',
  'You signed in more than an hour ago, so approving asks you to sign in again. You come back to this request afterwards.':
    'Te-ai autentificat acum mai bine de o oră, deci aprobarea îți cere să te autentifici din nou. După aceea revii la această cerere.',
  'Type the password you use now.': 'Scrie parola pe care o folosești acum.',
  'That is not the password you have now.': 'Aceasta nu este parola ta actuală.',
  'Portofoliu could not approve this connection just now. Nothing was connected. Try again in a moment.':
    'Portofoliu nu a putut aproba conexiunea acum. Nimic nu a fost conectat. Încearcă din nou peste câteva momente.',
  'Connection approved': 'Conexiune aprobată',
  'Portofoliu is sending read-only access to {host}. You can close this tab and go back to the application. Settings lists the connection under API keys.':
    'Portofoliu trimite către {host} acces doar pentru citire. Poți închide fila și te poți întoarce la aplicație. Conexiunea apare în Setări, la cheile API.',
  'Portofoliu is sending read and write access to {host}. You can close this tab and go back to the application. Settings lists the connection under API keys.':
    'Portofoliu trimite către {host} acces pentru citire și scriere. Poți închide fila și te poți întoarce la aplicație. Conexiunea apare în Setări, la cheile API.',
  'Connection declined': 'Conexiune refuzată',
  'Nothing was connected and no key was created. The application has been told. You can close this tab.':
    'Nimic nu a fost conectat și nicio cheie nu a fost creată. Aplicația a fost anunțată. Poți închide fila.',
  'Connecting again replaces this assistant’s earlier connection. If it is still in use somewhere else, such as another device, that one stops working.':
    'O nouă conectare o înlocuiește pe cea anterioară a acestui asistent. Dacă aceea este folosită în altă parte, de exemplu pe alt dispozitiv, nu va mai funcționa.',
  'Approving creates a key on your membership. Settings lists it under API keys as a connected application. Remove that key and the connection ends at once.':
    'Aprobarea creează o cheie în contul tău. Ea apare în Setări, la cheile API, ca aplicație conectată. Dacă o elimini, conexiunea se încheie imediat.',
  'This request cannot be read': 'Cererea nu poate fi citită',
  'Portofoliu did not sign this request, or the request is more than {time} old. Nothing was connected and no key was created. Start again from the application that sent you here.':
    'Portofoliu nu a semnat această cerere sau cererea este mai veche de {time}. Nimic nu a fost conectat și nicio cheie nu a fost creată. Începe din nou din aplicația care te-a trimis aici.',
  minute: 'minut',
  minutes: 'minute',

  // lib/dividends.server.ts
  'That dividend is no longer in the list. Nothing was changed.':
    'Dividendul nu mai este în listă. Nimic nu s-a schimbat.',

  // lib/event-fields.ts
  'Earnings, ex-dividend, AGM and guidance belong to something — name the holding or the note they concern.':
    'Rezultatele, ex-dividendele, adunările generale și prognozele țin de ceva: alege deținerea sau nota la care se referă.',
  'Nothing in particular': 'Nimic anume',
  '{name} (closed)': '{name} (închisă)',
  'Research notes': 'Note de cercetare',
  'Give the event a name.': 'Dă-i evenimentului un nume.',
  'Pick the day this event belongs to.': 'Alege ziua acestui eveniment.',
  '{type} events belong to something — link a holding or a research note.':
    '{type}: evenimentul ține de ceva. Alege o deținere sau o notă de cercetare.',

  // lib/exposure.ts
  'Not known': 'Necunoscut',
  sector: 'sector',
  Sectors: 'Sectoare',
  country: 'țară',
  Countries: 'Țări',
  'No sector is known by the name in “{line}”.': 'Niciun sector nu are numele din „{line}”.',
  'No country is known by the name in “{line}”.': 'Nicio țară nu are numele din „{line}”.',
  '“{line}” needs a percentage between 0 and 100.':
    '„{line}” are nevoie de un procent între 0 și 100.',
  '“{line}” has more than one number. Keep only its percentage.':
    '„{line}” are mai multe numere. Păstrează doar procentul.',
  '“{line}” is there twice.': '„{line}” apare de două ori.',
  'These add up to {sum}%, which is more than the whole.':
    'Acestea însumează {sum}%, mai mult decât întregul.',
  'Another holding of this symbol has this list. Clear it there.':
    'Lista aparține altei dețineri cu același simbol. Șterge-o acolo.',

  // lib/formats.ts
  'no symbol': 'fără simbol',
  'no price': 'fără preț',
  'stale price': 'preț vechi',
  'no FX rate': 'fără curs valutar',
  'stale FX rate': 'curs valutar vechi',
  'no manual value': 'fără valoare manuală',
  'stale manual value': 'valoare manuală veche',
  'undated manual value': 'valoare manuală fără dată',
  'invalid unit multiplier': 'multiplicator greșit',
  'trading suspended': 'tranzacționare suspendată',
  delisted: 'delistată',
  owed: 'datorat',

  // lib/fund-file.server.ts
  'Choose the file with what the fund holds.': 'Alege fișierul cu deținerile fondului.',
  'No list of holdings was found in that file. It needs a column with the weight of each, and one with its sector or country.':
    'În acel fișier nu s-a găsit o listă de dețineri. Trebuie să aibă o coloană cu ponderea fiecăreia și una cu sectorul sau țara.',
  'Some lines in that file have a weight that cannot be read, so nothing was read from it. A file saved as Excel often works better.':
    'Unele rânduri din acel fișier au o pondere care nu poate fi citită, așa că nu s-a citit nimic din el. Un fișier salvat ca Excel merge adesea mai bine.',
  'No sector or country in that file is known by its name, so nothing was read.':
    'Niciun sector sau țară din acel fișier nu este recunoscut după nume, așa că nu s-a citit nimic.',
  'The weights in that file do not add up to a whole fund, so nothing was read from it.':
    'Ponderile din acel fișier nu alcătuiesc un fond întreg, așa că nu s-a citit nimic din el.',

  // lib/guard.server.ts
  'Too many attempts from this connection. Wait a minute and try again.':
    'Prea multe încercări de pe această conexiune. Așteaptă un minut și încearcă din nou.',
  'This form was submitted from somewhere else and was refused.':
    'Formularul a fost trimis din altă parte și a fost refuzat.',
  'Too many people are doing this at once. Wait a minute and try again.':
    'Prea multe persoane fac asta în același timp. Așteaptă un minut și încearcă din nou.',
  'This address has been tried several times in the last minute. Complete the human check, then sign in again.':
    'Adresa a fost încercată de mai multe ori în ultimul minut. Termină verificarea, apoi autentifică-te din nou.',

  // lib/history.ts
  '30 days': '30 de zile',
  'Year to date': 'Anul curent',
  '1 year': '1 an',

  // lib/holdings-data.ts
  'Not valued': 'Fără valoare',
  Archived: 'Arhivat',

  // lib/holdings-import.ts
  'Cost per unit': 'Cost pe unitate',
  'Total cost': 'Cost total',
  'Pick one': 'Alege una',
  'Some figures can be read two ways: 1.500 is a thousand and a half, or one and a half. Pick how numbers look in this list, then check again.':
    'Unele cifre pot fi citite în două feluri: 1.500 este o mie cinci sute sau unu și jumătate. Alege cum arată numerele din listă, apoi verifică din nou.',
  'This row has no name and no symbol.': 'Rândul nu are nici nume, nici simbol.',
  'The kind could not be read.': 'Tipul nu a putut fi citit.',
  'The quantity is missing or could not be read.': 'Cantitatea lipsește sau nu a putut fi citită.',
  'The cost could not be read, or its currency is not supported.':
    'Costul nu a putut fi citit sau moneda lui nu este acceptată.',
  'A holding without a symbol needs a value in a supported currency.':
    'O deținere fără simbol are nevoie de o valoare într-o monedă acceptată.',
  'A debt has no symbol. Leave the symbol empty.': 'O datorie nu are simbol. Lasă simbolul gol.',
  'Another row is the same holding. Leave one out, or join them in the file.':
    'Alt rând este aceeași deținere. Lasă unul deoparte sau unește-le în fișier.',
  'Two holdings in this account match this row. Edit the right one by hand.':
    'Două dețineri din acest cont se potrivesc cu rândul. Modific-o manual pe cea corectă.',
  'No price source knows this symbol. Many need an exchange ending, such as VWCE.DE.':
    'Nicio sursă de prețuri nu cunoaște acest simbol. Multe au nevoie de terminația bursei, ca VWCE.DE.',
  'Choose a file or paste a list with one holding on each row.':
    'Alege un fișier sau lipește o listă cu câte o deținere pe rând.',
  'Every row is left out. Tick at least one to import it.':
    'Toate rândurile sunt lăsate deoparte. Bifează cel puțin unul ca să îl imporți.',
  'That list has {count} rows, and one import takes {MAX_IMPORT_ROWS}. Split it into smaller files.':
    'Lista are {count:de} rânduri, iar un import acceptă {MAX_IMPORT_ROWS}. Împarte-o în fișiere mai mici.',
  'Kind not given': 'Tip neprecizat',
  'Not in the list': 'Nu este în listă',
  'new holding': 'deținere nouă',
  'new holdings': 'dețineri noi',
  change: 'modificare',
  changes: 'modificări',
  'already up to date': 'deja la zi',
  'row to fix or leave out': 'rând de corectat sau de lăsat deoparte',
  'rows to fix or leave out': 'rânduri de corectat sau de lăsat deoparte',
  'Imported {count}. New prices are on their way.':
    'Import reușit: {count}. Prețurile noi sunt pe drum.',

  // components/isin-lookup.tsx
  'Find symbols by ISIN': 'Găsește simbolurile după ISIN',
  '“Find symbols by ISIN” sends only the ISIN codes of these rows to Yahoo Finance and fills in the symbols it knows.':
    '„Găsește simbolurile după ISIN” trimite la Yahoo Finance doar codurile ISIN ale acestor rânduri și completează simbolurile pe care le cunoaște.',
  'Found: {listing}': 'Găsit: {listing}',
  'No listing found for this ISIN. Type the symbol.':
    'Nu s-a găsit nicio listare pentru acest ISIN. Scrie simbolul.',
  'Several listings: {symbols}. Type the one you hold.':
    'Mai multe listări: {symbols}. Scrie-o pe cea pe care o deții.',
  'Symbols found: {found}. Check that each one is the listing you hold.':
    'Simboluri găsite: {found}. Verifică dacă fiecare este listarea pe care o deții.',
  'No new symbol was found.': 'Nu s-a găsit niciun simbol nou.',
  'The rows are read from other columns now. Check them, then press “Find symbols by ISIN” again.':
    'Rândurile se citesc acum din alte coloane. Verifică-le, apoi apasă din nou „Găsește simbolurile după ISIN”.',
  'Yahoo Finance did not answer for {count}. Try again, or type them yourself.':
    'Yahoo Finance nu a răspuns pentru {count}. Încearcă din nou sau scrie simbolurile.',
  'Still to look up: {count}. Wait a minute and press the button again.':
    'Mai sunt de căutat: {count}. Așteaptă un minut și apasă din nou butonul.',
  ISINs: 'coduri ISIN',

  // lib/instruments.server.ts
  'Type at least two characters.': 'Scrie cel puțin două caractere.',
  'Search with 60 characters or fewer.': 'Caută cu cel mult 60 de caractere.',
  'That ISIN has a typing mistake: its last digit does not match the rest.':
    'Codul ISIN are o greșeală de scriere: ultima cifră nu se potrivește cu restul.',
  'Too many searches. Wait a minute and try again.':
    'Prea multe căutări. Așteaptă un minut și încearcă din nou.',

  // lib/ledger-delete.ts
  'price alert': 'alertă de preț',
  'price alerts': 'alerte de preț',
  'calendar entry that belongs to it alone': 'eveniment care ține doar de ea',
  'calendar entries that belong to it alone': 'evenimente care țin doar de ea',
  transaction: 'tranzacție',
  transactions: 'tranzacții',
  'uploaded document': 'document încărcat',
  'uploaded documents': 'documente încărcate',
  'Also deleted: {value}.': 'Se șterg și: {value}.',
  'This deletes it and its saved history for good. There is no undo.':
    'Se șterge definitiv, împreună cu istoricul salvat. Nu poți reveni.',
  'Net worth already recorded for past days stays as it was.':
    'Averea netă înregistrată deja pentru zilele trecute rămâne neschimbată.',

  // lib/ledger-fields.ts
  'Held directly': 'Deținut direct',
  'Enter how many you hold. A priced holding is valued at price × quantity.':
    'Scrie câte unități ai. O deținere cu preț este evaluată la preț × cantitate.',

  // lib/ledger-write.server.ts
  'This was saved somewhere else, perhaps in another tab, after you opened it, so your changes were not saved. They are still in the form below. Save again to replace the newer version with them, or cancel to keep the newer version.':
    'Înregistrarea a fost salvată în altă parte, poate în altă filă, după ce ai deschis-o, deci modificările tale nu s-au salvat. Sunt încă în formularul de mai jos. Salvează din nou ca să înlocuiești versiunea mai nouă sau anulează ca să o păstrezi.',

  // lib/list-upload.server.ts
  'That file is too large. A list can have 512 KB of text, also inside an Excel file, and an Excel file can have 2 MB. Leave out the rows or columns you do not need.':
    'Fișierul este prea mare. O listă poate avea 512 KB de text, și într-un fișier Excel, iar fișierul Excel poate avea 2 MB. Lasă deoparte rândurile sau coloanele de care nu ai nevoie.',
  'That file has headings but no holdings under them, so nothing was read from it.':
    'Fișierul are capete de coloană, dar nicio deținere sub ele, așa că nu s-a citit nimic din el.',
  'That file is too large. The file of a fund can have 4 MB and 20,000 rows.':
    'Fișierul este prea mare. Fișierul unui fond poate avea 4 MB și 20.000 de rânduri.',
  'That file cannot be read. Choose an Excel (.xlsx) or CSV file.':
    'Fișierul nu poate fi citit. Alege un fișier Excel (.xlsx) sau CSV.',
  'That is an older Excel file, or one with a password. Open it in Excel or Google Sheets and save it as .xlsx, without a password.':
    'Este un fișier Excel mai vechi sau unul cu parolă. Deschide-l în Excel sau Google Sheets și salvează-l ca .xlsx, fără parolă.',
  'This PDF was not read. Choose it again, or download the list as Excel or CSV.':
    'PDF-ul nu a fost citit. Alege-l din nou sau descarcă lista ca Excel sau CSV.',

  // lib/payload-errors.ts
  'You are not allowed to perform this action.': 'Nu ai voie să faci această acțiune.',
  'That change was not saved. Try again in a moment.':
    'Modificarea nu a fost salvată. Încearcă din nou peste câteva momente.',
  'That change was refused. You are not allowed to make it, so trying again will not help.':
    'Modificarea a fost refuzată. Nu ai voie să o faci, deci nu ajută să încerci din nou.',

  // lib/policy-fields.ts
  Undated: 'Fără dată',
  'Policy {id}': 'Documentul {id}',
  'Policy {parentId}': 'Documentul {parentId}',

  // lib/portfolio.server.ts
  '{value} and {value2} more': '{value} și încă {value2}',
  'One holding was deferred to the next refresh.':
    'O deținere a rămas pentru următoarea actualizare.',
  '{count} deferred to the next refresh.': '{count} în așteptare până la următoarea actualizare.',
  'holding was': 'deținere este',
  'holdings were': 'dețineri sunt',
  'The refresh ran, but some symbols failed. The figures below are the ones that did arrive.':
    'Actualizarea a rulat, dar unele simboluri nu au mers. Cifrele de mai jos sunt cele sosite.',
  'The refresh ran out of time and could not price {named}.{deferred} The figures below are the ones that did arrive.':
    'Actualizarea nu a mai avut timp și nu a găsit prețul pentru {named}.{deferred} Cifrele de mai jos sunt cele sosite.',
  'The refresh ran, but could not price {named}.{deferred} The figures below are the ones that did arrive.':
    'Actualizarea a rulat, dar nu a găsit prețul pentru {named}.{deferred} Cifrele de mai jos sunt cele sosite.',
  'The refresh ran out of time before finishing every holding.{deferred} The figures below are the ones that did arrive.':
    'Actualizarea nu a mai avut timp pentru toate deținerile.{deferred} Cifrele de mai jos sunt cele sosite.',
  'The refresh ran, but {count} held back for safety.{deferred} The figures below are the ones that did arrive.':
    'Actualizarea a rulat, dar {count} în așteptare, din precauție.{deferred} Cifrele de mai jos sunt cele sosite.',
  'one quote was': 'un preț este',
  'quote was': 'preț este',
  'quotes were': 'prețuri sunt',
  'The refresh ran, and {count} deferred to the next refresh. The figures below are the ones that did arrive.':
    'Actualizarea a rulat, iar {count} în așteptare până la următoarea. Cifrele de mai jos sunt cele sosite.',
  'one holding was': 'o deținere este',
  'The refresh ran, but some symbols failed.{deferred} The figures below are the ones that did arrive.':
    'Actualizarea a rulat, dar unele simboluri nu au mers.{deferred} Cifrele de mai jos sunt cele sosite.',
  'Prices refreshed.': 'Prețurile sunt actualizate.',
  'Prices are being refreshed for every account right now. Reload in a minute to see them.':
    'Prețurile se actualizează chiar acum pentru toate conturile. Reîncarcă pagina peste un minut ca să le vezi.',
  'The price refresh was refused ({status}). Nothing was refreshed.':
    'Actualizarea prețurilor a fost refuzată ({status}). Nimic nu s-a actualizat.',
  'Please wait a minute before refreshing prices again.':
    'Așteaptă un minut înainte să actualizezi din nou prețurile.',
  'Refresh does nothing in dev. Set PRICES_DEV_URL in apps/web/.dev.vars to aim it at a running prices worker.':
    'Actualizarea nu face nimic în dezvoltare. Setează PRICES_DEV_URL în apps/web/.dev.vars către un worker de prețuri pornit.',
  'The price refresh is not set up on this server. Nothing was refreshed.':
    'Actualizarea prețurilor nu este configurată pe acest server. Nimic nu s-a actualizat.',
  'The price refresh timed out. Prices may still arrive — reload in a minute to check.':
    'Actualizarea prețurilor a durat prea mult. Prețurile pot sosi totuși: reîncarcă pagina peste un minut.',
  'The price refresh could not be reached. Nothing was refreshed.':
    'Serviciul de prețuri nu a putut fi contactat. Nimic nu s-a actualizat.',

  // lib/research-detail.ts
  'The zone now carries the current valuation.': 'Zona are acum evaluarea curentă.',
  'The zone now carries the current valuation. The buy zone alert is live again.':
    'Zona are acum evaluarea curentă. Alerta pentru zona de cumpărare este din nou activă.',
  '{symbol} could not be checked because price sources were unreachable — double-check the symbol if no price arrives.':
    '{symbol} nu a putut fi verificat, fiindcă sursele de prețuri nu au răspuns. Verifică simbolul dacă nu vine niciun preț.',
  'Filed {company}.{warning}': 'Nota pentru {company} este salvată.{warning}',
  'Saved {company}.{warning}': 'Modificările pentru {company} sunt salvate.{warning}',
  'Deleted a document from {company}.': 'Un document de la {company} a fost șters.',
  'Attached the document to {company}.': 'Documentul a fost atașat la {company}.',
  'Logged an update to {company}.': 'Actualizarea pentru {company} este salvată.',
  ' — the latest price is in {quoteCurrency}, so the two are not compared.':
    ' — ultimul preț este în {quoteCurrency}, deci cele două nu sunt comparate.',
  ' — this note carries no symbol, so nothing is compared.':
    ' — nota nu are simbol, deci nu se compară nimic.',
  ' — no price for {quoteSymbol} has arrived yet, so nothing is compared.':
    ' — nu a venit încă un preț pentru {quoteSymbol}, deci nu se compară nimic.',
  Untitled: 'Fără titlu',

  // lib/research-fields.ts
  Thesis: 'Teză',
  'Bull case': 'Scenariu optimist',
  'Bear case': 'Scenariu pesimist',
  'Why this business, in your own words. A blank line starts a new paragraph.':
    'De ce această afacere, în cuvintele tale. Un rând gol începe un paragraf nou.',
  'What has to go right, and what it is worth if it does.':
    'Ce trebuie să meargă bine și cât valorează atunci.',
  'What would break the thesis, honestly stated.': 'Ce ar contrazice teza, spus cinstit.',
  'Per share. The gap to the latest price becomes the margin of safety.':
    'Pe acțiune. Diferența față de ultimul preț devine marja de siguranță.',
  '{VALUE_HINT} London prices are kept in pounds, not pence: 900p is 9.00 GBP.':
    '{VALUE_HINT} Prețurile de la Londra sunt ținute în lire, nu în pence: 900p înseamnă 9,00 GBP.',
  'London prices are kept in pounds: a value typed in pence is a hundred times too high.':
    'Prețurile de la Londra sunt ținute în lire: o valoare scrisă în pence este de o sută de ori prea mare.',
  'The value per share is more than {times} times the latest price. Check it is per share and in the price’s currency.':
    'Valoarea pe acțiune este de peste {times:de} ori mai mare decât ultimul preț. Verifică dacă este pe acțiune și în moneda prețului.',
  'One line on why the value moved — it is recorded in the note’s timeline.':
    'O propoziție despre motivul schimbării: rămâne în istoricul notei.',
  "This section carries formatting the in-app editor can't hold yet, so it stays as written.":
    'Această secțiune are formatare pe care editorul de aici nu o poate păstra încă, deci rămâne cum este scrisă.',
  'FCF yield': 'Randament FCF',
  'Revenue CAGR 5y': 'CAGR venituri, 5 ani',
  'Owner earnings': 'Profitul proprietarului',
  'FCF yield %': 'Randament FCF %',
  'Debt / EBITDA': 'Datorie / EBITDA',
  'With ChatGPT': 'Cu ChatGPT',
  'Debt/EBITDA': 'Datorie/EBITDA',
  'The sectors, countries and companies you own, also through your funds.':
    'Sectoarele, țările și companiile pe care le deții, inclusiv prin fonduri.',
  'Tax, counted with the dividend or interest it was kept back from.':
    'Impozit, socotit împreună cu dividendul sau dobânda din care a fost reținut.',
  'Revenue CAGR 5y %': 'CAGR venituri, 5 ani %',
  'Owner earnings yield %': 'Randamentul profitului proprietarului %',

  // lib/research-list.ts
  'Against the probability-weighted scenario value':
    'Față de valoarea scenariilor, ponderată cu probabilitățile',
  'Against the value per share': 'Față de valoarea pe acțiune',

  // lib/research-scenarios.ts
  Base: 'De bază',
  Bull: 'Optimist',
  'Scenario {value}': 'Scenariul {value}',

  // lib/research-write.server.ts
  'That tag could not be created.': 'Eticheta nu a putut fi creată.',
  'That file is too large. Files up to 25 MB.':
    'Fișierul este prea mare. Fișiere de până la 25 MB.',
  'That update was not saved.': 'Actualizarea nu a fost salvată.',
  'That update was not saved, because the note kept changing at the same time. Add it again.':
    'Actualizarea nu a fost salvată, fiindcă nota se tot schimba în același timp. Adaug-o din nou.',
  'Write the update before adding it.': 'Scrie actualizarea înainte să o adaugi.',
  'Pick the day this update belongs to.': 'Alege ziua acestei actualizări.',
  'Price at the time: {reason}': 'Prețul de atunci: {reason}',
  'Those scenarios were not saved.': 'Scenariile nu au fost salvate.',
  'That upload was not saved.': 'Încărcarea nu a fost salvată.',
  'The document could not be deleted just now. Nothing was changed.':
    'Documentul nu a putut fi șters acum. Nimic nu s-a schimbat.',
  'Choose a file to attach.': 'Alege un fișier de atașat.',
  'Pick a document type.': 'Alege un tip de document.',
  'The year must sit between 1900 and 2200.': 'Anul trebuie să fie între 1900 și 2200.',

  // lib/seo.ts
  'Portofoliu. A ledger of one’s own: a private record of what you own and owe.':
    'Portofoliu. Registrul tău: o evidență privată a ce ai și ce datorezi.',

  // lib/settings-fields.ts
  'Changing currency starts a fresh trend line. Daily totals are kept per currency.':
    'Dacă schimbi moneda, începe un grafic nou. Totalurile zilnice se păstrează separat pentru fiecare monedă.',
  'Notes keep working; they just lose this label.':
    'Notele rămân; își pierd doar această etichetă.',
  'Your valuation settings were not created when you signed up. Write to {address} and they will be added. This page cannot create them.':
    'Setările de evaluare nu au fost create la înscriere. Scrie la {address} și vor fi adăugate. Pagina aceasta nu le poate crea.',
  'Use a whole number, one or more.': 'Scrie un număr întreg, unu sau mai mult.',
  'A price counts as stale after (minutes)': 'Un preț este vechi după (minute)',
  'Flagged when no refresh has succeeded in this many minutes, even on a closed market.':
    'Marcat când nicio actualizare nu a reușit în acest număr de minute, chiar dacă bursa este închisă.',
  'An exchange rate counts as stale after (hours)': 'Un curs valutar este vechi după (ore)',
  'Flagged when no refresh has succeeded in this many hours, even over a weekend.':
    'Marcat când nicio actualizare nu a reușit în acest număr de ore, chiar și în weekend.',
  'A hand-entered value counts as stale after (days)':
    'O valoare scrisă manual este veche după (zile)',
  'Flagged when you have not updated the value in this many days.':
    'Marcată când nu ai actualizat valoarea în acest număr de zile.',
  'Say the valuation is tracking the price after (revisions)':
    'Spune că evaluarea urmărește prețul după (revizuiri)',
  'How many consecutive revisions must follow the preceding 30-day price move before a note says so. Between 2 and 10.':
    'Câte revizuiri la rând trebuie să urmeze mișcarea prețului din cele 30 de zile dinainte ca nota să o spună. Între 2 și 10.',
  'Point out a valuation that keeps following the price':
    'Semnalează o evaluare care tot urmează prețul',
  'A short line on the note asking you to reread your own reasons. Nothing is hidden either way.':
    'O propoziție scurtă în notă, care te roagă să îți recitești motivele. Oricum, nimic nu este ascuns.',
  'Point estimate measures the gap to the value per share. Expected value uses the probability-weighted scenarios instead, where a note has them.':
    'Estimarea punctuală măsoară diferența față de valoarea pe acțiune. Valoarea așteptată folosește în schimb scenariile ponderate cu probabilitățile, acolo unde nota le are.',
  'Every time, every "today" and every calendar window in the app is shown in this zone.':
    'Fiecare oră, fiecare „azi” și fiecare interval din calendar apar în acest fus orar.',
  'Pick a time zone from the list.': 'Alege un fus orar din listă.',
  'Use a whole number between {least} and {most}.':
    'Scrie un număr întreg între {least} și {most}.',
  'One ZIP file with everything in your ledger: every record in JSON, tables in CSV for a spreadsheet, the saved history of your holdings, research notes and methodology, and every document you uploaded. It is built when you ask and is not kept anywhere.':
    'Un fișier ZIP cu tot ce ai în registru: fiecare înregistrare în JSON, tabele în CSV pentru Excel, istoricul salvat al deținerilor, al notelor și al metodologiei și fiecare document încărcat. Este creat când îl ceri și nu este păstrat nicăieri.',
  'One copy at a time. Wait a minute and download it again.':
    'Câte o copie pe rând. Așteaptă un minut și descarc-o din nou.',
  'The copy could not be built, and nothing was changed. Try again, or write to {address} and a copy will be sent to you.':
    'Copia nu a putut fi creată și nimic nu s-a schimbat. Încearcă din nou sau scrie la {address} și vei primi o copie.',
  'Everything in your ledger goes at once: accounts, holdings, transactions, research notes, documents, calendar entries, alerts, tags and your settings. The live record is deleted immediately, and the backup copies age out on their own, none kept beyond about twelve months.':
    'Tot ce ai în registru se șterge deodată: conturi, dețineri, tranzacții, note de cercetare, documente, evenimente, alerte, etichete și setările tale. Datele active sunt șterse imediat, iar copiile de siguranță expiră singure, cel târziu după aproximativ douăsprezece luni.',
  'Accounts, holdings, transactions, research notes, documents, calendar entries, alerts, tags and settings were deleted, and the session on this browser has ended. Backup copies age out on their own, none kept beyond about twelve months, and nothing reads from them but a disaster recovery. Signing up again starts a new, empty ledger.':
    'Conturile, deținerile, tranzacțiile, notele de cercetare, documentele, evenimentele, alertele, etichetele și setările au fost șterse, iar sesiunea din acest browser s-a încheiat. Copiile de siguranță expiră singure, cel târziu după aproximativ douăsprezece luni, și sunt citite doar la o recuperare după dezastru. Dacă te înscrii din nou, începi cu un registru nou, gol.',
  'Type your email address to confirm': 'Scrie adresa ta de e-mail pentru confirmare',
  'Type the address you sign in with to confirm.':
    'Scrie adresa cu care te autentifici, pentru confirmare.',
  'That is not the address you sign in with, so nothing was deleted.':
    'Nu este adresa cu care te autentifici, deci nimic nu a fost șters.',

  // lib/settings-write.server.ts
  'This session does not name a member, so there is nothing to delete.':
    'Sesiunea nu aparține unui membru, deci nu este nimic de șters.',
  'No key was created. Try again in a moment.':
    'Nicio cheie nu a fost creată. Încearcă din nou peste câteva momente.',
  'A key may have been created, but the answer could not be read, so it is not shown here. Check the list below and remove any key you did not mean to keep.':
    'Este posibil să se fi creat o cheie, dar răspunsul nu a putut fi citit, deci nu apare aici. Verifică lista de mai jos și elimină cheile pe care nu voiai să le păstrezi.',
  'The membership was not deleted. Some of its data may already be gone. Write to {address} before trying again.':
    'Contul de membru nu a fost șters. O parte din date poate fi deja ștearsă. Scrie la {address} înainte să încerci din nou.',
  'A tag needs a name.': 'O etichetă are nevoie de un nume.',

  // lib/social-auth.server.ts
  'This membership is suspended and cannot sign in.':
    'Acest cont de membru este suspendat și nu poate fi folosit.',
  'Registration is full for now.': 'Înscrierile sunt închise deocamdată.',
  'Could not sign in just now. Try again.': 'Autentificarea nu a reușit acum. Încearcă din nou.',
  'Could not complete sign-in just now. Try again.':
    'Autentificarea nu s-a putut încheia acum. Încearcă din nou.',
  'The ledger service could not be reached. Try again in a moment.':
    'Registrul nu a putut fi contactat. Încearcă din nou peste câteva momente.',

  // lib/split-notices.ts
  'That split was already answered, or the holding changed. Nothing was saved.':
    'Ai răspuns deja la această divizare sau deținerea s-a schimbat. Nu s-a salvat nimic.',
  'This holding’s quantity changed after the split was applied, so undoing it automatically would overwrite your later edit. Update the quantity by hand instead.':
    'Cantitatea s-a schimbat după ce divizarea a fost aplicată, deci o anulare automată ar șterge modificarea ta ulterioară. Schimbă tu cantitatea.',
  'This holding’s pre-split quantity could not be verified from version history, so automatic undo is unavailable. Edit the holding’s quantity by hand instead.':
    'Cantitatea dinainte de divizare nu a putut fi confirmată din istoric, deci anularea automată nu este disponibilă. Schimbă tu cantitatea deținerii.',
  'Applying this reverse split would round the holding’s quantity down to 0. Edit the holding’s quantity by hand instead.':
    'Aplicată, această divizare inversă ar rotunji cantitatea la 0. Schimbă tu cantitatea deținerii.',

  // lib/targets.ts
  'Use a share of 100% or less.': 'Folosește o pondere de cel mult 100%.',
  'Use a share of zero or more.': 'Folosește o pondere de zero sau mai mult.',
  'The shares add up to {sum}%. Make them add up to 100%.':
    'Ponderile însumează {sum}%. Adu-le la 100%.',

  // lib/transactions-import.ts
  'Price per unit': 'Preț pe unitate',
  'Total amount': 'Suma totală',
  'Fee to add': 'Comision de adăugat',
  'Not a purchase, sale, dividend, interest or fee.':
    'Nu este o cumpărare, o vânzare, un dividend, o dobândă sau un comision.',
  'The date could not be read, or has not come yet.':
    'Data nu a putut fi citită sau este în viitor.',
  'The amount is missing or could not be read.': 'Suma lipsește sau nu a putut fi citită.',
  'The currency is not supported, or the fee is in another one.':
    'Moneda nu este acceptată sau comisionul este în altă monedă.',
  'Choose a file or paste a list with one transaction on each row.':
    'Alege un fișier sau lipește o listă cu câte o tranzacție pe rând.',
  'Nothing was saved yet, because the list is read in another way since the last check. These are the rows as they are now.':
    'Nu s-a salvat nimic încă, fiindcă lista este citită altfel decât la ultima verificare. Acestea sunt rândurile de acum.',
  'There is nothing new to save in this list.': 'Nu este nimic nou de salvat în această listă.',
  'That list has {count} rows, and one import takes {MAX_TRADE_ROWS}. Split it into smaller files, the oldest first.':
    'Lista are {count:de} rânduri, iar un import acceptă {MAX_TRADE_ROWS}. Împarte-o în fișiere mai mici, începând cu cel mai vechi.',
  'Some dates can be read two ways: 03/04/2025 is in April or in March. Pick how dates look in this list, then check again.':
    'Unele date pot fi citite în două feluri: 03/04/2025 este în aprilie sau în martie. Alege cum arată datele din listă, apoi verifică din nou.',
  'Day first: 31/12/2025': 'Întâi ziua: 31/12/2025',
  'Month first: 12/31/2025': 'Întâi luna: 12/31/2025',
  'Rows without a name': 'Rânduri fără nume',
  'new transaction': 'tranzacție nouă',
  'new transactions': 'tranzacții noi',
  'already recorded': 'deja în registru',
  'row without a holding': 'rând fără deținere',
  'rows without a holding': 'rânduri fără deținere',
  'row that is not imported': 'rând care nu se importă',
  'rows that are not imported': 'rânduri care nu se importă',
  'row left out': 'rând lăsat deoparte',
  'rows left out': 'rânduri lăsate deoparte',
  'Imported {count}. The holdings you already had were not changed.':
    'Import reușit: {count}. Deținerile pe care le aveai nu s-au schimbat.',

  // lib/transactions.server.ts
  'This form was already saved once, with other details. Correct that transaction from the list, or open a new form to record another one.':
    'Formularul a fost deja salvat o dată, cu alte date. Corectează tranzacția din listă sau deschide un formular nou pentru alta.',
  'The transaction is in the list, but its holding has not changed yet. Wait a moment and save again. If this message stays, delete the transaction from the list and record it again.':
    'Tranzacția este în listă, dar deținerea nu s-a schimbat încă. Așteaptă puțin și salvează din nou. Dacă mesajul rămâne, șterge tranzacția din listă și înregistreaz-o din nou.',
  'This row could not be saved. Save again to try once more.':
    'Rândul nu a putut fi salvat. Salvează din nou ca să mai încerci.',
  'Not saved yet: the ledger did not get to it. Save again to finish.':
    'Nesalvat încă: registrul nu a ajuns la el. Salvează din nou ca să termini.',

  // lib/transactions.ts
  'Record what you bought to see the return: every purchase and sale, from the first one.':
    'Înregistrează ce ai cumpărat ca să vezi randamentul: fiecare cumpărare și vânzare, de la prima.',
  'In {currency}. Amounts in another currency are converted at the rate of their day, so exchange rates are part of the return.':
    'În {currency}. Sumele în altă monedă sunt convertite la cursul din ziua lor, deci cursul valutar face parte din randament.',
  'No return is shown because the transactions are in more than one currency, and the exchange rate for one of their days is missing.':
    'Randamentul nu apare, fiindcă tranzacțiile sunt în mai multe monede și lipsește cursul valutar pentru una dintre zile.',
  'No return is shown until you answer the stock split on the Holdings page.':
    'Randamentul nu apare până nu răspunzi la divizarea acțiunii, în pagina Dețineri.',
  'No return is shown because the purchases and sales recorded here do not add up to the quantity of the holding.':
    'Randamentul nu apare, fiindcă cumpărările și vânzările de aici nu dau cantitatea deținută.',
  'No return is shown because the value of this holding was written before the last trade. Edit the holding and enter what it is worth now, or confirm the value it has.':
    'Randamentul nu apare, fiindcă valoarea deținerii a fost scrisă înainte de ultima tranzacție. Modifică deținerea și scrie cât valorează acum sau confirmă valoarea existentă.',
  'No return is shown because the holding has no current value in the currency of its transactions.':
    'Randamentul nu apare, fiindcă deținerea nu are o valoare curentă în moneda tranzacțiilor.',
  'No purchase recorded': 'Nicio cumpărare înregistrată',
  'Transactions in several currencies, without a rate for one of their days':
    'Tranzacții în mai multe monede, fără curs pentru una dintre zile',
  'A stock split waits for your answer on the Holdings page':
    'O divizare de acțiuni așteaptă răspunsul tău în pagina Dețineri',
  'Purchases and sales do not add up to its quantity':
    'Cumpărările și vânzările nu dau cantitatea deținută',
  'Its value was written before the last trade':
    'Valoarea a fost scrisă înainte de ultima tranzacție',
  'No current value': 'Nicio valoare curentă',
  'No exchange rate for today or for one of its days':
    'Lipsește cursul de azi sau cel dintr-una dintre zile',
  'The total you paid, with fees.': 'Totalul plătit, cu tot cu comisioane.',
  'The total you received, after fees.': 'Totalul încasat, după comisioane.',
  'What reached you, after any tax withheld.': 'Cât ai primit, după impozitul reținut.',
  'A fee that is not part of a purchase or a sale.':
    'Un comision care nu ține de o cumpărare sau de o vânzare.',
  'Pick the day it happened.': 'Alege ziua în care a avut loc.',
  'Enter how many units were bought or sold.': 'Scrie câte unități au fost cumpărate sau vândute.',
  'Enter the amount.': 'Scrie suma.',
  'Pick the holding it belongs to.': 'Alege deținerea de care ține.',
  'Deleted the transaction. The holding itself was not changed.':
    'Tranzacția a fost ștearsă. Deținerea nu s-a schimbat.',
  'Saved the transaction. The holding itself was not changed.':
    'Tranzacția a fost salvată. Deținerea nu s-a schimbat.',
  'Recorded the transaction.': 'Tranzacția a fost înregistrată.',
  'Recorded the sale. Nothing is left, so the holding is closed.':
    'Vânzarea a fost înregistrată. Nu a mai rămas nimic, deci deținerea este închisă.',
  'Recorded the purchase and added it to the holding.':
    'Cumpărarea a fost înregistrată și adăugată la deținere.',
  'Recorded the sale and took it off the holding.':
    'Vânzarea a fost înregistrată și scăzută din deținere.',

  // lib/turnstile.server.ts
  'The human check did not pass. Reload the page and try once more.':
    'Verificarea nu a reușit. Reîncarcă pagina și încearcă încă o dată.',
  'The human check has not finished yet. Wait a second and press again.':
    'Verificarea nu s-a încheiat încă. Așteaptă o secundă și apasă din nou.',
  'This form is closed because its bot protection is not configured on this deployment. Nothing was sent.':
    'Formularul este închis, fiindcă protecția împotriva roboților nu este configurată aici. Nimic nu a fost trimis.',

  // lib/two-step.server.ts
  'Nothing was changed. Try again in a moment.':
    'Nimic nu s-a schimbat. Încearcă din nou peste câteva momente.',
  'The answer could not be read. Open this page again to see whether two-step sign-in is on.':
    'Răspunsul nu a putut fi citit. Deschide din nou pagina ca să vezi dacă autentificarea în doi pași este activă.',
  'Enter the code from your app.': 'Scrie codul din aplicație.',

  // lib/two-step.ts
  'Two-step sign-in': 'Autentificare în doi pași',
  'Signing in also asks for a code from an app on your phone, so a stolen password is not enough.':
    'La autentificare se cere și un cod dintr-o aplicație de pe telefon, deci o parolă furată nu este de ajuns.',

  // lib/workbook.server.ts
  'Table {number}': 'Tabelul {number}',

  // routes/account-suspended.tsx
  'Membership suspended — Portofoliu': 'Cont suspendat — Portofoliu',

  // routes/accounts.$id.edit.tsx
  'Nothing sits here, so it can go for good. There is no undo.':
    'Aici nu este nimic, deci contul poate fi șters definitiv. Nu poți reveni.',
  'One holding sits here. Deleting the account releases it to “held directly”. The holding and its history stay. There is no undo.':
    'Aici este o deținere. Dacă ștergi contul, ea trece la „deținut direct”. Deținerea și istoricul ei rămân. Nu poți reveni.',
  '{holdings} holdings sit here. Deleting the account releases them to “held directly”. The holdings and their history stay. There is no undo.':
    'Dețineri în acest cont: {holdings}. Dacă ștergi contul, ele trec la „deținut direct”. Deținerile și istoricul lor rămân. Nu poți reveni.',
  'Archive this account': 'Arhivează contul',
  'Archiving closes every open holding in this account, so they leave the current total and stay listed as closed holdings. Unarchiving does not reopen them — reopen each one yourself. Deleting the account instead keeps its holdings open and releases them to “held directly”.':
    'Arhivarea închide toate deținerile deschise din acest cont: ies din totalul curent și rămân în listă ca dețineri închise. Dezarhivarea nu le redeschide; redeschide-le tu, una câte una. Dacă în schimb ștergi contul, deținerile rămân deschise și trec la „deținut direct”.',
  'Save account': 'Salvează contul',
  'Saving…': 'Se salvează…',
  'Delete this account': 'Șterge acest cont',

  // routes/accounts.new.tsx
  'Add account — Portofoliu': 'Adaugă un cont — Portofoliu',
  New: 'Nou',
  'Add account': 'Adaugă un cont',
  'An account is where a holding sits: a broker, a bank. Anything held directly needs none.':
    'Un cont este locul în care stă o deținere: un broker, o bancă. Ce deții direct nu are nevoie de cont.',
  'Create account': 'Creează contul',

  // routes/accounts.tsx
  'Accounts — Portofoliu': 'Conturi — Portofoliu',
  'Deleted the account.': 'Contul a fost șters.',
  'Added {name}.': '{name}: adăugat.',
  'Updated {name}.': '{name}: modificat.',
  Actions: 'Acțiuni posibile',
  'Add holding': 'Adaugă deținere',
  Edit: 'Modifică',
  Accounts: 'Conturi',
  'An account is where a holding sits: a broker, a bank. Anything held directly needs none. <a>Back to holdings</a>':
    'Un cont este locul în care stă o deținere: un broker, o bancă. Ce deții direct nu are nevoie de cont. <a>Înapoi la dețineri</a>',
  'No accounts yet': 'Niciun cont încă',
  'Create one and it appears here. Holdings held directly need none.':
    'Creează unul și apare aici. Ce deții direct nu are nevoie de cont.',
  'Archived · {count}': 'Arhivate · {count}',
  account: 'cont',
  accounts: 'conturi',
  'Archived accounts': 'Conturi arhivate',

  // routes/assistant.tsx
  'Your membership is ready. The connection request from your assistant expired while you were setting your password. Go back to your assistant and press Connect again.':
    'Contul tău este gata. Cererea de conectare a asistentului a expirat cât îți alegeai parola. Întoarce-te la asistent și apasă din nou Connect.',
  '{ASSISTANT_TITLE} — Portofoliu': '{ASSISTANT_TITLE} — Portofoliu',
  'Connect again': 'Conectează din nou',
  'Official Claude connector': 'Conector oficial Claude',

  // routes/assistants.tsx
  'Connect Claude, ChatGPT or any MCP assistant — Portofoliu':
    'Conectează Claude, ChatGPT sau orice asistent MCP — Portofoliu',
  'Connect Claude, ChatGPT, Claude Code or Cursor to your Portofoliu ledger over MCP. One connector URL, OAuth sign-in, no keys to copy. It reads and records; it never moves money.':
    'Conectează Claude, ChatGPT, Claude Code sau Cursor la registrul tău Portofoliu prin MCP. O singură adresă URL, autentificare OAuth, nicio cheie de copiat. Citește și notează; nu mută niciodată bani.',
  'Portofoliu runs a remote MCP server. Claude, ChatGPT and any other assistant that supports MCP connectors can connect to your membership. Tell it what you own and owe, and it keeps the record. Ask what you hold, and it reads your ledger instead of guessing.':
    'Portofoliu are un server MCP la distanță. Claude, ChatGPT și orice alt asistent care acceptă conectori MCP se pot conecta la contul tău. Spune-i ce deții și ce datorezi, iar el ține evidența. Întreabă ce ai, iar el îți citește registrul în loc să ghicească.',
  'Sign-in is OAuth 2.1 with PKCE. The assistant registers itself, so there is no key to create, copy or store. You sign in to Portofoliu and approve the connection on a screen that shows which application asked and what it may do.':
    'Autentificarea este OAuth 2.1 cu PKCE. Asistentul se înregistrează singur, deci nu ai de creat, copiat sau păstrat nicio cheie. Intri în contul Portofoliu și aprobi conexiunea pe un ecran care arată ce aplicație a cerut și ce are voie să facă.',
  'Open custom MCP servers.': 'Deschide serverele MCP personalizate.',
  'In ChatGPT on the web, open Settings, then Apps, and choose Add custom MCP server. On a Business or Enterprise workspace, an admin or owner may need to enable or publish custom connectors first.':
    'În ChatGPT pe web, deschide Settings, apoi Apps, și alege Add custom MCP server. Într-un spațiu Business sau Enterprise, un administrator sau proprietar poate fi nevoit să activeze întâi conectorii personalizați.',
  'Create the connector.': 'Creează conectorul.',
  'Name: Portofoliu. MCP server URL: the address above. Authentication: OAuth. Confirm that you trust the server, then choose Create.':
    'Nume: Portofoliu. Adresa URL a serverului MCP: cea de mai sus. Autentificare: OAuth. Confirmă că ai încredere în server, apoi alege Create.',
  'Install, sign in and approve.': 'Instalează, intră în cont și aprobă.',
  'Choose Install (or Connect). ChatGPT opens Portofoliu. Sign in if asked, review the requested access on the approval screen, then approve.':
    'Alege Install (sau Connect). ChatGPT deschide Portofoliu. Intră în cont dacă ți se cere, citește pe ecranul de aprobare ce acces se cere, apoi aprobă.',
  'Use it in a chat.': 'Folosește-l într-o conversație.',
  'Start a new chat, make sure Portofoliu is enabled in the chat tools menu, and ask about your ledger.':
    'Începe o conversație nouă, verifică dacă Portofoliu este activ în meniul de instrumente și întreabă despre registrul tău.',
  'ChatGPT renames these menus from time to time. If a label does not match, look for custom connectors or MCP in its settings.':
    'ChatGPT redenumește din când în când aceste meniuri. Dacă un nume nu se potrivește, caută în setările lui conectorii personalizați sau MCP.',
  'Claude Code command': 'Comanda pentru Claude Code',
  'Cursor configuration': 'Configurarea pentru Cursor',
  'It can read': 'Poate citi',
  'Every connection': 'Orice conexiune',
  'Your net worth now, in your base currency, with anything it could not value and why.':
    'Averea netă de acum, în moneda ta de bază, cu tot ce nu a putut fi evaluat și motivul.',
  'Net worth over time, day by day.': 'Averea netă în timp, zi cu zi.',
  'Accounts, holdings and debts, with their valuations and the gain on what you paid.':
    'Conturile, deținerile și datoriile, cu valorile lor și câștigul față de cost.',
  'The purchases, sales, dividends and fees you recorded, what a holding earned and an estimate of the income ahead.':
    'Cumpărările, vânzările, dividendele și comisioanele înregistrate, cât a câștigat o deținere și o estimare a veniturilor viitoare.',
  'The exchange rates in use.': 'Cursurile valutare folosite.',
  'Research notes in full, with the thesis, bull and bear case, scenarios and checklist.':
    'Notele de cercetare complete, cu teza, scenariile optimist și pesimist, celelalte scenarii și lista de verificare.',
  'The methodology you marked as current.': 'Metodologia pe care ai marcat-o drept curentă.',
  'Your calendar of results days, dividends and reviews.':
    'Calendarul tău cu zile de rezultate, dividende și revizuiri.',
  'Price alerts, with the ones that recently fired.':
    'Alertele de preț, cu cele declanșate recent.',
  'The log of price fetches, to explain a figure marked stale.':
    'Jurnalul prețurilor, ca să explice o cifră marcată ca veche.',
  'It can record': 'Poate nota',
  'Read and write connections only': 'Doar conexiunile cu citire și scriere',
  'Add or change holdings, including debts such as a mortgage or a loan.':
    'Adaugă sau modifică dețineri, inclusiv datorii precum un credit ipotecar sau un împrumut.',
  'Record a purchase, a sale or income that already happened, or correct one.':
    'Înregistrează o cumpărare, o vânzare sau un venit care a avut deja loc sau corectează unul.',
  'Import holdings or years of past transactions from a statement, after you see what would be saved.':
    'Importă dețineri sau ani de tranzacții dintr-un extras, după ce vezi ce s-ar salva.',
  'Add or change accounts, and archive one to close it.':
    'Adaugă sau modifică conturi și arhivează unul ca să îl închizi.',
  'Create or update research notes: the thesis, bull and bear case, status, value per share, scenarios and buy zone.':
    'Creează sau modifică note de cercetare: teza, scenariile optimist și pesimist, starea, valoarea pe acțiune, scenariile și zona de cumpărare.',
  'Add dated updates to a research note, and answer its checklist.':
    'Adaugă actualizări cu dată într-o notă și completează lista ei de verificare.',
  'Add or change calendar events, and mark them done.':
    'Adaugă sau modifică evenimente și le marchează ca încheiate.',
  'Create, change or silence price alerts.': 'Creează, modifică sau oprește alerte de preț.',
  'Set the share you want in each category, or remove those targets.':
    'Stabilește ponderea dorită în fiecare categorie sau elimină aceste ținte.',
  'It can delete': 'Poate șterge',
  'A price alert, and only when you confirm it in the same request.':
    'O alertă de preț, și doar când confirmi în aceeași cerere.',
  'Nothing else. Holdings are closed, accounts archived and notes set aside, and all of them are kept.':
    'Nimic altceva. Deținerile sunt închise, conturile arhivate, notele puse deoparte, și toate se păstrează.',
  Ever: 'Niciodată',
  'Move money or place a trade. Nothing in Portofoliu can.':
    'Să mute bani sau să facă o tranzacție la bursă. Nimic din Portofoliu nu poate.',
  'Reach any other member’s ledger.': 'Să ajungă la registrul altui membru.',
  'Delete your membership, change your password or change your settings.':
    'Să îți șteargă contul, să îți schimbe parola sau setările.',
  'Each connection is read only, or read and write. When an assistant asks to read and write, the approval screen lets you allow reading and writing, allow reading only, or decline. A read-only connection cannot change anything.':
    'Fiecare conexiune este doar pentru citire sau pentru citire și scriere. Când un asistent cere să citească și să scrie, pe ecranul de aprobare poți permite citirea și scrierea, doar citirea, sau poți refuza. O conexiune doar pentru citire nu poate schimba nimic.',
  'What the assistant reads, it sends to its own provider, such as Anthropic or OpenAI, under that provider’s terms. Connect only an assistant you would trust with these figures.':
    'Ce citește asistentul ajunge la furnizorul lui, de exemplu Anthropic sau OpenAI, după condițiile acelui furnizor. Conectează doar un asistent căruia i-ai încredința aceste cifre.',
  'Approving creates a key on your membership. Settings lists it under API keys as a connected application. Choose Remove, then confirm, and the assistant loses access at once. Disconnecting inside the assistant removes the key as well, and connecting the same assistant again replaces its earlier key.':
    'Aprobarea creează o cheie în contul tău. Ea apare în Setări, la cheile API, ca aplicație conectată. Alege Elimină, apoi confirmă, iar asistentul pierde accesul imediat. Și deconectarea din asistent elimină cheia, iar o nouă conectare a aceluiași asistent îi înlocuiește cheia veche.',
  'Sign in': 'Intră în cont',
  'Your ledger, in your assistant.': 'Registrul tău, în asistentul tău.',
  'Connector URL': 'Adresa URL a conectorului',
  'You need a free membership first. <a>Sign up</a>, then come back here.':
    'Ai nevoie întâi de un cont gratuit. <a>Înscrie-te</a>, apoi revino aici.',
  Claude: 'Claude',
  'claude.ai and the Claude apps': 'claude.ai și aplicațiile Claude',
  ChatGPT: 'ChatGPT',
  'Claude Code, Cursor and other clients': 'Claude Code, Cursor și alți clienți',
  'MCP over HTTP': 'MCP prin HTTP',
  'Run this once in a terminal. Then type <code>/mcp</code> in Claude Code, choose Portofoliu and authenticate.':
    'Rulează o dată această comandă în terminal. Apoi scrie <code>/mcp</code> în Claude Code, alege Portofoliu și autentifică-te.',
  'Add this to <code>~/.cursor/mcp.json</code>, or to <code2>.cursor/mcp.json</code2> in a project. Cursor asks you to sign in the first time it connects.':
    'Adaugă asta în <code>~/.cursor/mcp.json</code> sau în <code2>.cursor/mcp.json</code2> într-un proiect. Cursor îți cere să intri în cont la prima conectare.',
  'Any other MCP client': 'Orice alt client MCP',
  'A client that supports remote MCP servers over Streamable HTTP with OAuth connects the same way: give it the URL, sign in to Portofoliu, approve.':
    'Un client care acceptă servere MCP la distanță prin Streamable HTTP, cu OAuth, se conectează la fel: dă-i adresa URL, intră în contul Portofoliu, aprobă.',
  'What it can do': 'Ce poate face',
  'Need help connecting an assistant? Write to <a>{SUPPORT_ADDRESS}</a>.':
    'Ai nevoie de ajutor ca să conectezi un asistent? Scrie la <a>{SUPPORT_ADDRESS}</a>.',

  // routes/calendar.$id.edit.tsx
  Event: 'Eveniment',
  'Event {id}': 'Evenimentul {id}',
  Done: 'Încheiat',
  'A done event stays on the calendar, struck through.':
    'Un eveniment încheiat rămâne în calendar, tăiat cu o linie.',
  'Save event': 'Salvează evenimentul',
  'Delete this event': 'Șterge evenimentul',
  'The marker goes for good. Whatever it pointed at — a holding, a note — stays where it is.':
    'Evenimentul dispare definitiv. Deținerea sau nota la care se referea rămâne unde este.',

  // routes/calendar.new.tsx
  'Add event — Portofoliu': 'Adaugă un eveniment — Portofoliu',
  '{name} ex-dividend': '{name}: ex-dividend',
  'Add event': 'Adaugă un eveniment',
  'A dated marker on the calendar — a results day, a dividend date, a checkpoint you set yourself.':
    'O dată marcată în calendar: o zi de rezultate, un dividend, o verificare stabilită de tine.',
  'The day below is an estimate from last year. Change it to the one the company announced.':
    'Ziua de mai jos este o estimare după anul trecut. Schimb-o cu cea anunțată de companie.',

  // routes/calendar.tsx
  'Calendar — Portofoliu': 'Calendar — Portofoliu',
  'Deleted the event.': 'Evenimentul a fost șters.',
  'Added {title}.': '{title}: adăugat.',
  'Updated {title}.': '{title}: modificat.',
  'That event id makes no sense.': 'Evenimentul acesta nu există.',
  'Done — {title}': 'Încheiat — {title}',
  'No events yet': 'Niciun eveniment încă',
  'A results day, a dividend date, a checkpoint you set yourself — whatever you add lands in this grid and in the list below.':
    'O zi de rezultate, un dividend, o verificare stabilită de tine: tot ce adaugi apare în această grilă și în lista de mai jos.',
  'Dates to watch': 'Date de urmărit',
  '{monthLabel} calendar': 'Calendar, {monthLabel}',
  'Nothing in this month.': 'Nimic în această lună.',
  Upcoming: 'Următoarele',
  'Nothing scheduled from today onwards.': 'Nimic programat începând de azi.',
  'See these in your own calendar app: <a>make a calendar link</a>.':
    'Vezi-le în aplicația ta de calendar: <a>creează un link de calendar</a>.',

  // routes/connect.tsx
  'Connection request — Portofoliu': 'Cerere de conectare — Portofoliu',

  // routes/dashboard.tsx
  'The ledger holds only what is owed, which is subtracted rather than drawn. The split appears once you record something you own.':
    'Registrul are doar datorii, care se scad și nu apar în grafic. Împărțirea apare după ce înregistrezi ceva ce deții.',
  'Nothing you own can be valued yet, so there is no split to show. A category appears here as soon as one of its holdings can be priced.':
    'Nimic din ce deții nu poate fi evaluat încă, deci nu există o împărțire de arătat. O categorie apare aici imediat ce una dintre dețineri are preț.',
  'Everything you own is valued at zero, so there is no split to show.':
    'Tot ce deții este evaluat la zero, deci nu există o împărțire de arătat.',
  'no stored valuation from an earlier day to compare against yet':
    'nu există încă o valoare dintr-o zi anterioară cu care să se compare',
  'the stored valuation from the earlier day has no time on record':
    'valoarea din ziua anterioară nu are ora înregistrată',
  'a price or exchange rate was missing on one of the two days, so the totals cannot be compared':
    'un preț sau un curs a lipsit într-una din cele două zile, deci totalurile nu se pot compara',
  'vs. {stamp}': 'față de {stamp}',
  'Net worth — Portofoliu': 'Avere netă — Portofoliu',
  'Net worth, {range}': 'Avere netă, {range}',
  'amounts hidden': 'sume ascunse',
  'from {from} to {to} {currency}': 'de la {from} la {to} {currency}',
  'up {pct}%': 'în creștere cu {pct}%',
  'down {pct}%': 'în scădere cu {pct}%',
  'an unknown time': 'o oră necunoscută',
  'Cleared.': 'Confirmată.',
  'Refreshing…': 'Se actualizează…',
  'Refresh prices': 'Actualizează prețurile',
  'Trend range': 'Intervalul graficului',
  '{missing} of {days} days have no stored total and are drawn straight across':
    '{missing} din {days:de} zile nu au un total salvat și sunt trasate în linie dreaptă',
  '{count} left out because a price or exchange rate was missing, which would read as a loss':
    '{count} în afara graficului, fiindcă a lipsit un preț sau un curs, ceea ce ar arăta ca o pierdere',
  'day is': 'zi este',
  'days are': 'zile sunt',
  '{count} stored in another base currency and left out, since a comparison with {baseCurrency} would report the currency change as a gain':
    '{count} totalul în altă monedă de bază și nu apar în grafic, fiindcă o comparație cu {baseCurrency} ar arăta schimbarea monedei drept câștig',
  'day was': 'zi are',
  'days were': 'zile au',
  'The stored daily totals could not be read just now, so there is no line to draw. Net worth above is unaffected.':
    'Totalurile zilnice nu au putut fi citite acum, deci nu există o linie de trasat. Averea netă de mai sus nu este afectată.',
  'The trend needs two daily totals in {baseCurrency}. One is written each night, so a line appears after the second.':
    'Graficul are nevoie de două totaluri zilnice în {baseCurrency}. Se scrie câte unul în fiecare noapte, deci linia apare după al doilea.',
  'There are not yet two daily totals in {baseCurrency} in this range.':
    'Nu există încă două totaluri zilnice în {baseCurrency} în acest interval.',
  'since {from}, the first day with a value{change}': 'din {from}, prima zi cu o valoare{change}',
  'since {from}{change}': 'din {from}{change}',
  Trend: 'Evoluție',
  'See what your investments returned': 'Vezi randamentul investițiilor tale',
  'Unvalued: {reason}': 'Fără valoare: {reason}',
  'traded {tradedOn}': 'tranzacționat pe {tradedOn}',
  unvalued: 'fără valoare',
  'more holding': 'deținere în plus',
  'more holdings': 'dețineri în plus',
  '{unvalued} unvalued': '{unvalued} fără valoare',
  'Stock split to review': 'Divizare de acțiuni de verificat',
  '{symbol} split {ratio} on {day}. Review {name} so your share count matches the new price. <a>Review on Holdings</a>':
    '{symbol} s-a divizat {ratio} pe {day}. Verifică {name}, ca numărul de acțiuni să se potrivească cu noul preț. <a>Verifică în Dețineri</a>',
  'Stock splits to review': 'Divizări de acțiuni de verificat',
  '{length} holdings have stock splits to review ({symbols}). Until you adjust or keep their quantities, net worth may look off. <a>Review on Holdings</a>':
    'Dețineri cu divizări de verificat: {length} ({symbols}). Până nu le ajustezi sau le păstrezi cantitățile, averea netă poate fi greșită. <a>Verifică în Dețineri</a>',
  '{count} to record': '{count} de înregistrat',
  'valued {asOf}': 'evaluată {asOf}',
  '{holdingCount} out of date, oldest from': '{holdingCount} cu date vechi, cea mai veche din',
  'Counted at an old price, value or exchange rate. The oldest is from {stamp}.':
    'Calculate cu un preț, o valoare sau un curs vechi. Cel mai vechi este din {stamp}.',
  '{holdingCount} unvalued': '{holdingCount} fără valoare',
  Day: 'Zi',
  'Gross assets': 'Active brute',
  Owed: 'Datorii',
  '{valuedCount} valued · {unvaluedCount} unvalued · {staleCount} stale':
    '{valuedCount} cu valoare · {unvaluedCount} fără valoare · {staleCount} vechi',
  'By category': 'Pe categorii',
  'Set a target for each category': 'Stabilește o țintă pentru fiecare categorie',
  'See its sectors and countries': 'Vezi sectoarele și țările',
  'The categories are what you own: {money} of gross assets. Net worth is that less {money2} owed, which is subtracted rather than drawn.':
    'Categoriile arată ce deții: {money} active brute. Averea netă este această sumă minus {money2} datorii, care se scad și nu apar în grafic.',
  'By currency': 'După monedă',
  'The currency each holding is priced in. A fund priced in one currency can own assets in others.':
    'Moneda în care are preț fiecare deținere. Un fond cu preț într-o monedă poate deține active în altele.',
  'Largest {length} holdings': 'Cele mai mari dețineri: {length}',
  'Your methodology: the rules you invest by.': 'Metodologia ta: regulile după care investești.',
  'Read it': 'Citește-o',

  // routes/exposure.tsx
  'Sectors and countries — Portofoliu': 'Sectoare și țări — Portofoliu',
  'Your stocks and funds, by sector': 'Acțiunile și fondurile tale, pe sectoare',
  'Your stocks and funds, by country': 'Acțiunile și fondurile tale, pe țări',
  'Your stocks and funds, by currency': 'Acțiunile și fondurile tale, pe monede',
  'What your funds have in common': 'Ce au în comun fondurile tale',
  'No company is among the largest of two of your funds.':
    'Nicio companie nu este printre cele mai mari din două dintre fondurile tale.',
  '{one} and {other}': '{one} și {other}',
  'company in both': 'companie în ambele',
  'companies in both': 'companii în ambele',
  'The part of each fund that is in the same companies, at the smaller of the two weights. Only the largest companies of each are compared, so the real figure can be higher.':
    'Partea din fiecare fond care se află în aceleași companii, la ponderea mai mică dintre cele două. Se compară doar companiile cele mai mari din fiecare, deci cifra reală poate fi mai mare.',
  'Companies you own the most of': 'Companiile din care deții cel mai mult',
  'What you own of each company, directly and through funds':
    'Cât deții din fiecare companie, direct și prin fonduri',
  'Owned directly': 'Deținută direct',
  'In {names}': 'În {names}',
  '{money} directly, the rest through funds': '{money} direct, restul prin fonduri',
  'Everything else': 'Tot restul',
  'Read the file with what a fund holds, and its companies are counted here. These have none yet:':
    'Citește fișierul cu deținerile unui fond, iar companiile lui se numără aici. Pentru acestea nu s-a citit încă niciun fișier:',
  'To describe': 'De completat',
  'The page of a fund lists its sectors and countries, and you can paste them. A connected assistant can do it for you too.':
    'Pagina unui fond îi arată sectoarele și țările, iar tu le poți lipi aici. O poate face și un asistent conectat.',
  '{money} without sectors and countries': '{money} fără sectoare și țări',
  '{money} without sectors': '{money} fără sectoare',
  '{money} without countries': '{money} fără țări',
  'Sectors and countries': 'Sectoare și țări',
  'Updated {savedName}.': '{savedName}: modificat.',
  'No stock or fund with a value': 'Nicio acțiune și niciun fond cu valoare',
  'Add a stock or a fund. This page then shows which sectors and countries your money is in.':
    'Adaugă o acțiune sau un fond. Pagina arată apoi în ce sectoare și țări sunt banii tăi.',
  '{money} in stocks and funds, by the shares you wrote for each. Property, bonds, cash and the rest are left out.':
    '{money} în acțiuni și fonduri, după procentele scrise de tine la fiecare. Proprietățile, obligațiunile, numerarul și restul nu intră în calcul.',
  '{count} no value today and not counted.':
    '{count} o valoare necunoscută azi și nu intră în calcul.',
  'holding has': 'deținere are',
  'holdings have': 'dețineri au',

  // routes/farewell.tsx
  'Membership deleted — Portofoliu': 'Cont șters — Portofoliu',
  'The membership is gone': 'Contul de membru nu mai există',
  'It was deleted, along with everything it held.': 'A fost șters, împreună cu tot ce conținea.',
  'Back to the front page': 'Înapoi la pagina principală',

  // routes/forgot-password.tsx
  'If that address has a membership, a link is in its inbox or on its way. We send one at most every ten minutes, so look for an earlier one too.':
    'Dacă adresa are un cont, un link este în inbox sau pe drum. Trimitem cel mult unul la zece minute, deci caută și unul mai vechi.',
  'Reset your password — Portofoliu': 'Resetează parola — Portofoliu',
  'Check your inbox': 'Verifică-ți inboxul',
  'A reset link works once, within the hour after it was first sent, and the email says how long it has left. If you never finished signing up, the email holds the link to set your first password instead. If nothing arrives within a few minutes, check your spam folder.':
    'Un link de resetare funcționează o singură dată, în ora de după prima trimitere, iar e-mailul spune cât mai este valabil. Dacă nu ți-ai terminat înscrierea, e-mailul conține în schimb linkul pentru prima parolă. Dacă nu vine nimic în câteva minute, verifică folderul spam.',
  'Reset your password': 'Resetează parola',
  'Tell us the address you sign in with and we will send a link that sets a new password.':
    'Spune-ne adresa cu care te autentifici și îți trimitem un link pentru o parolă nouă.',
  'Send the link': 'Trimite linkul',
  'Sending…': 'Se trimite…',

  // routes/holdings.$id.edit.tsx
  'Delete a holding entered by mistake. If you really held it and sold it, close it instead: a closed holding keeps its record.':
    'Șterge o deținere introdusă din greșeală. Dacă ai avut-o și ai vândut-o, închide-o: o deținere închisă își păstrează istoricul.',
  'Close this holding. It moves to the closed holdings and stops counting toward net worth.':
    'Închide deținerea. Trece la dețineri închise și nu mai intră în averea netă.',
  'Closed on': 'Închisă pe',
  'Close holding': 'Închide deținerea',
  'Closed on {closedOn}. Reopening puts it back among the open holdings and it counts toward net worth again.':
    'Închisă pe {closedOn}. Dacă o redeschizi, revine printre deținerile deschise și intră din nou în averea netă.',
  'Reopen holding': 'Redeschide deținerea',
  'Save holding': 'Salvează deținerea',
  'Delete this holding': 'Șterge deținerea',

  // routes/holdings.$id.exposure.tsx
  'One on each line, such as “Technology 25.3”. Known: {names}.':
    'Câte unul pe rând, de exemplu „Tehnologie 25,3”. Cunoscute: {names}.',
  'One on each line, such as “United States 62.1”. Two-letter codes work too.':
    'Câte una pe rând, de exemplu „Statele Unite 62,1”. Merg și codurile din două litere.',
  'File with what the fund holds': 'Fișierul cu deținerile fondului',
  'Most funds offer their full list of holdings as Excel or CSV on their own page. The sectors and countries are added up from it. Only its largest companies are kept, to show what you own of each.':
    'Cele mai multe fonduri oferă pe pagina lor lista completă a deținerilor, ca Excel sau CSV. Din ea se adună sectoarele și țările. Se păstrează doar companiile cele mai mari, ca să vezi cât deții din fiecare.',
  'Reading…': 'Se citește…',
  'Read the file': 'Citește fișierul',
  'Added up from {count}, together {share}% of it. Compare the lists below with the page of the fund, then save.':
    'Adunate din {count}, împreună {share}% din el. Compară listele de mai jos cu pagina fondului, apoi salvează.',
  'holding of the fund': 'deținere a fondului',
  'holdings of the fund': 'dețineri ale fondului',
  'Read from the sheet “{sheet}”.': 'Citite din foaia „{sheet}”.',
  'No known sectors were found in the file, so that box is as it was.':
    'În fișier nu s-au găsit sectoare cunoscute, așa că acea casetă a rămas cum era.',
  'No known countries were found in the file, so that box is as it was.':
    'În fișier nu s-au găsit țări cunoscute, așa că acea casetă a rămas cum era.',
  'It names no companies, so none are counted from it.':
    'Nu numește nicio companie, așa că din el nu se numără niciuna.',
  'Saving also keeps {count} from it.': 'La salvare se păstrează și {count} din el.',
  company: 'companie',
  companies: 'companii',
  'Not recognised, so counted as not known: {names}.':
    'Nerecunoscute, deci socotite ca necunoscute: {names}.',
  'Write a percentage beside each name. Anything that is missing from 100% counts as not known.':
    'Scrie un procent lângă fiecare nume. Ce lipsește până la 100% rămâne necunoscut.',
  'Read them from the file of the fund, or paste the lists from its page with a percentage beside each name. Anything that is missing from 100% counts as not known.':
    'Citește-le din fișierul fondului sau lipește listele de pe pagina lui, cu un procent lângă fiecare nume. Ce lipsește până la 100% este socotit necunoscut.',
  'You wrote these for the same symbol in another holding. What you change here counts for this holding only.':
    'Le-ai scris pentru același simbol, la altă deținere. Ce modifici aici contează doar pentru deținerea aceasta.',
  Sector: 'Sector',
  Country: 'Țară',
  'Forget the companies of this fund': 'Uită companiile acestui fond',
  '{count} kept from its file. To renew them, read a newer file.':
    '{count} din fișierul lui. Ca să le actualizezi, citește un fișier mai nou.',

  // routes/holdings.$id.transactions.tsx
  '{name}: transactions': '{name}: tranzacții',
  '{ratioLabel} split on {dayOf}.': '{ratioLabel} – divizare pe {dayOf}.',
  'Money-weighted, since {start}: it counts when each amount went in and came out.':
    'Ponderat cu sumele investite, din {start}: contează când a intrat și când a ieșit fiecare sumă.',
  'Since {start}, on everything you paid in. A yearly figure needs a full year.':
    'Din {start}, la tot ce ai plătit. O cifră anuală are nevoie de un an întreg.',
  'Sold, held and received, less fees.': 'Vândut, deținut și încasat, minus comisioane.',
  'Paid in': 'Sumă investită',
  'On what you sold': 'Din ce ai vândut',
  'Against the average cost. Not a tax figure.': 'Față de costul mediu. Nu este o cifră fiscală.',
  'On what you hold': 'Din ce deții',
  Income: 'Venituri',
  'Separate fees paid: {money}': 'Comisioane separate plătite: {money}',
  'Edit holding': 'Modifică deținerea',
  'Record transaction': 'Înregistrează o tranzacție',
  'No transactions yet': 'Nicio tranzacție încă',
  'Record what you bought, sold and received. With every purchase and sale recorded, this page shows the real return, dividends and fees included.':
    'Înregistrează ce ai cumpărat, ce ai vândut și ce ai încasat. Când toate cumpărările și vânzările sunt aici, pagina arată randamentul real, cu dividende și comisioane.',
  'This holding': 'Această deținere',
  'It is worth {money} now': 'Acum valorează {money}',
  '{value} Each quantity is shown as it was recorded.':
    '{value} Fiecare cantitate apare așa cum a fost înregistrată.',
  'Show all {count}': 'Arată toate ({count})',

  // routes/holdings.import.tsx
  'The list could not be checked. Try again in a moment.':
    'Lista nu a putut fi verificată. Încearcă din nou peste câteva momente.',
  'This save stopped before it began, because something changed since the last check. This is the list as it is now.':
    'Salvarea s-a oprit înainte să înceapă, fiindcă ceva s-a schimbat de la ultima verificare. Aceasta este lista de acum.',
  ISIN: 'ISIN',
  'Read the way you chose the last time you imported a list with these headings.':
    'Citită așa cum ai ales ultima dată când ai importat o listă cu aceste titluri de coloane.',
  'Some rows have an ISIN and no symbol. Type the symbol to follow the price. You do it once: the next import remembers it.':
    'Unele rânduri au ISIN, dar nu au simbol. Scrie simbolul ca să urmărești prețul. O faci o singură dată: importul următor îl ține minte.',
  'Import holdings — Portofoliu': 'Importă dețineri — Portofoliu',
  'Saved {count} of {length} rows.': 'Rânduri salvate: {count} din {length}.',
  'Excel, CSV or PDF file': 'Fișier Excel, CSV sau PDF',
  'The list of positions from your broker. In a file with several sheets or tables, the one whose headings fit best is read. Up to {MAX_IMPORT_ROWS} rows.':
    'Lista de poziții de la broker. Dintr-un fișier cu mai multe foi sau tabele se citește cel cu titlurile de coloană cele mai potrivite. Cel mult {MAX_IMPORT_ROWS:de} rânduri.',
  'Or paste the list': 'Sau lipește lista',
  'Copied cells from Excel or Google Sheets work too. Include the row with the headings.':
    'Merg și celule copiate din Excel sau Google Sheets. Include rândul cu titlurile coloanelor.',
  'Check the list': 'Verifică lista',
  'The list is compared with the open holdings in this account.':
    'Lista este comparată cu deținerile deschise din acest cont.',
  'How the list is read': 'Cum este citită lista',
  'Numbers look like': 'Cum arată numerele',
  'Currency if not written': 'Moneda, dacă nu este scrisă',
  'Value confirmed today': 'Valoare confirmată azi',
  'Left out': 'Lăsat deoparte',
  'Already up to date': 'Deja la zi',
  'The list gives no cost, so the cost stays as it was. Correct it if it changed with the quantity.':
    'Lista nu dă niciun cost, așa că acesta rămâne cum era. Corectează-l dacă s-a schimbat odată cu cantitatea.',
  Change: 'Modificare',
  'New · {kind}': 'Nouă · {kind}',
  'You hold it in another account too.': 'O ai și în alt cont.',
  'The symbol could not be checked just now.': 'Simbolul nu a putut fi verificat acum.',
  'Kind of {name}': 'Tipul pentru {name}',
  'Rows in the list': 'Rândurile din listă',
  Import: 'Importă',
  'Symbol and kind': 'Simbol și tip',
  Figures: 'Cifre',
  'What happens': 'Ce se întâmplă',
  'Import {name}': 'Importă {name}',
  'Symbol of {name}': 'Simbolul pentru {name}',
  'Not in the list, and left as they are: {value}.': 'Nu sunt în listă și rămân cum sunt: {value}.',
  'Check again': 'Verifică din nou',
  'Working…': 'Se lucrează…',
  'Save {count}': 'Salvează {count}',
  'Start over': 'Ia-o de la capăt',
  'From a list': 'Dintr-o listă',
  'Import holdings': 'Importă dețineri',
  'You see what would be added and changed first. Nothing is saved until you say so, and an import never closes a holding. Your assistant can do this too: <a>give it the statement</a>.':
    'Vezi întâi ce s-ar adăuga și ce s-ar schimba. Nimic nu se salvează până nu spui tu, iar un import nu închide niciodată o deținere. O poate face și asistentul: <a>dă-i extrasul</a>.',

  // routes/holdings.new.tsx
  'Add holding — Portofoliu': 'Adaugă deținere — Portofoliu',
  'New holding': 'Deținere nouă',
  'In a bank or brokerage account, or held directly. <a>Manage accounts</a>':
    'Într-un cont la bancă sau la broker ori deținută direct. <a>Gestionează conturile</a>',

  // routes/holdings.tsx
  'Holdings — Portofoliu': 'Dețineri — Portofoliu',
  'Deleted the holding.': 'Deținerea a fost ștearsă.',
  '{unverifiedSymbol} could not be checked because price sources were unreachable — double-check the symbol if no price arrives.':
    '{unverifiedSymbol} nu a putut fi verificat, fiindcă sursele de prețuri nu au răspuns. Verifică simbolul dacă nu vine niciun preț.',
  'Added {name}. Price on its way.': '{name}: adăugat. Prețul este pe drum.',
  'Added {name}. {unverifiedNote}': '{name}: adăugat. {unverifiedNote}',
  'Closed {name}. It sits in the closed section now and stops counting toward net worth.':
    '{name}: închis. Este acum la dețineri închise și nu mai intră în averea netă.',
  'Reopened {name}.': '{name}: redeschis.',
  'Updated {name}. {unverifiedNote}': '{name}: modificat. {unverifiedNote}',
  'That holding makes no sense.': 'Deținerea aceasta nu există.',
  'Group holdings': 'Grupează deținerile',
  'By account': 'Pe conturi',
  'Gain on cost, at today’s rates': 'Câștig față de cost, la cursul de azi',
  'Covers {covered} of {holdingCount}: those with a cost basis in the currency they are valued in, or in {baseCurrency}.':
    'Pentru {covered} din {holdingCount}: cele cu un cost în moneda în care sunt evaluate sau în {baseCurrency}.',
  '{symbol} split {ratio} on {day}': '{symbol} s-a divizat {ratio} pe {day}',
  '{name} now counts {adjusted}, adjusted from {quantity} for the split.':
    '{name} are acum {adjusted}, față de {quantity} înainte de divizare.',
  '{name} was recorded with {quantity} before the split. If your broker now shows {adjusted}, adjust it here; the cost basis stays the same.':
    '{name} avea {quantity} înainte de divizare. Dacă brokerul arată acum {adjusted}, ajustează aici; costul rămâne același.',
  'Undo the split': 'Anulează divizarea',
  'Undo: back to {quantity}': 'Anulează: înapoi la {quantity}',
  'Apply the split': 'Aplică divizarea',
  'Make it {adjusted}': 'Schimbă în {adjusted}',
  'Keep as recorded': 'Păstrează cum este',
  'Keep {quantity}': 'Păstrează {quantity}',
  'base {currency}': 'baza {currency}',
  'last daily total {lastSnapshot}': 'ultimul total zilnic {lastSnapshot}',
  'Search holdings': 'Caută dețineri',
  'Search by name, symbol, account or kind': 'Caută după nume, simbol, cont sau tip',
  'No holding matches': 'Nicio deținere nu se potrivește',
  '{holdingCount} found': '{holdingCount} găsite',
  'Valued {valuedAt} ·': 'Evaluat {valuedAt} ·',
  'Transactions and income': 'Tranzacții și venituri',
  'Nothing held yet': 'Nicio deținere încă',
  'Add the first holding, in a bank or brokerage account or held directly. It appears here, grouped by account.':
    'Adaugă prima deținere, într-un cont la bancă sau la broker ori deținută direct. Apare aici, grupată pe conturi.',
  'Holdings by category': 'Dețineri pe categorii',
  'Holdings by account': 'Dețineri pe conturi',
  'Total found': 'Total găsit',
  Total: 'Total',
  'includes {money} net in archived accounts': 'include {money} net în conturi arhivate',
  'Archived accounts · {holdingCount}': 'Conturi arhivate · {holdingCount}',
  'Holdings in archived accounts': 'Dețineri din conturi arhivate',
  'Closed · {holdingCount}': 'Închise · {holdingCount}',
  'Closed holdings': 'Dețineri închise',

  // routes/login.code.tsx
  'Enter your code — Portofoliu': 'Scrie codul — Portofoliu',
  'Enter your code': 'Scrie codul',
  'Open your authenticator app and type the six-digit code it shows for Portofoliu.':
    'Deschide aplicația de autentificare și scrie codul din șase cifre pentru Portofoliu.',
  'Sign in as someone else': 'Intră cu alt cont',
  Code: 'Cod',
  'No phone at hand? Type one of your recovery codes instead.':
    'Nu ai telefonul la îndemână? Scrie în schimb unul dintre codurile de recuperare.',

  // routes/login.tsx
  'Your session ended, and its cookie has been cleared. A session ends when it runs out, when the password changes, or when the membership is suspended. Sign in again to continue.':
    'Sesiunea s-a încheiat, iar cookie-ul ei a fost șters. O sesiune se încheie când expiră, când se schimbă parola sau când contul este suspendat. Autentifică-te din nou ca să continui.',
  'Password changed. Sign in again.': 'Parola a fost schimbată. Autentifică-te din nou.',
  'The code came too late, or the password changed in between. Sign in again.':
    'Codul a venit prea târziu sau parola s-a schimbat între timp. Autentifică-te din nou.',
  'Sign in — Portofoliu': 'Intră în cont — Portofoliu',
  'Use the email address and password you chose for Portofoliu.':
    'Folosește adresa de e-mail și parola alese pentru Portofoliu.',
  'Not a member yet? <a>Sign up</a>': 'Nu ai încă un cont? <a>Înscrie-te</a>',
  'An assistant is waiting to connect': 'Un asistent așteaptă să se conecteze',
  'Sign in, or sign up, to continue. Nothing is connected until you approve it on the next page.':
    'Intră în cont sau înscrie-te ca să continui. Nimic nu se conectează până nu aprobi pe pagina următoare.',
  'Signed out': 'Sesiune încheiată',
  Password: 'Parolă',
  'Signing in…': 'Se intră în cont…',
  'Forgotten your password?': 'Ai uitat parola?',

  // routes/mobile-auth.tsx
  'Sign in to mobile app — Portofoliu': 'Intră în aplicația mobilă — Portofoliu',
  'This mobile sign-in request is invalid or incomplete.':
    'Cererea de autentificare din aplicație este greșită sau incompletă.',
  'Could not complete mobile sign-in just now. Return to the app and try again.':
    'Autentificarea în aplicație nu s-a putut încheia acum. Întoarce-te la aplicație și încearcă din nou.',
  'Sign-in cancelled': 'Autentificare anulată',
  'Returning to Portofoliu': 'Înapoi la Portofoliu',
  'Nothing was signed in. You can close this window and return to the app.':
    'Nu s-a deschis nicio sesiune. Poți închide fereastra și te poți întoarce la aplicație.',
  'Your device is ready. If the app does not open automatically, tap below.':
    'Dispozitivul tău este gata. Dacă aplicația nu se deschide singură, apasă mai jos.',
  'Open web ledger': 'Deschide registrul pe web',
  'Return to app': 'Înapoi la aplicație',
  'Open Portofoliu app': 'Deschide aplicația Portofoliu',
  'Invalid sign-in link': 'Link de autentificare greșit',
  'Start sign-in from the Portofoliu mobile app so this device can verify the request.':
    'Pornește autentificarea din aplicația Portofoliu, ca dispozitivul să poată verifica cererea.',
  'Back to Portofoliu': 'Înapoi la Portofoliu',
  'The sign-in challenge or state parameter is missing or malformed.':
    'Un parametru al autentificării lipsește sau este greșit.',
  'Continue to the app': 'Continuă în aplicație',
  'Confirm that you want to sign the Portofoliu mobile app into this membership.':
    'Confirmă că vrei să intri cu acest cont în aplicația mobilă Portofoliu.',
  'Stay on the web': 'Rămâi pe web',
  'Opening app…': 'Se deschide aplicația…',
  'Continue to Portofoliu app': 'Continuă în aplicația Portofoliu',
  'This opens a session for this device only. You can sign out in the app at any time, or change your password in Settings to end every session.':
    'Se deschide o sesiune doar pentru acest dispozitiv. Te poți deconecta oricând din aplicație sau poți schimba parola în Setări, ca să închizi toate sesiunile.',

  // routes/policy.$id.compare.tsx
  '{title} — compare — Portofoliu': '{title} — comparație — Portofoliu',
  'This version was empty.': 'Versiunea aceasta era goală.',
  'Back to history': 'Înapoi la istoric',
  'Nothing to compare': 'Nimic de comparat',
  'This document has no saved versions to set side by side yet.':
    'Documentul nu are încă versiuni salvate de pus alături.',
  Left: 'Stânga',
  Right: 'Dreapta',
  Compare: 'Compară',

  // routes/policy.$id.edit.tsx
  'A blank line starts a new paragraph. A line on its own, with a blank line before and after it, is a heading if it begins with "## ", and a smaller one with "### ".':
    'Un rând gol începe un paragraf nou. Un rând singur, cu câte un rând gol înainte și după, este un titlu dacă începe cu „## ” și un titlu mai mic dacă începe cu „### ”.',
  "This document carries formatting the in-app editor can't hold yet, so the text stays as written and only the title and the status are editable here.":
    'Documentul are formatare pe care editorul de aici nu o poate păstra încă, deci textul rămâne cum este scris și poți modifica doar titlul și starea.',
  'Delete this document': 'Șterge documentul',
  'The document goes for good, and every earlier version behind it goes with it. There is no undo.':
    'Documentul dispare definitiv, împreună cu toate versiunile anterioare. Nu poți reveni.',
  'Saving this one as current archives whichever document was current before.':
    'Dacă îl salvezi drept curent, documentul curent de până acum este arhivat.',
  'Save document': 'Salvează documentul',

  // routes/policy.$id.history.tsx
  '{title} — history — Portofoliu': '{title} — istoric — Portofoliu',
  'Back to the current document': 'Înapoi la documentul curent',
  'No history yet': 'Niciun istoric încă',
  'Every save from here on keeps the text it replaced. This document has been saved once, so there is nothing to compare it against.':
    'De acum, fiecare salvare păstrează textul pe care l-a înlocuit. Documentul a fost salvat o singură dată, deci nu ai cu ce să îl compari.',
  'saved version': 'versiune salvată',
  'saved versions': 'versiuni salvate',

  // routes/policy.tsx
  'Methodology — Portofoliu': 'Metodologie — Portofoliu',
  'Other documents': 'Alte documente',
  History: 'Istoric',
  'None of your documents is marked current, so nothing shows on the dashboard. Open one and set its status to Current, or start another below.':
    'Niciun document nu este marcat drept curent, deci nu apare nimic la averea netă. Deschide unul și alege starea Curent sau începe altul mai jos.',
  'How you invest': 'Cum investești',
  'Start another': 'Începe altul',
  'Nothing written yet': 'Nimic scris încă',
  'A methodology document is the standing answer to “how do I decide?” — the principles, the circle of competence, the valuation rules, the sizing and the sell rules you hold yourself to. It sits apart from any one company so that a decision made in a hurry can be checked against something written calmly.':
    'O metodologie este răspunsul tău de durată la „cum decid?”: principiile, cercul de competență, regulile de evaluare, mărimea pozițiilor și regulile de vânzare pe care le respecți. Stă separat de orice companie, ca o decizie luată în grabă să poată fi comparată cu ceva scris pe îndelete.',
  'It is versioned: every save keeps the previous text, so you can see what you used to believe and when it changed.':
    'Are versiuni: fiecare salvare păstrează textul anterior, deci poți vedea ce credeai înainte și când s-a schimbat.',
  'Start from the skeleton': 'Începe de la schelet',
  'Start from blank': 'Începe de la zero',
  'Current document.': 'Document curent.',
  'Current document · last updated {stamp}': 'Document curent · ultima modificare {stamp}',
  'This document is still empty. <a>Write it</a> and it is kept here, with every earlier version behind it.':
    'Documentul este încă gol. <a>Scrie-l</a> și rămâne aici, cu toate versiunile anterioare.',

  // routes/research.$id.edit.tsx
  'Delete a note written by mistake or twice. To stop following a company, set the status to Passed instead: the note and its reasoning stay.':
    'Șterge o notă scrisă din greșeală sau de două ori. Dacă nu mai urmărești o companie, alege în schimb starea Respinsă: nota și motivele ei rămân.',
  'Save note': 'Salvează nota',
  'Delete this note': 'Șterge nota',

  // routes/research.$id.tsx
  '{company} — Portofoliu': '{company} — Portofoliu',
  '{met} of {total} met': '{met} din {total} îndeplinite',
  'valued {day}': 'evaluată pe {day}',
  'priced {day}': 'preț din {day}',
  'Margin of safety': 'Marjă de siguranță',
  'No value per share recorded yet. <a>Write one</a> and the gap to the market price is drawn here.':
    'Nicio valoare pe acțiune încă. <a>Scrie una</a>, iar aici apare diferența față de prețul pieței.',
  'Expected return a year': 'Randament așteptat pe an',
  'held for {number} years': 'pe {number:de} ani',
  'You hold {value}': 'Deții {value}',
  '← All research': '← Toată cercetarea',
  'Edit scenarios': 'Modifică scenariile',
  Updates: 'Actualizări',
  '{number} filed': '{number} în arhivă',
  Documents: 'Documente',

  // routes/research.new.tsx
  'Write a note — Portofoliu': 'Scrie o notă — Portofoliu',
  'New note': 'Notă nouă',
  'Write a note': 'Scrie o notă',
  'Everything below the company name is optional. A note is worth writing before it is finished — the checklist and the value per share can wait for the reading.':
    'Tot ce urmează după numele companiei este opțional. O notă merită scrisă înainte să fie gata: lista de verificare și valoarea pe acțiune pot aștepta lectura.',

  // routes/research.tsx
  'Research — Portofoliu': 'Cercetare — Portofoliu',
  descending: 'descrescător',
  ascending: 'crescător',
  'Give the note a symbol to price it': 'Dă-i notei un simbol ca să aibă preț',
  'Waiting for the first price on {quoteSymbol}': 'Se așteaptă primul preț pentru {quoteSymbol}',
  'Needs a buy zone and a price in the same currency':
    'Are nevoie de o zonă de cumpărare și de un preț în aceeași monedă',
  'The latest price sits inside the buy zone': 'Ultimul preț este în zona de cumpărare',
  'In zone': 'În zonă',
  'From the latest price to the nearest edge of the buy zone':
    'De la ultimul preț până la cea mai apropiată limită a zonei de cumpărare',
  'in buy zone': 'în zona de cumpărare',
  '<span>{signedPct}</span> vs zone': '<span>{signedPct}</span> față de zonă',
  Margin: 'Marjă',
  'Filter by status': 'Filtrează după stare',
  'Search company or ticker': 'Caută companie sau ticker',
  'Company or ticker': 'Companie sau ticker',
  'Filter by tag': 'Filtrează după etichetă',
  'All tags': 'Toate etichetele',
  'Find transactions': 'Caută tranzacții',
  'Holding or symbol': 'Deținere sau simbol',
  'All types': 'Toate tipurile',
  From: 'De la',
  To: 'Până la',
  'No transaction matches.': 'Nicio tranzacție nu se potrivește.',
  'transaction matches': 'tranzacție se potrivește',
  'transactions match': 'tranzacții se potrivesc',
  Apply: 'Aplică',
  Clear: 'Golește',
  'No research notes yet': 'Nicio notă de cercetare încă',
  'No notes match these filters': 'Nicio notă nu se potrivește cu filtrele',
  'Write the first note': 'Scrie prima notă',
  'Clear the filters': 'Golește filtrele',
  'A note carries a thesis, a checklist and a value per share. It is worth starting one long before it is finished.':
    'O notă are o teză, o listă de verificare și o valoare pe acțiune. Merită începută cu mult înainte să fie gata.',
  'Widen the status, tag or search and the list fills back in.':
    'Lărgește starea, eticheta sau căutarea și lista se umple din nou.',
  notes: 'note',
  '{shown} of {count}': '{shown} din {count}',
  'Deleted the note.': 'Nota a fost ștearsă.',
  'Vs zone': 'Față de zonă',
  'checklist {scoreBadge}': 'listă {scoreBadge}',
  'Expected annualized return': 'Randament anual așteptat',
  'Needs a price and a value per share': 'Are nevoie de un preț și de o valoare pe acțiune',

  // routes/reset-password.tsx
  'Password saved': 'Parolă salvată',
  'Open the link from your email': 'Deschide linkul din e-mail',
  'Choose a new password': 'Alege o parolă nouă',
  'That reset link no longer works': 'Linkul de resetare nu mai funcționează',
  'That reset link is invalid or has expired. Ask for a new one.':
    'Linkul de resetare este greșit sau a expirat. Cere unul nou.',
  'What this means': 'Ce înseamnă asta',
  'Your password was changed. Sign in with the new one.':
    'Parola a fost schimbată. Autentifică-te cu cea nouă.',
  'We could not sign you in just now, but the new password is in place and the reset link is used up.':
    'Nu te-am putut autentifica acum, dar parola nouă este salvată, iar linkul de resetare a fost folosit.',
  'This page sets a new password only when opened from a reset email.':
    'Pagina setează o parolă nouă doar când este deschisă dintr-un e-mail de resetare.',
  'It was already used, or it is more than an hour old.':
    'A fost deja folosit sau este mai vechi de o oră.',
  'A reset link works once and stops working an hour after it was sent. Open the newest one from your inbox, or ask for another.':
    'Un link de resetare funcționează o singură dată și expiră la o oră după trimitere. Deschide-l pe cel mai nou din inbox sau cere altul.',
  'Ask for a new link': 'Cere un link nou',
  'Pick a long password, or let your password manager make one. This link works once.':
    'Alege o parolă lungă sau lasă managerul de parole să facă una. Linkul funcționează o singură dată.',
  'Link expired? <a>Ask for another</a>': 'Linkul a expirat? <a>Cere altul</a>',
  'Repeat the password': 'Repetă parola',
  'Save new password': 'Salvează parola nouă',

  // routes/summary.tsx
  '7 days': '7 zile',
  'Last month': 'Luna trecută',
  'Alerts — Portofoliu': 'Alerte — Portofoliu',
  'See all your alerts': 'Vezi toate alertele',
  'Some of those alerts could not be acknowledged. The ones left are still listed.':
    'Unele alerte nu au putut fi confirmate. Cele rămase sunt încă în listă.',
  Fired: 'Declanșate',
  'Acknowledge all of these': 'Confirmă-le pe toate',
  'Nothing new has fired.': 'Nicio alertă nouă nu s-a declanșat.',
  'Acknowledged before': 'Confirmate anterior',
  Watching: 'Urmărite',
  'Nothing is watched now. Add an alert on a holding or on a research note.':
    'Nu este urmărit nimic acum. Adaugă o alertă la o deținere sau la o notă de cercetare.',
  'No alerts yet': 'Nicio alertă încă',
  'Choose a holding': 'Alege o deținere',
  'Open a holding with a price feed or a research note with a symbol, and add an alert there. All of them are then listed here.':
    'Deschide o deținere cu preț automat sau o notă de cercetare cu simbol și adaugă acolo o alertă. Toate apar apoi aici.',
  'Summary — Portofoliu': 'Rezumat — Portofoliu',
  'See what changed this week': 'Vezi ce s-a schimbat în ultima săptămână',
  'Change in net worth': 'Schimbarea averii nete',
  'At the start': 'La început',
  'At the end': 'La sfârșit',
  'Prices and exchange rates': 'Prețuri și cursuri valutare',
  'On the units you held at the start.': 'La unitățile deținute la început.',
  'Bought, sold, added, removed': 'Cumpărat, vândut, adăugat, eliminat',
  'What you sold in full counts at its value at the start. The cash counts once you record it.':
    'Ce ai vândut în întregime contează la valoarea de la început. Banii contează după ce îi înregistrezi.',
  'Values you entered': 'Valori introduse de tine',
  'Cash, debts, property and other values kept by hand.':
    'Numerar, datorii, imobile și alte valori ținute manual.',
  purchase: 'cumpărare',
  purchases: 'cumpărări',
  sale: 'vânzare',
  sales: 'vânzări',
  'None recorded in these days.': 'Nimic înregistrat în aceste zile.',
  'Bought and sold': 'Cumpărat și vândut',
  'Dividends and interest': 'Dividende și dobânzi',
  '{count} out of the sums: no exchange rate is stored for the currency.':
    '{count} în afara sumelor: nu există curs valutar pentru monedă.',
  'transaction is': 'tranzacție este',
  'transactions are': 'tranzacții sunt',
  'Research you last changed in these days':
    'Note de cercetare modificate ultima dată în aceste zile',
  'Coming up, until {day}': 'Urmează, până la {day}',
  'Nothing in your calendar by then.': 'Nimic în calendar până atunci.',
  'Open the calendar': 'Deschide calendarul',
  Summary: 'Rezumat',
  'Nothing to sum up yet': 'Încă nu e nimic de rezumat',
  'Add what you own. This page then shows what changed in a week or a month, and why.':
    'Adaugă ce deții. Pagina arată apoi ce s-a schimbat într-o săptămână sau o lună, și de ce.',
  '{first} to {last}': '{first} – {last}',
  'The change in net worth needs a stored total in {currency} from the start of these days. One is kept for each day.':
    'Schimbarea averii nete are nevoie de un total salvat în {currency} la începutul acestor zile. Se păstrează câte unul pentru fiecare zi.',
  'Left out of both totals, because a price or an exchange rate was missing at one end, or a stock split makes the two days impossible to compare: {names}.':
    'În afara ambelor totaluri, fiindcă la unul dintre capete lipsea un preț sau un curs valutar, ori o divizare de acțiuni face zilele imposibil de comparat: {names}.',
  'At the exchange rates of today.': 'La cursurile valutare de azi.',
  'This could not be read just now.': 'Nu s-a putut citi acum.',
  'Rose the most': 'Au crescut cel mai mult',
  'Fell the most': 'Au scăzut cel mai mult',

  // routes/return.tsx
  'Return — Portofoliu': 'Randament — Portofoliu',
  '{count} an old price, value or exchange rate.': '{count} un preț, o valoare sau un curs vechi.',
  'Since {start}, on everything you bought. A yearly figure needs a full year.':
    'Din {start}, la tot ce ai cumpărat. O cifră anuală are nevoie de un an întreg.',
  'Worth today': 'Valoare azi',
  'Bought in total': 'Total cumpărat',
  'Also with money from earlier sales.': 'Inclusiv cu bani din vânzări anterioare.',
  'Separate fees': 'Comisioane separate',
  'By holding': 'Pe dețineri',
  'Return by holding': 'Randament pe dețineri',
  Gained: 'Câștigat',
  'Old price or value': 'Preț sau valoare veche',
  'per year': 'pe an',
  'in total': 'în total',
  'Not counted': 'Neincluse',
  '{count} counted, sold ones included.': 'Calculat din {count}, inclusiv cele vândute.',
  '{base} {count} not counted: see why below.':
    '{base} {count} în afara calculului: vezi mai jos de ce.',
  'No return yet': 'Niciun randament încă',
  'Import from a file': 'Importă dintr-un fișier',
  'Record what you bought and sold, from the first purchase. This page then shows what your investments returned together, and what the same money would have made in an index.':
    'Înregistrează ce ai cumpărat și ce ai vândut, de la prima achiziție. Pagina arată apoi randamentul tuturor investițiilor la un loc și cât ar fi făcut aceiași bani într-un indice.',
  '{coverage} Debts, and cash without a recorded purchase, are left out. Amounts in another currency are converted at the rate of their day, so exchange rates are part of the return.':
    '{coverage} Datoriile și numerarul fără o cumpărare înregistrată nu intră în calcul. Sumele în altă monedă sunt convertite la cursul din ziua lor, deci și cursul face parte din randament.',
  'No comparison with an index is shown. It needs index prices for every day you bought or sold, and an index that would have had enough to pay what you took out.':
    'Nu apare o comparație cu un indice. Ea are nevoie de prețurile indicelui în fiecare zi în care ai cumpărat sau ai vândut și de un indice care ar fi putut plăti cât ai retras.',

  // routes/settings.tsx
  'Please wait a minute before making another link.':
    'Așteaptă un minut înainte să creezi alt link.',
  'Saved.': 'Salvat.',
  'Saved the tag.': 'Eticheta a fost salvată.',
  'Removed the tag.': 'Eticheta a fost eliminată.',
  'Removed the key.': 'Cheia a fost eliminată.',
  'The calendar link no longer works.': 'Linkul de calendar nu mai funcționează.',
  'Password changed. Every other device was signed out.':
    'Parola a fost schimbată. Toate celelalte dispozitive au fost deconectate.',
  'Password changed. Every other device was signed out, and your API keys, calendar link and assistant connections were removed. Create a key or reconnect an assistant when you need one again.':
    'Parola a fost schimbată. Toate celelalte dispozitive au fost deconectate, iar cheile API, linkul de calendar și conexiunile asistenților au fost eliminate. Creează o cheie sau reconectează un asistent când ai din nou nevoie.',
  'Password changed. Every other device was signed out and your API keys and calendar link were removed, so no assistant can reach your ledger. The assistant connections themselves could not be closed just now, so an assistant may still list Portofoliu until you remove it there.':
    'Parola a fost schimbată. Toate celelalte dispozitive au fost deconectate, iar cheile API și linkul de calendar au fost eliminate, deci niciun asistent nu mai ajunge la registrul tău. Conexiunile asistenților nu au putut fi închise acum, deci un asistent poate afișa în continuare Portofoliu până îl elimini de acolo.',
  'Settings — Portofoliu': 'Setări — Portofoliu',
  '{copy} Every total is converted to {baseCurrency}.':
    '{copy} Fiecare total este convertit în {baseCurrency}.',
  'That form said nothing to do.': 'Formularul nu a cerut nimic.',
  'Your membership': 'Contul tău',
  'The language of this website in this browser. The phone app has its own.':
    'Limba site-ului în acest browser. Aplicația de telefon o are pe a ei.',
  Appearance: 'Aspect',
  'Light or dark colours for this website in this browser.':
    'Culori luminoase sau întunecate pentru acest site, în acest browser.',
  'Same as the device': 'La fel ca dispozitivul',
  Light: 'Luminos',
  Dark: 'Întunecat',
  'The currency every total is converted into, and how long a figure stays believable.':
    'Moneda în care este convertit fiecare total și cât timp rămâne credibilă o cifră.',
  'Save valuation settings': 'Salvează setările de evaluare',
  'Nothing to change yet': 'Nimic de modificat încă',
  'The labels on research notes. Renaming one renames it everywhere it is used.':
    'Etichetele notelor de cercetare. Dacă redenumești una, se schimbă peste tot unde este folosită.',
  Checklists: 'Liste de verificare',
  'The templates a research note answers. A note copies one when it is attached, so editing a template never rewrites a note already written.':
    'Șabloanele la care răspunde o notă de cercetare. O notă copiază șablonul când este atașat, deci modificarea lui nu rescrie niciodată o notă deja scrisă.',
  'Manage checklist templates': 'Gestionează șabloanele de verificare',
  Security: 'Securitate',
  'Changing the password signs out every other device. This one stays signed in.':
    'Schimbarea parolei deconectează toate celelalte dispozitive. Acesta rămâne conectat.',
  'You signed in with Apple or Google. You can also set a password below to sign in with email.':
    'Te-ai autentificat cu Apple sau Google. Mai jos poți seta și o parolă, ca să intri cu e-mailul.',
  'Connected:': 'Conectat:',
  'Change password': 'Schimbă parola',
  'Set password': 'Setează parola',
  'Changing…': 'Se schimbă…',
  'Setting…': 'Se setează…',
  'It is on. Manage it': 'Este activă. Gestioneaz-o',
  'It is off. Turn it on': 'Este oprită. Activeaz-o',
  'Your assistant': 'Asistentul tău',
  'API keys': 'Chei API',
  'Calendar link': 'Link de calendar',
  'Download your data': 'Descarcă datele tale',
  'Download my data': 'Descarcă datele mele',

  // routes/settings.two-step.tsx
  '{TWO_STEP_TITLE} — Portofoliu': '{TWO_STEP_TITLE} — Portofoliu',
  'Two-step sign-in is off.': 'Autentificarea în doi pași este oprită.',
  'Save your recovery codes': 'Salvează codurile de recuperare',
  'Each one signs you in once if you lose your phone. They are shown only now. Print them, or keep them in a password manager, not only on the phone.':
    'Fiecare te lasă să intri o singură dată dacă îți pierzi telefonul. Sunt afișate doar acum. Tipărește-le sau ține-le într-un manager de parole, nu doar pe telefon.',
  'I saved them': 'Le-am salvat',
  'Scan this with your app': 'Scanează cu aplicația ta',
  'Use any authenticator app: Google Authenticator, Microsoft Authenticator, 1Password, or the Passwords app on an iPhone.':
    'Folosește orice aplicație de autentificare: Google Authenticator, Microsoft Authenticator, 1Password sau aplicația Parole de pe iPhone.',
  'QR code for your authenticator app': 'Cod QR pentru aplicația de autentificare',
  'On this same phone, <a>open your app</a>, or type this key into it:':
    'Dacă ești chiar pe acel telefon, <a>deschide aplicația</a> sau scrie în ea această cheie:',
  'Code from your app': 'Codul din aplicație',
  'Six digits. A new one appears every 30 seconds. Every other device is signed out when you finish.':
    'Șase cifre. Apare unul nou la fiecare 30 de secunde. Toate celelalte dispozitive sunt deconectate când termini.',
  'Turn it on': 'Activează',
  'You need an authenticator app on your phone. It asks for a code after your password, and after Apple or Google. Assistants and API keys you already connected keep working.':
    'Ai nevoie de o aplicație de autentificare pe telefon. Ți se cere un cod după parolă și după Apple sau Google. Asistenții și cheile API conectate deja funcționează în continuare.',
  'Starting…': 'Se pornește…',
  Start: 'Începe',
  'It is on': 'Este activă',
  'Every sign-in asks for a code from your app. You have {count} left.':
    'Fiecare autentificare cere un cod din aplicația ta. Mai ai {count}.',
  'Since {day}. Every sign-in asks for a code from your app. You have {count} left.':
    'Din {day}. Fiecare autentificare cere un cod din aplicația ta. Mai ai {count}.',
  'recovery code': 'cod de recuperare',
  'recovery codes': 'coduri de recuperare',
  'Without your phone and without a recovery code, you cannot sign in. Make new codes now.':
    'Fără telefon și fără un cod de recuperare nu te poți autentifica. Creează acum coduri noi.',
  'You signed in with a recovery code, so this page needs no other code for the first 15 minutes.':
    'Te-ai autentificat cu un cod de recuperare, deci pagina nu cere alt cod în primele 15 minute.',
  'New phone? Turn it off, then on again with the new one. New recovery codes replace all the old ones.':
    'Telefon nou? Dezactiveaz-o, apoi activeaz-o din nou cu cel nou. Codurile de recuperare noi le înlocuiesc pe toate cele vechi.',
  'From your app, one you have not used yet, or a recovery code.':
    'Din aplicația ta, unul nefolosit încă, sau un cod de recuperare.',
  'Making…': 'Se creează…',
  'Make new recovery codes': 'Creează coduri de recuperare noi',
  'Turning off…': 'Se dezactivează…',
  'Turn it off': 'Dezactivează',

  // routes/signup.tsx
  'Something went wrong on our side. Try again in a moment.':
    'Ceva nu a mers la noi. Încearcă din nou peste câteva momente.',
  'That does not look like an email address.': 'Nu pare să fie o adresă de e-mail.',
  'That address cannot receive mail from us. Use another one.':
    'Adresa nu poate primi mesaje de la noi. Folosește alta.',
  'Check your inbox — Portofoliu': 'Verifică-ți inboxul — Portofoliu',
  'We sent a link to set your password to <b>{email}</b>.':
    'Am trimis un link pentru parolă la <b>{email}</b>.',
  'Use a different address': 'Folosește altă adresă',
  'Open it within {SIGNUP_LINK_HOURS} hours to choose a password. If nothing arrives within a few minutes, check your spam folder. If this address is already a member, we sent a note with a sign-in link instead.':
    'Deschide-l în {SIGNUP_LINK_HOURS} de ore ca să alegi o parolă. Dacă nu vine nimic în câteva minute, verifică folderul spam. Dacă adresa are deja un cont, am trimis în schimb un mesaj cu un link de autentificare.',
  'Asked again. We send one link at most every ten minutes, so if one went out in the last ten minutes no new one was sent. Use the newest email you have.':
    'Cerut din nou. Trimitem cel mult un link la zece minute, deci dacă a plecat unul în ultimele zece minute nu s-a trimis altul. Folosește cel mai nou e-mail.',
  'Send it again': 'Trimite din nou',
  'Registration is full — Portofoliu': 'Înscrieri închise — Portofoliu',
  'Registration is full for now': 'Înscrierile sunt închise deocamdată',
  'Portofoliu admits a limited number of members while it grows.':
    'Portofoliu primește un număr limitat de membri cât timp crește.',
  'Nothing was stored about your address. Try again in a few weeks.':
    'Nu am păstrat nimic despre adresa ta. Încearcă din nou peste câteva săptămâni.',
  'Sign up — Portofoliu': 'Înscrie-te — Portofoliu',
  'Sign up': 'Înscrie-te',
  'Enter your email address. We will send you a link to set your password.':
    'Scrie adresa ta de e-mail. Îți trimitem un link ca să îți setezi parola.',
  'Already a member? <a>Sign in</a>': 'Ai deja cont? <a>Intră în cont</a>',
  'Signing up means you are {MINIMUM_AGE} or older and accept <a>the terms</a>. How your data is handled: <a2>the privacy notice</a2>.':
    'Dacă te înscrii, confirmi că ai cel puțin {MINIMUM_AGE} ani și accepți <a>termenii</a>. Cum sunt tratate datele tale: <a2>nota de confidențialitate</a2>.',
  'Send me the link': 'Trimite-mi linkul',

  // routes/targets.tsx
  'Targets — Portofoliu': 'Ținte — Portofoliu',
  Allocation: 'Alocare',
  'Write the share of everything you own that you want in each category. Net worth then shows how far each one is from it. Debts are left out.':
    'Scrie ce pondere vrei să aibă fiecare categorie din tot ce deții. Averea netă arată apoi cât de departe este fiecare. Datoriile nu se iau în calcul.',
  'Save targets': 'Salvează țintele',
  'Tell me when a category is this many points from its target':
    'Anunță-mă când o categorie este la atâtea puncte de țintă',
  'From 1 to 50, or empty for never. It is said on Net worth and under Alerts, and again after 30 days if it lasts. While a holding has no value or waits for your answer on a stock split, nothing is compared.':
    'De la 1 la 50, sau gol pentru niciodată. Apare la Avere netă și la Alerte, și din nou după 30 de zile dacă durează. Cât timp o deținere nu are valoare sau așteaptă răspunsul tău la o divizare de acțiuni, nu se compară nimic.',
  'Use a whole number from 1 to 50.': 'Folosește un număr întreg de la 1 la 50.',
  'Alerts when a category is this many points from its target: {points}.':
    'Anunță când o categorie ajunge la această distanță de țintă, în puncte: {points}.',
  'Remove the targets': 'Elimină țintele',

  // routes/templates.$id.edit.tsx
  'Notes that carry a copy of this checklist keep every item, tick and note — they were copied when it was attached. Only the link back to this template goes. There is no undo.':
    'Notele care au o copie a acestei liste păstrează fiecare întrebare, bifă și notiță: au fost copiate când a fost atașată. Dispare doar legătura cu șablonul. Nu poți reveni.',
  '{name} (copy)': '{name} (copie)',
  'Checklist template': 'Șablon de verificare',
  'Save template': 'Salvează șablonul',
  'A copy is the way to try a variation without disturbing the notes that answer this one.':
    'Cu o copie poți încerca o variantă fără să atingi notele care răspund la acesta.',
  Duplicate: 'Duplică',
  'Delete this template': 'Șterge șablonul',

  // routes/templates.new.tsx
  'New checklist template — Portofoliu': 'Șablon de verificare nou — Portofoliu',
  'New template': 'Șablon nou',

  // routes/templates.tsx
  'Checklist templates — Portofoliu': 'Șabloane de verificare — Portofoliu',
  'A checklist template is the set of tests you ask of every business. A note copies one when it is attached, so what you change here never rewrites a note already written.':
    'Un șablon este setul de probe pe care le ceri de la orice afacere. O notă îl copiază când este atașat, deci ce modifici aici nu rescrie niciodată o notă deja scrisă.',
  Templates: 'Șabloane',
  'Nothing defined yet': 'Nimic definit încă',
  'Two are worth having from the start: <b>Quality compounder</b>, the eight things a business has to demonstrate, and <b2>Downside-first</b2>, the same reading from the other end. Both are yours to edit once they exist.':
    'Două merită avute de la început: <b>Afacere de calitate</b>, cele opt lucruri pe care trebuie să le arate o afacere, și <b2>Întâi riscurile</b2>, aceeași lectură din celălalt capăt. Pe amândouă le poți modifica după ce există.',
  'Add the starter templates': 'Adaugă șabloanele de început',
  'Write your own': 'Scrie propriul șablon',
  item: 'întrebare',
  items: 'întrebări',

  // routes/transactions.$id.edit.tsx
  'Transaction — Portofoliu': 'Tranzacție — Portofoliu',
  'Holding {holding}': 'Deținerea {holding}',
  'Correcting a transaction does not change the quantity or cost of the holding. If those are wrong too, <a>edit the holding</a>.':
    'Corectarea unei tranzacții nu schimbă cantitatea sau costul deținerii. Dacă și acelea sunt greșite, <a>modifică deținerea</a>.',
  'Save transaction': 'Salvează tranzacția',
  'Delete this transaction': 'Șterge tranzacția',
  'The entry goes for good. The quantity and cost of the holding stay as they are.':
    'Tranzacția dispare definitiv. Cantitatea și costul deținerii rămân cum sunt.',

  // routes/transactions.import.tsx
  'Saved {saved} of {count}.': 'Salvate: {saved} din {count}.',
  'Import transactions — Portofoliu': 'Importă tranzacții — Portofoliu',
  'The history of transactions from your broker; at XTB that is the report of cash operations. In a file with several sheets or tables, the one whose headings fit best is read. Up to {MAX_TRADE_ROWS} rows.':
    'Istoricul tranzacțiilor de la broker; la XTB, raportul operațiunilor de numerar. Dintr-un fișier cu mai multe foi sau tabele se citește cel cu titlurile de coloană cele mai potrivite. Cel mult {MAX_TRADE_ROWS:de} rânduri.',
  'Dates look like': 'Cum arată datele',
  'The total is what a purchase cost with its fees, or what a sale brought after them. Pick a fee only when the total leaves it out.':
    'Totalul este cât a costat o cumpărare cu comisioane sau cât a adus o vânzare după ele. Alege un comision doar când totalul nu îl cuprinde.',
  'Not added to the amounts: {value}. That is right when the total already includes them.':
    'Neadăugate la sume: {value}. Este corect când totalul le cuprinde deja.',
  'Leave out': 'Lasă deoparte',
  'Which holding each one is': 'Ce deținere este fiecare',
  'Transactions belong to a holding. One that is left out and has no purchase here, or sells more than it buys, cannot be added from this list: <a>add the holding</a> first, then check the list again.':
    'Tranzacțiile țin de o deținere. Una lăsată pe dinafară care nu are nicio cumpărare aici, sau care vinde mai mult decât cumpără, nu poate fi adăugată din listă: <a>adaugă deținerea</a> întâi, apoi verifică din nou lista.',
  'Not in your ledger': 'Nu este în registrul tău',
  'Holdings to add': 'Dețineri de adăugat',
  'These were not found in your ledger. The ones you tick are added with what the trades leave: compare the quantity with your broker, because a stock split or an older trade can be missing from the list.':
    'Acestea nu au fost găsite în registrul tău. Cele bifate se adaugă cu ce rămâne din tranzacții: compară cantitatea cu cea de la broker, fiindcă din listă poate lipsi o divizare de acțiuni sau o tranzacție mai veche.',
  'Account of the new holdings': 'Contul deținerilor noi',
  'Add {name}': 'Adaugă {name}',
  'The day it was sold is not on the calendar.': 'Ziua în care s-a vândut nu există în calendar.',
  'Would hold {quantity}': 'Ai avea {quantity}',
  'Your ledger already has a holding like this. Pick it above, or tick this to add another one.':
    'Registrul tău are deja o deținere ca aceasta. Alege-o mai sus sau bifeaz-o aici ca să adaugi încă una.',
  'row whose holding cannot be added yet': 'rând a cărui deținere nu poate fi adăugată încă',
  'rows whose holdings cannot be added yet': 'rânduri ale căror dețineri nu pot fi adăugate încă',
  'Sold completely on {day}': 'Vândută complet pe {day}',
  'cost {cost}': 'cost {cost}',
  'Its holding cannot be added yet': 'Deținerea ei nu poate fi adăugată încă',
  'The new holdings could not be checked. Try again in a moment.':
    'Deținerile noi nu au putut fi verificate. Încearcă din nou peste puțin timp.',
  'This account already has a holding with that symbol or name. Pick it above instead.':
    'Contul are deja o deținere cu acest simbol sau nume. Alege-o mai sus.',
  'Type its symbol, or add it by hand with its value and then check the list again.':
    'Scrie simbolul, sau adaug-o de mână cu valoarea ei și apoi verifică din nou lista.',
  'Not saved: its holding could not be added.': 'Nesalvată: deținerea ei nu a putut fi adăugată.',
  'The trades add up.': 'Tranzacțiile se potrivesc.',
  'The trades add up. Return {rate} a year.': 'Tranzacțiile se potrivesc. Randament {rate} pe an.',
  'The trades add up. Return {rate}.': 'Tranzacțiile se potrivesc. Randament {rate}.',
  'The trades do not lead to the {quantity} you hold, so no return is shown until they do. Is an earlier trade missing?':
    'Tranzacțiile nu dau cantitatea de {quantity} pe care o deții, deci randamentul nu apare până atunci. Lipsește o tranzacție mai veche?',
  'No purchase yet, so no return is shown.': 'Nicio cumpărare încă, deci randamentul nu apare.',
  'The transactions are in more than one currency, and the exchange rate for one of their days is missing, so no return is shown.':
    'Tranzacțiile sunt în mai multe monede și lipsește cursul valutar pentru una dintre zile, deci randamentul nu apare.',
  'A stock split waits for your answer on the Holdings page.':
    'O divizare de acțiuni așteaptă răspunsul tău în pagina Dețineri.',
  'The holding needs a current value before a return is shown.':
    'Deținerea are nevoie de o valoare curentă ca să apară randamentul.',
  'After the import': 'După import',
  '<span>{name}</span>, {added} new: {outlookLine}':
    '<span>{name}</span>, noi: {added}. {outlookLine}',
  'Already recorded': 'Deja înregistrată',
  'No holding picked': 'Nicio deținere aleasă',
  'Import row {value}, {label}': 'Importă rândul {value}, {label}',
  'Row {value}': 'Rândul {value}',
  'Quantity {quantity}': 'Cantitate {quantity}',
  'Import transactions': 'Importă tranzacții',
  'Bring in what you bought, sold and received in the past. The holdings you have stay as they are: the list explains how you got to them, so that each one shows its real return. Those you do not have yet can be added from it. You see every row before anything is saved. Your assistant can do this too: <a>give it the statement</a>.':
    'Adu ce ai cumpărat, ce ai vândut și ce ai încasat în trecut. Deținerile pe care le ai rămân cum sunt: lista explică cum ai ajuns la ele, ca fiecare să își arate randamentul real. Cele pe care nu le ai încă pot fi adăugate din ea. Vezi fiecare rând înainte să se salveze ceva. O poate face și asistentul: <a>dă-i extrasul</a>.',

  // routes/transactions.new.tsx
  'Record a transaction — Portofoliu': 'Înregistrează o tranzacție — Portofoliu',
  'Record a transaction': 'Înregistrează o tranzacție',
  'Nothing to record it on': 'Nimic pe care să o înregistrezi',
  'A transaction belongs to a holding. Add the holding first.':
    'O tranzacție ține de o deținere. Adaugă întâi deținerea.',
  'Something that already happened: a purchase, a sale, or income that reached you. Nothing is bought or sold here.':
    'Ceva care a avut deja loc: o cumpărare, o vânzare sau un venit primit. Aici nu se cumpără și nu se vinde nimic.',
  '{dividendFacts} Enter what reached you, and the day it did.':
    '{dividendFacts} Scrie suma primită și ziua în care a ajuns.',
  'Recording…': 'Se înregistrează…',

  // routes/transactions.tsx
  'Transactions and income — Portofoliu': 'Tranzacții și venituri — Portofoliu',
  Received: 'Primit',
  'Income in the last 12 months': 'Venituri în ultimele 12 luni',
  'Dividends and interest you recorded, at today’s exchange rates.':
    'Dividendele și dobânzile înregistrate, la cursul de azi.',
  '{count} left out because no exchange rate is stored.':
    '{count} în afara calculului, fiindcă nu există un curs valutar salvat.',
  'entry is': 'înregistrare este',
  'entries are': 'înregistrări sunt',
  'Income by year': 'Venituri pe ani',
  'Income by holding in the last 12 months': 'Venituri pe dețineri în ultimele 12 luni',
  'Last 12 months': 'Ultimele 12 luni',
  'Record what you bought, sold and received in dividends and interest. Each holding then shows its real return, and this page shows your income.':
    'Înregistrează ce ai cumpărat, ce ai vândut și ce ai primit ca dividende și dobânzi. Fiecare deținere își arată apoi randamentul real, iar pagina aceasta veniturile.',
  'All transactions': 'Toate tranzacțiile',

  // routes/verify.tsx
  'Set your password': 'Setează-ți parola',
  'That link has expired': 'Linkul a expirat',
  'That link did not work': 'Linkul nu a funcționat',
  'This page sets your password only when opened from the sign-up email.':
    'Pagina îți setează parola doar când este deschisă din e-mailul de înscriere.',
  'A link to set your password works for {SIGNUP_LINK_HOURS} hours.':
    'Un link pentru setarea parolei funcționează {SIGNUP_LINK_HOURS} de ore.',
  'The link was already used, or it is not one of ours.':
    'Linkul a fost deja folosit sau nu este al nostru.',
  'Send a new link': 'Trimite un link nou',
  'If that address has a membership still waiting for its password, a link is in its inbox or on its way.':
    'Dacă adresa are un cont care își așteaptă parola, un link este în inbox sau pe drum.',
  'We send one at most every ten minutes, so look for an earlier one too: the newest email holds the link that works. If nothing arrives, the membership may already be set up. Sign in, or reset the password.':
    'Trimitem cel mult unul la zece minute, deci caută și unul mai vechi: cel mai nou e-mail are linkul care funcționează. Dacă nu vine nimic, contul poate fi deja gata. Intră în cont sau resetează parola.',
  'A link works once. If you already chose a password, sign in. Otherwise ask for a new link below.':
    'Un link funcționează o singură dată. Dacă ai ales deja o parolă, intră în cont. Altfel, cere mai jos un link nou.',
  'The last step of joining. Pick a long password, or let your password manager make one.':
    'Ultimul pas al înscrierii. Alege o parolă lungă sau lasă managerul de parole să facă una.',
  'Already set it? Sign in': 'Ai setat-o deja? Intră în cont',
  'You are signed in as {signedInAs}. Setting this password signs you in as the new member instead.':
    'Contul deschis acum este {signedInAs}. Dacă setezi această parolă, intri în schimb în contul noului membru.',
  'You are signed in as {signedInAs}. Setting this password signs you in as {email} instead.':
    'Contul deschis acum este {signedInAs}. Dacă setezi această parolă, intri în schimb în contul {email}.',
  'Finishing…': 'Se termină…',
  'Finish joining': 'Termină înscrierea',

  // routes/welcome.tsx
  'Portofoliu keeps one record of what you own and owe: shares and funds, property, gold, cash, and debts such as a mortgage. It values them in the currency you choose and keeps the research behind each holding. It is free, and no other member can see your ledger.':
    'Portofoliu ține o singură evidență a ce deții și ce datorezi: acțiuni și fonduri, proprietăți, aur, numerar și datorii precum un credit ipotecar. Le evaluează în moneda aleasă de tine și păstrează cercetarea din spatele fiecărei dețineri. Este gratuit, iar niciun alt membru nu îți vede registrul.',
  'Portofoliu — a free, private ledger of what you own and owe':
    'Portofoliu — un registru gratuit și privat pentru ce deții și ce datorezi',
  'Record what you own and owe in one private ledger: shares, ETFs, Bucharest-listed stocks, property, gold, cash and loans. Free. Works with Claude and ChatGPT.':
    'Notează ce deții și ce datorezi într-un singur registru privat: acțiuni, ETF-uri, acțiuni de la BVB, proprietăți, aur, numerar și credite. Gratuit. Funcționează cu Claude și ChatGPT.',
  'Signing up sends you one email: the link to set your password. There is no newsletter.':
    'La înscriere primești un singur e-mail: linkul pentru parolă. Nu există newsletter.',
  'What it records': 'Ce ține în evidență',
  'Shares, ETFs and funds, Bucharest-listed stocks, bonds, crypto and gold, in 30 currencies. Listed prices refresh every 15 minutes from public sources. Property, cash and debts you value by hand. A figure no refresh has confirmed is marked stale, and a holding that cannot be valued says why.':
    'Acțiuni, ETF-uri și fonduri, acțiuni de la BVB, obligațiuni, cripto și aur, în 30 de monede. Prețurile de la bursă se actualizează la fiecare 15 minute, din surse publice. Proprietățile, numerarul și datoriile le evaluezi tu. O cifră neconfirmată de nicio actualizare este marcată ca veche, iar o deținere fără valoare spune de ce.',
  'Before you buy, write a note: a thesis, a checklist, a value per share, and the margin between that value and today’s price. Notes record your reasoning. They are not recommendations.':
    'Înainte să cumperi, scrie o notă: o teză, o listă de verificare, o valoare pe acțiune și marja dintre ea și prețul de azi. Notele păstrează raționamentul tău. Nu sunt recomandări.',
  'Claude and ChatGPT': 'Claude și ChatGPT',
  'Connect Claude, ChatGPT or another assistant that supports MCP, then tell it what you own and owe. It records holdings, debts, accounts, research notes, calendar events and price alerts for you. It reads your ledger and no other, and it cannot move money. Disconnect it in Settings at any time.':
    'Conectează Claude, ChatGPT sau alt asistent care acceptă MCP, apoi spune-i ce deții și ce datorezi. Notează pentru tine dețineri, datorii, conturi, note de cercetare, evenimente și alerte de preț. Citește registrul tău și niciun altul și nu poate muta bani. Îl deconectezi oricând din Setări.',
  'How to connect an assistant': 'Cum conectezi un asistent',
  'Joining and leaving': 'Înscrierea și plecarea',
  'Anyone 18 or older can join with an email address and password. No broker logins, no ads and no third-party analytics: your records are stored in the EU, and the source code is MIT open source. To leave, download a copy of everything in Settings, then delete your membership there.':
    'Oricine are cel puțin 18 ani se poate înscrie cu o adresă de e-mail și o parolă. Fără parole de la broker, fără reclame și fără analiză de la terți: datele tale sunt păstrate în UE, iar codul sursă este deschis, sub licența MIT. Ca să pleci, descarci din Setări o copie cu tot, apoi îți ștergi contul tot acolo.',
  'View the source on GitHub': 'Vezi codul sursă pe GitHub',
  'Look around a sample portfolio first': 'Uită-te întâi la un portofoliu de exemplu',
  'Private · Free · Open source · Works with Claude and ChatGPT':
    'Privat · Gratuit · Cod sursă deschis · Funcționează cu Claude și ChatGPT',
  'A ledger of one’s own.': 'Un registru doar al tău.',
  'What a ledger looks like': 'Cum arată un registru',
  Join: 'Înscrie-te',

  // root.tsx
  'There is nothing at this address. The link may be mistyped, or the page may have been removed.':
    'Nu există nimic la această adresă. Linkul poate fi scris greșit sau pagina a fost eliminată.',
  'The server refused this request without saying why. Go back and try again. If it keeps happening, write to {supportLink}.':
    'Serverul a refuzat cererea fără să spună de ce. Întoarce-te și încearcă din nou. Dacă se repetă, scrie la {supportLink}.',
  'The page failed while it was being built. Nothing you did caused it, and nothing was changed. Reload in a moment. If it keeps failing, write to {supportLink}.':
    'Pagina a dat o eroare în timp ce era construită. Nu este din cauza ta și nimic nu s-a schimbat. Reîncarc-o peste câteva momente. Dacă eroarea rămâne, scrie la {supportLink}.',
  'Built by <span>Kronstadtsoft</span> <span2>↗</span2><span3> (opens in a new tab)</span3>':
    'Creat de <span>Kronstadtsoft</span> <span2>↗</span2><span3> (se deschide într-o filă nouă)</span3>',
  'To the front page': 'La pagina principală',
  'Try again': 'Încearcă din nou',
  'The front page': 'Pagina principală',
  'There is no page here': 'Aici nu este nicio pagină',
  'Page not found': 'Pagina nu există',
  'Your ledger is out of reach': 'Registrul tău nu răspunde',
  Unavailable: 'Indisponibil',
  'Something went wrong': 'Ceva nu a mers',
} as const satisfies Readonly<Record<string, string>>

export type Text = keyof typeof RO
