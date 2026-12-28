# ADR-021 — The website in Romanian, with the English text as the key

**Status:** Accepted (28 Dec 2026)
**Context owners:** Alexandru Adam

## Context

The phone app speaks Romanian and English. The website spoke only English, although it holds shares
of the Bucharest exchange and most of its likely members read Romanian first. The council review of
27 December 2026 named it as a gap. The website had about 1,550 texts, spread over its pages, its
components and the answers of its server, and the CMS adds its own.

## Decision

- Write each text in the code in English and mark it with `t`, `rich`, `counted` or `phrase`
  (`apps/web/app/i18n/text.ts`). The English text is the key of its translation in
  `app/i18n/ro/index.ts`. A text without a translation does not compile.
- Choose the language in this order: `?lang=` in the address, the `__Host-lang` cookie, the
  browser's `Accept-Language`, then English. An address with `?lang=` sets the
  cookie and, except on a page that search engines list, leads to the same address without it.
- Change the language with a link that loads the page again. A page keeps the language it arrived
  in.
- Load the Romanian texts only for a page in Romanian. An English page does not download them.
- Keep the CMS, the assistant server, `/api/mobile`, the emails and the public files in English.
  The website translates what the CMS answers, as whole sentences, from `app/i18n/ro/answers.ts`.
- Translate the starter checklists, the starter methodology and the sample portfolio when they are
  read. A text that a member changed stays as they wrote it.
- Keep the privacy notice and the terms in English, and say so on a page in Romanian.

## Why

**A translation library** (i18next, Lingui, FormatJS) brings keys, plural rules and tools for many
languages. It lost because there are two languages, the whole need is about 150 lines, and a named
key would hide the sentence from whoever reads the page's code.

**Named keys**, as in the phone app, survive a rewording. They lost because the code already held
every sentence. Here a reworded text fails to compile until someone looks at its translation, which
is the wanted effect.

**An address for each language** (`/ro/holdings`) would suit a public site. It lost because all but
four pages are behind a sign-in, and every link and redirect would have to carry the language. The
two public pages worth finding have a second address with `?lang=ro`, named in the sitemap and in
their `hreflang` links.

**Translated answers in the CMS** would need the language sent with each request, and would change
the texts that the phone app and the tests recognise.

## Consequences

- A change of any text on the website needs its Romanian version in the same pull request.
- The compiler cannot check the answers of the CMS. `test/i18n.test.ts` fails when one of them no
  longer exists there word for word. A new answer that nobody translated appears in English.
- Someone who opens a starter checklist in Romanian and saves it stores it in Romanian.
- The language belongs to the browser and not to the membership, so emails stay in English until a
  language is stored with the member.
- The privacy notice names the new cookie. It holds the choice of language and nothing about the
  visitor.
- Translating the legal pages needs a decision on which version prevails.
- The pictures on the front page still show the English site.
