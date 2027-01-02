import {
  CONTROLLER_NAME,
  CONTROLLER_TRADE_REGISTER,
  LegalList,
  LegalPage,
  LegalProse,
  LegalSection,
  LegalTerm,
} from '../components/legal'
import { AccentLink, Notice } from '../components/ui'
import { publicPageMeta } from '../lib/seo'

const PRIVACY_EMAIL = 'privacy@portofoliu.app'

function PrivacyEmail() {
  return <AccentLink href={`mailto:${PRIVACY_EMAIL}`}>{PRIVACY_EMAIL}</AccentLink>
}

export function meta() {
  return publicPageMeta({
    path: '/privacy',
    title: 'Privacy — Portofoliu',
    description: 'What Portofoliu holds about you, why, where, and for how long.',
  })
}

export default function Privacy() {
  return (
    <LegalPage title="Privacy">
      <LegalProse>
        Portofoliu is a private instrument for keeping one’s own financial records, operated by{' '}
        {CONTROLLER_NAME} and run day to day by one person. This notice says exactly what it holds
        about you, why, where, and for how long. It is short because the honest answer is short:
        there is no advertising here, no analytics, no trackers, and nothing is sold — least of all
        data.
      </LegalProse>

      <LegalSection title="Who is responsible">
        <LegalProse>
          <LegalTerm>{CONTROLLER_NAME}</LegalTerm>, a Romanian company with its registered office at
          Str. Graurului nr. 17, bl. C7, et. 5, ap. 47, Municipiul Brașov, Județul Brașov, Romania,
          registered with the Trade Register under no. {CONTROLLER_TRADE_REGISTER}, fiscal code
          (CUI) 42485149, operates Portofoliu and is the controller of the data described here. For
          anything in this notice — a question, a correction, a copy of your data, or its deletion —
          write to <PrivacyEmail />. You will get an answer, from a person, within a month at the
          outside.
        </LegalProse>
      </LegalSection>

      <LegalSection title="What is held">
        <LegalProse>
          <LegalTerm>Your membership.</LegalTerm> Your email address, a name if you chose to give
          one, and a one-way hash of your password — the password itself is never stored and cannot
          be recovered from what is. Alongside those: whether your address was confirmed and when
          the last link was sent to it, your membership’s status (active or suspended, and when a
          suspension began), the sessions you have open and when each expires, the short-lived
          tokens behind the confirmation and reset links, and your API keys — those you create in
          Settings and the one each connected application receives — each with its label, its scope,
          the first characters of the key and a one-way hash of it, when it was last used, and a
          count of its operations for each day it was used, which stays with the ledger after the
          key is removed. If you have connected an application — an AI assistant, through the
          connection server — then the permission you granted is held too: which application, what
          you allowed it to do, and the key it uses, kept encrypted. If you choose to sign in with
          Apple or Google, we store the opaque identifier your provider gives us alongside your
          verified email address so future sign-ins find your ledger — and, for Sign in with Apple,
          an encrypted revocation token used solely to revoke Apple access if you delete your
          membership. If you make a calendar link, we keep a one-way hash of it and the day it was
          made; whoever holds the link, such as the calendar service you give it to, can read the
          titles, days and types of your calendar entries until you replace it or turn it off. If
          you set up two-step sign-in, we keep the key your authenticator app shares with us,
          encrypted, one-way hashes of your recovery codes, and when it was turned on, until you
          turn it off. A setup you did not finish keeps only the encrypted key, until you start
          again.
        </LegalProse>
        <LegalProse>
          <LegalTerm>Your ledger.</LegalTerm> Everything you enter is held so it can be shown back
          to you: accounts and the institutions behind them, holdings and their quantities, cost
          bases, hand-entered valuations, the purchases, sales, income and fees you record, research
          notes and theses, the written methodology you keep, the checklist templates you write,
          tags, calendar entries, free-text notes, any documents you upload, and the price alerts
          and buy zones you set — together with the record of which alerts fired and when. Holdings,
          research notes and the methodology keep their earlier versions as history. Your settings
          are held too: the base currency you value in, the time zone you read dates in, the
          thresholds at which a figure is called stale, and the other preferences you set. Once a
          day the system computes and stores your net-worth figure, so the chart has a past. If you
          ask for a summary by email, the day of the last one is kept beside your membership number,
          so that none goes twice, until you stop it or leave.
        </LegalProse>
        <LegalProse>
          <LegalTerm>Nothing else you would call tracking.</LegalTerm> There is no analytics script,
          no advertising identifier, no fingerprinting, and no payment data, because nothing is paid
          for. Cloudflare, as the host, handles the raw traffic the way any host does — including
          the network addresses requests arrive from — and its rate limiter counts requests briefly
          to slow password guessing; none of that is kept by Portofoliu.
        </LegalProse>
        <LegalProse>
          <LegalTerm>One thing that is kept, and is worth naming.</LegalTerm> The service writes an
          operational log — the lines the service writes when something notable happens, and every
          error in full — so that a fault can be diagnosed at all. A line in it can carry a web
          address, a membership’s internal number, or whatever text a failure itself carried. It is
          read only when something has gone wrong, it is held by Cloudflare’s logging service, and
          it is discarded after seven days. That is the whole of it: no profile is built from it and
          nothing is derived from it.
        </LegalProse>
      </LegalSection>

      <LegalSection title="Cookies">
        <LegalProse>
          Three as standard, all set by Portofoliu, all essential, which is why there is no cookie
          banner. One session cookie keeps you signed in and is pinned to this hostname alone. Two
          short-lived cookies carry a token from an emailed link to the form it opens — one for
          choosing your first password, one for resetting it — each working once and cleared the
          moment it is used. If you choose Sign in with Apple or Sign in with Google on the web, a
          fourth short-lived cookie carries a random anti-forgery token during the redirect and is
          cleared immediately on return. If you use two-step sign-in, one more short-lived cookie
          remembers, encrypted and for at most ten minutes, that you passed the first step. If you
          choose to hide amounts, one more cookie remembers that choice on this browser for a year;
          it holds the choice and nothing about you. If you open the sample portfolio before signing
          up, one more cookie remembers that until you leave it or close the browser, and it holds
          nothing about you either. If you choose a language, one more cookie remembers it on this
          browser for a year, and nothing else. If you choose light or dark colours, one more cookie
          remembers that in the same way. None follows you anywhere. The three forms that cause an
          email to be sent — signing up, asking for a new sign-up link, and asking for a
          password-reset link — also carry a Cloudflare Turnstile check, the quiet box that tells
          people from robots, and so does the sign-in form once one address has been tried several
          times in a minute. That count is kept for a minute against a keyed hash of the address,
          not the address itself. Cloudflare inspects the browser, and is told the address the
          request came from, for that purpose alone; the check issues a one-time token to the form
          and sets no cookie of its own.
        </LegalProse>
      </LegalSection>

      <LegalSection title="Why, and on what legal footing">
        <LegalList>
          <li>
            <LegalTerm>To run your ledger</LegalTerm> — your membership details and everything you
            enter are processed because that is the service you asked the company to provide when
            you signed up: a ledger cannot be kept without keeping it. Legal basis: performance of a
            contract, Art. 6(1)(b) GDPR. The same basis covers the emails the service cannot work
            without: the link that sets your first password, the password-reset link, and the mail
            telling you a price alert you set for yourself has fired. It also covers two emails that
            are off until you switch them on, and that stop when you switch them off: one when a
            category of what you own is too far from the target you set, and a weekly or monthly
            summary. The summary carries your net worth, what changed it, the names and amounts of
            the holdings that moved the most, the names of holdings it had to leave out, and, in the
            weekly one, the titles and days of your next calendar entries.
          </li>
          <li>
            <LegalTerm>To act on abuse</LegalTerm> — a membership used against the service or
            against other people can be suspended by the person who runs it. So that they know who
            holds a membership, they are emailed your address and name, once, when you set your
            password. A suspended membership is kept, unusable, for twelve months so that the
            decision holds, and is then deleted. Legal basis: legitimate interest, Art. 6(1)(f) —
            the company’s interest in knowing who uses a service it answers for, and in keeping it
            usable and safe for everyone else on it.
          </li>
          <li>
            <LegalTerm>To keep it safe, and working</LegalTerm> — session records, sign-in limits,
            rate limits, the bot check on the public forms, the seven-day operational log, and
            backups. Legal basis: legitimate interest — the company must keep the records it holds
            secure and be able to repair the service that holds them, and this is the least data
            that does it.
          </li>
        </LegalList>
        <LegalProse>
          Nothing here rests on consent, so there is no consent to manage or withdraw. There is no
          profiling and no automated decision-making: anyone 18 or older may join, the only check is
          that the address can receive the link, and a suspension is decided by a person. Membership
          is for adults only; do not sign up if you are under 18. And none of this is data you are
          obliged to provide: without an email address and a password there is simply no membership
          to hold.
        </LegalProse>
      </LegalSection>

      <LegalSection title="Who else touches it">
        <LegalProse>
          <LegalTerm>Cloudflare</LegalTerm> hosts everything — the application (Workers), the
          database (D1), the document store (R2), the store that remembers which applications you
          have connected (Workers KV) — sends the service’s email (Cloudflare Email Service), holds
          the operational log (Workers Logs), and runs the bot check on the public forms
          (Turnstile). It is a processor acting under{' '}
          <AccentLink href="https://www.cloudflare.com/cloudflare-customer-dpa/">
            Cloudflare’s data processing addendum
          </AccentLink>
          .
        </LegalProse>
        <LegalProse>
          <LegalTerm>Apple and Google (only if you choose them).</LegalTerm> If you tap Sign in with
          Apple or Continue with Google, that provider authenticates you and shares your verified
          email address and account identifier with Portofoliu so we can open your ledger. Signing
          in this way sends nothing from your ledger to Apple or Google, and if you sign in with
          email and password neither provider is contacted at all.
        </LegalProse>
        <LegalProse>
          <LegalTerm>Price providers</LegalTerm> — Yahoo Finance, CNBC, the Bucharest Stock
          Exchange, a gold-price service, and two exchange-rate services — receive only symbols and
          currency codes, so that public prices can be fetched. If you use “Find a share or fund”,
          Yahoo Finance also receives the words you type there. If you press “Find symbols by ISIN”
          in an import, it receives the ISIN codes of the rows without a symbol, and nothing else
          from the list. These requests are made by the server — when you search or press that
          button, when you check an import, on a schedule, when you save a holding or research note
          that carries a symbol, and when you press Refresh prices — never by your browser, and they
          carry no membership, no name, and no way to tell whose holding a symbol prices.
        </LegalProse>
        <LegalProse>
          <LegalTerm>An application you connect yourself.</LegalTerm> If you connect an AI assistant
          to your membership, it can read your ledger, and if you granted it that, write to it —
          because you told it to. It acts for you, on your instruction, not for us: what it may
          touch is exactly what you approved, it is confined to your own ledger like anything else,
          and whatever you ask it to read passes to whoever makes it. You can see the connection in
          Settings and end it there at any moment; nothing connects on its own, and nothing is
          connected unless you did it.
        </LegalProse>
        <LegalProse>
          <LegalTerm>A calendar service you give your link to.</LegalTerm> If you make a calendar
          link and add it to Apple, Google, Outlook or another calendar, that service reads the
          titles, days and types of your calendar entries, and handles them under its own terms. It
          receives no notes, holdings or amounts. Replace the link or turn it off in Settings to
          stop it; what the service already read is for it to remove.
        </LegalProse>
        <LegalProse>
          <LegalTerm>No one else.</LegalTerm> No partners, no affiliates, no advertisers — there are
          none. Every member’s ledger is invisible to every other member through the application: it
          gives no one, the administrator included, a view into records that are not their own.
        </LegalProse>
        <LegalProse>
          Behind the application that is not the whole truth, and the whole truth is this: the
          person who administers the system can reach every record held here — through the admin
          panel, through the API, and in the database itself — as can any machine identity issued
          for maintenance. That access exists to run and repair the service, and for nothing else.
        </LegalProse>
      </LegalSection>

      <LegalSection title="Where it lives">
        <div className="mt-3">
          <Notice>
            Your records are stored in the European Union. The database, the document store and the
            nightly backups all sit under Cloudflare’s EU jurisdiction, which guarantees that they
            are stored and processed within it.
          </Notice>
        </div>
        <LegalProse>
          Four things are not confined to the EU, and saying so is the point of this section. The
          application code answering a request runs on whichever of Cloudflare’s servers is nearest
          you. The bot check on the public forms runs on Cloudflare’s global network. Email travels
          the way email does. And if you connect an application to your membership, the connection
          itself — the permission you gave and the key it carries, not your records — is kept in a
          store Cloudflare replicates worldwide, because that store cannot be confined to one
          region. Cloudflare handles all of it as a processor under its data processing addendum.
          The records themselves stay in the EU.
        </LegalProse>
        <LegalProse>
          Where that means personal data is processed outside the EU, the transfer rests on the
          Standard Contractual Clauses incorporated into that addendum, and — for the United States
          — on Cloudflare’s certification under the EU–U.S. Data Privacy Framework. Write to{' '}
          <PrivacyEmail /> for a copy of those terms.
        </LegalProse>
      </LegalSection>

      <LegalSection title="How long">
        <LegalList>
          <li>
            <LegalTerm>While your membership exists</LegalTerm>, everything above is kept — that is
            what a ledger is for. Three things go sooner, all in your favour: an alert you have
            acknowledged is cleared after ninety days, the operational log after seven, and the
            passes a connected application uses to prove itself — which are not the connection —
            expire in an hour and are renewed for as long as the connection lasts.
          </li>
          <li>
            <LegalTerm>
              A connection lasts until you end it, and never more than ninety days from when you
              approved it; after that the application must ask you again.
            </LegalTerm>{' '}
            Removing its key in Settings stops it at once, and so does ending it from the
            application’s side. Resetting your password ends every key and every connection.
            Deleting your membership revokes every key at once and erases the connection records
            with the ledger; if that erasure cannot reach the connection store at that moment, the
            records lapse on their own within ninety days, and the revoked keys stay revoked
            throughout.
          </li>
          <li>
            <LegalTerm>You can delete your membership yourself</LegalTerm>, from Settings, without
            asking anyone. When you do, its records and its uploaded documents go with it, version
            history included. Copies persist in backups — the database’s point-in-time recovery
            window of 30 days, and the nightly database dumps, encrypted at rest in Cloudflare’s EU
            object store, which age out on a schedule that in normal running keeps none beyond about
            twelve months. Nothing reads a backup except a disaster recovery, and if one is ever
            restored, every membership deleted since that backup was taken is deleted again. That
            works from a list of deleted membership numbers, with no name or address, kept beside
            the backups for as long as a backup that predates the deletion exists.
          </li>
          <li>
            <LegalTerm>A membership nobody finished setting up</LegalTerm> — an address that was
            signed up but never used its link — is deleted seven days after the signup.
          </li>
          <li>
            <LegalTerm>A suspended membership</LegalTerm> is deleted twelve months after the
            suspension, or sooner if you ask at <PrivacyEmail />. Both deletions are the same
            erasure as deleting your own membership.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Your rights">
        <LegalProse>
          You can ask, at <PrivacyEmail />, for any of the following, and the answer arrives within
          a month:
        </LegalProse>
        <LegalList>
          <li>
            <LegalTerm>a copy</LegalTerm> of everything held about you (access) — which you can also
            take yourself: <LegalTerm>Download my data</LegalTerm> in Settings gives you every
            record and every document at once;
          </li>
          <li>
            <LegalTerm>correction</LegalTerm> of anything wrong (rectification) — though nearly
            everything here you can already correct yourself, because you entered it;
          </li>
          <li>
            <LegalTerm>deletion</LegalTerm> of your membership and everything in it (erasure) —
            which you do not have to ask for either: it is a button in Settings;
          </li>
          <li>
            <LegalTerm>your data in a portable form</LegalTerm> — a structured, machine-readable
            export of your own records (portability). The same download is that export: your records
            as JSON, and your documents as you uploaded them;
          </li>
          <li>
            <LegalTerm>restriction of, or objection to</LegalTerm>, the processing described above
            where it rests on legitimate interest.
          </li>
        </LegalList>
        <LegalProse>
          If you believe your data has been mishandled, you also have the right to complain to the
          Romanian supervisory authority, <LegalTerm>ANSPDCP</LegalTerm> (Autoritatea Națională de
          Supraveghere a Prelucrării Datelor cu Caracter Personal), at{' '}
          <AccentLink href="https://www.dataprotection.ro">dataprotection.ro</AccentLink>. Writing
          to <PrivacyEmail /> first is likely to be faster, but it is your right either way.
        </LegalProse>
      </LegalSection>

      <LegalSection title="Changes">
        <LegalProse>
          If this notice changes in substance, the date at the top changes with it and members are
          told by email. It will not change often; the service does not change what it collects
          lightly.
        </LegalProse>
      </LegalSection>
    </LegalPage>
  )
}
