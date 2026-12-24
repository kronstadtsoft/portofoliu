const MAX_CHECKLIST_TEMPLATE_ITEMS = 20

const MAX_RESEARCH_CHECKLIST_ITEMS = 30

/** Entries in the running log of one research note. */
const MAX_RESEARCH_UPDATES = 100

interface ChecklistTemplateItem {
  readonly key: string
  readonly label: string
}

interface ChecklistTemplateSeed {
  readonly name: string
  readonly description: string
  readonly items: readonly ChecklistTemplateItem[]
}

const QUALITY_COMPOUNDER: ChecklistTemplateSeed = {
  name: 'Quality compounder',
  description:
    'What a business has to demonstrate before it is worth owning at any price. Tick what it ' +
    'shows, and put the evidence in the note.',
  items: [
    { key: 'durableMoat', label: 'Durable moat' },
    { key: 'highRoic', label: 'High ROIC' },
    { key: 'balanceSheetStrength', label: 'Balance sheet strength' },
    { key: 'honestAbleManagement', label: 'Honest, able management' },
    { key: 'predictableEarnings', label: 'Predictable earnings' },
    { key: 'pricingPower', label: 'Pricing power' },
    { key: 'reinvestmentRunway', label: 'Reinvestment runway' },
    { key: 'insiderAlignment', label: 'Insider alignment' },
  ],
}

const DOWNSIDE_FIRST: ChecklistTemplateSeed = {
  name: 'Downside-first',
  description:
    'The same reading, from the other end: what has to go wrong, and whether the position ' +
    'survives it.',
  items: [
    { key: 'survivableBalanceSheet', label: 'Survivable balance sheet' },
    { key: 'earningsPredictability', label: 'Earnings predictability' },
    { key: 'losePathClarity', label: 'What must go wrong to lose 50%?' },
    { key: 'forcedSeller', label: 'Is a forced seller present?' },
    { key: 'insiderAlignment', label: 'Insider alignment' },
    { key: 'exitPath', label: 'Exit or catalyst path' },
  ],
}

const STARTER_CHECKLIST_TEMPLATES: readonly ChecklistTemplateSeed[] = [
  QUALITY_COMPOUNDER,
  DOWNSIDE_FIRST,
]

export type { ChecklistTemplateItem, ChecklistTemplateSeed }
export {
  MAX_CHECKLIST_TEMPLATE_ITEMS,
  MAX_RESEARCH_CHECKLIST_ITEMS,
  MAX_RESEARCH_UPDATES,
  STARTER_CHECKLIST_TEMPLATES,
}
