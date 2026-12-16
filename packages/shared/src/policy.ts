import { HEADING_PREFIXES, type LexicalDoc, lexicalFromText, PARAGRAPH_BREAK } from './lexical'

export const POLICY_STATUSES = ['draft', 'current', 'archived'] as const

export type PolicyStatus = (typeof POLICY_STATUSES)[number]

export const POLICY_STATUS_LABELS: Record<PolicyStatus, string> = {
  draft: 'Draft',
  current: 'Current',
  archived: 'Archived',
}

export const POLICY_TITLE = 'Investment methodology'

export interface PolicySection {
  readonly heading: string
  readonly placeholder: string
}

export const POLICY_SECTIONS: readonly PolicySection[] = [
  {
    heading: 'Purpose',
    placeholder:
      'What this document is for, and what you promise to do with it. Write the sentence you ' +
      'would want to read back to yourself in a panic.',
  },
  {
    heading: 'Principles',
    placeholder:
      'The handful of beliefs every decision has to answer to. Few enough to remember without ' +
      'looking.',
  },
  {
    heading: 'Circle of competence',
    placeholder:
      'The businesses you understand well enough to value, and the ones you have decided to ' +
      'leave alone. Name both.',
  },
  {
    heading: 'Valuation rules',
    placeholder:
      'How you arrive at a number: which method for which kind of business, which assumptions ' +
      'you refuse to make, and what margin of safety you require.',
  },
  {
    heading: 'Position sizing',
    placeholder:
      'How much of the portfolio one idea may take, what raises that ceiling and what lowers ' +
      'it, and the size you never exceed whatever the conviction.',
  },
  {
    heading: 'Sell rules',
    placeholder:
      'What makes you sell: thesis broken, price beyond value, a better use of the money. ' +
      'Decide it now, not while the position is moving.',
  },
  {
    heading: 'Review cadence',
    placeholder:
      'How often you reread this document and the notes behind each position, and what you do ' +
      'when the record and the practice disagree.',
  },
]

export function policySkeletonText(): string {
  return POLICY_SECTIONS.map(
    (section) => `${HEADING_PREFIXES.h2}${section.heading}${PARAGRAPH_BREAK}${section.placeholder}`,
  ).join(PARAGRAPH_BREAK)
}

export function policySkeletonDoc(): LexicalDoc {
  return lexicalFromText(policySkeletonText())
}
