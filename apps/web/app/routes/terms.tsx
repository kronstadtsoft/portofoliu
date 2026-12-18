import {
  CONTROLLER_NAME,
  CONTROLLER_TRADE_REGISTER,
  LegalPage,
  LegalProse,
  LegalSection,
  LegalTerm,
} from '../components/legal'
import { AccentLink } from '../components/ui'
import { publicPageMeta } from '../lib/seo'

export function meta() {
  return publicPageMeta({
    path: '/terms',
    title: 'Terms — Portofoliu',
    description: 'The terms on which Portofoliu is offered: short, and free.',
  })
}

export default function Terms() {
  return (
    <LegalPage title="Terms">
      <LegalProse>
        Portofoliu is a private instrument for keeping financial records, operated by{' '}
        <LegalTerm>{CONTROLLER_NAME}</LegalTerm> (Trade Register no. {CONTROLLER_TRADE_REGISTER},
        CUI 42485149, registered office Str. Graurului nr. 17, bl. C7, et. 5, ap. 47, Municipiul
        Brașov, Județul Brașov, Romania) and run day to day by one person. It is free to use, it is
        not a product, and nothing about it is for sale. These terms are short because the
        arrangement is simple; read them once.
      </LegalProse>

      <LegalSection title="Nothing here is advice">
        <LegalProse>
          Nothing in Portofoliu is financial advice — it is a record. The figures on your dashboard
          are your own entries, valued against public prices; the research notes are records of
          reasoning, yours or nobody’s. Nothing the instrument computes, flags, stores, or displays
          is a recommendation to buy, sell, hold, or do anything else, and no decision should rest
          on it without checking the numbers somewhere that answers for them.
        </LegalProse>
      </LegalSection>

      <LegalSection title="The figures may be wrong">
        <LegalProse>
          Prices and exchange rates come from public sources and arrive on a schedule. They can be
          stale, missing, or simply wrong at the source. The instrument’s habit is to say so — a
          figure that no refresh has confirmed is flagged stale, and a holding that cannot be valued
          says so rather than pretending — but a flag is not a guarantee, and the absence of one is
          not either. Verify before you act.
        </LegalProse>
      </LegalSection>

      <LegalSection title="The door, and the keys">
        <LegalProse>
          Anyone 18 or older may join to keep their own records. Registration may close for a while
          when the number of members reaches what the service can carry; the signup page says so
          when it does. A membership used against the service or against other people may be
          suspended, and a suspended membership is deleted twelve months later. Whatever happens,
          your data remains yours: deleting your membership and everything in it is a button in
          Settings, and so is a copy of it, as the{' '}
          <AccentLink to="/privacy">privacy notice</AccentLink> sets out.
        </LegalProse>
        <LegalProse>
          Keep your password to yourself and your entries your own. One membership holds one
          person’s records. Test the isolation between ledgers only with memberships you hold
          yourself, as the security policy in the source repository sets out, and never reach for
          another member’s data.
        </LegalProse>
      </LegalSection>

      <LegalSection title="A service of one">
        <LegalProse>
          One person runs this, without a team behind it. So, plainly: there is no promised uptime,
          no service level, and no guarantee the instrument will exist in its present form tomorrow.
          Backups are kept with care and restores are practised, but records you cannot afford to
          lose should not live only here. If Portofoliu ever shuts, members will be told with enough
          notice to download a full copy of their own records from Settings, or to ask for one by
          the route the <AccentLink to="/privacy">privacy notice</AccentLink> sets out.
        </LegalProse>
      </LegalSection>

      <LegalSection title="Changes">
        <LegalProse>
          If these terms change in substance, the date at the top changes with it and members are
          told by email.
        </LegalProse>
      </LegalSection>
    </LegalPage>
  )
}
