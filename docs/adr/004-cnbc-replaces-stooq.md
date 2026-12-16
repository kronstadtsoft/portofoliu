# ADR-004 — CNBC replaces Stooq as the quote fallback

**Status:** Accepted (18 Oct 2026), interim until Stooq works with an API key
**Context owners:** Alexandru Adam (Kronstadt Family Invest S.R.L.)

## Context

Yahoo's chart endpoint is the primary quote source. A second source runs only for a symbol Yahoo
failed on. That second source was Stooq's CSV endpoint (`/q/l/?s=…&f=sd2t2ohlcv&h&e=csv`). It has
not given a price since August 2026.

Probes on 18 Oct 2026, from a throwaway Worker in Cloudflare's `OTP` colo and from a home network
in Romania:

- **stooq.com** does not answer from home: TCP to both addresses times out. From Cloudflare, `/`
  answers `200` with a SHA-256 proof-of-work page ("This site requires JavaScript to verify your
  browser"). Every `/q/…` path, including the CSV and API-key pages, holds the request past 8 s.
- **stooq.pl** answers from Cloudflare. `/q/l/` is `404` ("Wybrana lokalizacja nie istnieje").
  `/q/d/l/`, `/q/` and the `get_apikey` page all serve the same proof-of-work page.
- Since March 2026 Stooq requires an API key for downloads. The key comes from a page behind the
  same challenge (pandas-datareader issue #1012).

A request from a Worker can reach Stooq data only by solving a bot challenge in code. That
defeats a control the site put there on purpose, so this decision does not consider it.

The ledger holds US, London, XETRA, Amsterdam and Bucharest listings. FX has its own two-source
chain (Frankfurter, then ExchangeRate-API) and is not part of this decision. Bucharest has its
own fallback, the `bvb.ro` scrape.

## Decision

- Remove the Stooq source and the `stooq` price-source id. On 18 Oct 2026 production held no
  `prices` row with `source = 'stooq'`, so no stored data changes.
- Add `cnbc`: `quote.cnbc.com/quote-html-webservice/quote.htm` with `requestMethod=extended`.
  The chain is Yahoo, then gold-api for gold, then CNBC, then the BVB scrape for `.RO`.
- Offer CNBC only for the markets that answered in the probe: US, London, XETRA, Amsterdam,
  Paris, Brussels, Lisbon, Dublin, Milan, Madrid, Swiss, Stockholm, Helsinki, Oslo, Toronto and
  Sydney.

## Why

| Option | From a Worker | Key | Free limit | US | LSE | XETRA | BVB |
|---|---|---|---|---|---|---|---|
| Stooq | challenge or hang | yes, behind the challenge | not published | — | — | — | — |
| CNBC `quote.htm` | `200` JSON, 140–760 ms | no | not published | yes | yes | yes | no |
| Twelve Data | `200` JSON with the demo key | yes | 800 calls/day, 8/min | yes | paid plan | paid plan | no |
| EODHD | `200` JSON with the demo key | yes | 20 calls/day | yes | yes | yes | not checked |
| Google Finance | `200` HTML, about 1.1 MB | no | — | yes | yes | yes | yes |
| Yahoo `query2` host | `200` JSON | no | — | yes | yes | yes | yes |

- **CNBC** matched Yahoo exactly on price, currency and trade time for `AAPL`, `VOD.L`, `SAP.DE`
  and `ASML.AS`. It reports the currency of each instrument, so London `GBp`, `GBP` and `USD`
  listings come back correctly. It needs no secret in `prices` or `cms`.
- **Twelve Data** is an official API, but its free plan covers US equities only. London and
  XETRA need a paid plan.
- **EODHD** covers the markets, but 20 calls a day is less than one run during a Yahoo outage.
  The price run asks for about 21 symbols every 15 minutes.
- **Google Finance** is an HTML scrape of a 1 MB page, and Google's terms forbid automated
  access.
- **Yahoo's `query2` host** is the same provider. It fails when Yahoo fails, so it is not a
  fallback.

## Consequences

- CNBC's quote service is undocumented. The Versant terms of use permit personal,
  non-commercial use only. The Refinitiv data terms permit internal use only and forbid display
  on the Internet. Patrimoniu uses CNBC with this risk until a Stooq API key works.
- Volume stays small: one request for each symbol Yahoo failed on.
- CNBC does not cover Bucharest, Vienna, Warsaw, Copenhagen or Tokyo. For a `.RO` symbol the
  chain is Yahoo, then the BVB scrape. The other markets have Yahoo only.
- The privacy notice names CNBC in place of Stooq as a price provider. CNBC receives ticker
  symbols only, from the server, the same as Stooq did. The Art. 30 record in
  `docs/legal-copy.md` changes with it.
- Revisit when CNBC changes its response or starts to refuse Workers. The `price-fetch-log`
  shows that as `cnbc` `parse` or `http` attempts.
- Replace CNBC with Stooq when a Stooq API key returns prices from a Worker. The key goes in the
  `STOOQ_API_KEY` secret on `portfolio-prices` and `portfolio-cms`.
