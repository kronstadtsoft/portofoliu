<!--
  GENERATED FILE — DO NOT EDIT HERE.
  Source: kronstadtsoft/rules · rules/kfi-secrets.md · rule set v3.6.2
  Change the source there and run: bun run scripts/apply.ts --target <this repo>
  A local edit fails the drift check in CI and is reverted by the next sync.
-->

# Procedura pentru secrete detectate

**În vigoare din 10 decembrie 2026.**

Scanarea de secrete rulează pe trei niveluri cu MongoDB Kingfisher:

1. **Local (`pre-push`)** — blochează commit-urile cu secrete înainte să părăsească stația de lucru.
2. **În PR (`secret-scan`)** — verificare obligatorie pe ramura implicită a tuturor depozitelor private.
3. **Nocturn pe toată organizația** — scanează întregul istoric al tuturor depozitelor, cu validare live și alertare în monitor.

## Regula de bază: un secret împins este compromis

Orice secret real care a ajuns pe serverele GitHub (inclusiv pe o ramură de lucru, într-un PR neîmbinat sau într-un commit corectat ulterior) **este considerat compromis**, chiar dacă ramura este ștearsă sau rescrisă prin `git push --force`. Obiectele Git rămân accesibile după SHA pe GitHub până la curățarea internă, iar runner-ele CI au clonat deja commit-ul.

## Ce faci când este găsit un secret real

Urmează pașii exact în această ordine:

1. **Rotește sau revocă imediat secretul la furnizor** (prioritate maximă dacă scanarea îl confirmă ca activ/live). Nu aștepta curățarea commit-urilor sau a PR-ului înainte de rotație.
2. **Verifică** că vechiul secret nu mai este acceptat de furnizor și actualizează noul secret doar în managerul de secrete (Keychain, GitHub Secrets, Cloudflare/server env).
3. **Elimină secretul din cod / istoric sau adaugă-l în baseline:**
   - **PR neîmbinat:** elimină secretul din commit-urile ramurii și împinge din nou, astfel încât `secret-scan` să devină verde.
   - **Istoric deja îmbinat pe `main` (cu tag-uri imutabile `v*`):** nu rescrie istoricul `main` dacă rupi tag-urile de versiune. După ce rotația este confirmată, adaugă doar **amprenta (fingerprint)** în baseline-ul organizației (`internal/qms/secret-scan/baseline-v2.yml`) printr-un PR, cu data rotației și motivul.
4. **Nu publica niciodată valoarea secretului** în mesaje de commit, comentarii PR, issue-uri Linear, Slack sau loguri. Menționează doar metadate: depozit, fișier, commit, regulă și stare.
5. **Nu ocoli verificările** cu `git push --no-verify` sau prin dezactivarea hook-ului local pentru a trece peste un secret detectat.

## Ce faci pentru un fals pozitiv

Dacă detectarea vizează un fixture de test, o cheie publică sau un exemplu sintetic:

1. Preferă înlocuirea cu o valoare evident sintetică (ex. `test-...` sau placeholder).
2. Dacă valoarea trebuie păstrată (de ex. format strict de test), adaugă un comentariu inline de ignorare sau o intrare cu amprenta (fingerprint) și un motiv clar în baseline, prin PR.
