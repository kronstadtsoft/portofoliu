import type { APIRequestContext, Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

const WIDTHS = [390, 768, 1280] as const

const ROUTES = ['/holdings', '/holdings?group=category', '/'] as const

const TOLERANCE_PX = 1

interface Column {
  readonly table: string
  readonly header: string
  readonly spread: number
  readonly spill: number
  readonly overflow: number
}

/**
 * For every right-aligned column of every ledger, the spread of the right edges of its text
 * lines (figures, sub-lines, totals and the header), how far any line spills past its cell, and
 * how far the table runs past its card. Text ranges, not cells: a figure overflowing a cell that
 * itself lines up is exactly the defect this guards against.
 */
async function measure(page: Page): Promise<readonly Column[]> {
  return await page.evaluate(() => {
    const shown = (element: Element): boolean => {
      const style = getComputedStyle(element)
      return (
        element.getClientRects().length > 0 &&
        style.visibility !== 'hidden' &&
        style.opacity !== '0' &&
        element.closest('.sr-only') === null
      )
    }
    const lineEdges = (cell: Element): number[] => {
      const rects: DOMRect[] = []
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const parent = node.parentElement
        if ((node.textContent ?? '').trim() === '' || parent === null || !shown(parent)) {
          continue
        }
        const range = document.createRange()
        range.selectNodeContents(node)
        rects.push(...[...range.getClientRects()].filter((rect) => rect.width > 0))
      }
      rects.sort((left, right) => left.top - right.top)
      const lines: { top: number; bottom: number; right: number }[] = []
      for (const rect of rects) {
        const middle = (rect.top + rect.bottom) / 2
        const line = lines.find((entry) => middle > entry.top && middle < entry.bottom)
        if (line === undefined) {
          lines.push({ top: rect.top, bottom: rect.bottom, right: rect.right })
        } else {
          line.right = Math.max(line.right, rect.right)
          line.top = Math.min(line.top, rect.top)
          line.bottom = Math.max(line.bottom, rect.bottom)
        }
      }
      return lines.map((line) => line.right)
    }
    const columns: Column[] = []
    for (const table of document.querySelectorAll('main table')) {
      if (!shown(table)) {
        continue
      }
      const holder = table.parentElement
      const overflow = holder === null ? 0 : holder.scrollWidth - holder.clientWidth
      const headers = [...table.querySelectorAll('thead th')].filter(
        (th) => shown(th) && getComputedStyle(th).textAlign === 'right',
      )
      for (const th of headers) {
        const edge = th.getBoundingClientRect().right
        const edges = lineEdges(th)
        let spill = 0
        for (const td of table.querySelectorAll('tbody td')) {
          const box = td.getBoundingClientRect()
          if (!shown(td) || Math.abs(box.right - edge) > 2) {
            continue
          }
          const inner = box.right - Number.parseFloat(getComputedStyle(td).paddingRight)
          for (const right of lineEdges(td)) {
            edges.push(right)
            spill = Math.max(spill, right - inner)
          }
        }
        columns.push({
          table: table.getAttribute('aria-label') ?? '',
          header: (th.textContent ?? '').trim(),
          spread: Math.max(...edges) - Math.min(...edges),
          spill,
          overflow,
        })
      }
    }
    return columns
  })
}

interface World {
  readonly owner: APIRequestContext
  readonly tenant: Tenant
  readonly page: Page
}

let built: World | undefined

const world = (): World => {
  if (built === undefined) {
    throw new Error('the alignment tenant was never created')
  }
  return built
}

test.describe('ledger figures keep one right edge per column', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    const owner = await ownerContext(playwright)
    const tenant = await createTenant(playwright, owner, 'alignment', String(Date.now()))
    const broker = await createDoc(tenant.api, 'accounts', {
      name: `${tenant.marker} Individual Margin Account (USD base, long-term core)`,
      type: 'broker',
      currency: 'EUR',
    })
    const holdings = [
      { name: 'large private holding', kind: 'fund', amount: 123_456_789.12, cost: 100_000_000 },
      { name: 'small fund', kind: 'etf', amount: 300.5, cost: 310 },
      { name: 'cash', kind: 'cash', amount: 12_400, cost: null },
      { name: 'mortgage', kind: 'liability', amount: 96_500, cost: null },
    ] as const
    for (const holding of holdings) {
      await createDoc(tenant.api, 'holdings', {
        name: `${tenant.marker} ${holding.name}`,
        account: broker,
        kind: holding.kind,
        valuation: 'manual',
        quantity: 1,
        manualValue: { amount: holding.amount, currency: 'EUR' },
        ...(holding.cost === null ? {} : { costBasis: { amount: holding.cost, currency: 'EUR' } }),
      })
    }
    built = { owner, tenant, page: await tenantPage(browser, tenant) }
  })

  test.afterAll(async () => {
    if (built === undefined) {
      return
    }
    await built.page.context().close()
    await destroyTenant(built.owner, built.tenant)
    await built.owner.dispose()
  })

  for (const width of WIDTHS) {
    test(`at ${width}px`, async () => {
      const { page } = world()
      await page.setViewportSize({ width, height: 900 })
      for (const route of ROUTES) {
        await page.goto(route)
        const columns = await measure(page)
        expect(columns.length, `no right-aligned column on ${route}`).toBeGreaterThan(0)
        for (const column of columns) {
          const where = `${route} · ${column.table} · ${column.header}`
          expect(column.spread, `${where}: right edges spread`).toBeLessThanOrEqual(TOLERANCE_PX)
          expect(column.spill, `${where}: a line spills past its cell`).toBeLessThanOrEqual(0.5)
          expect(column.overflow, `${where}: the table runs past its card`).toBeLessThanOrEqual(0)
        }
      }
    })
  }
})
