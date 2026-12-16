import { expect, type Locator } from '@playwright/test'

const MONEY = /(?<![\d.,])([-\u2212]?[\d,]+(?:\.\d{2})?)\s*([A-Z]{3})$/

const PERCENT = /([-\u2212]?[\d,]+(?:\.\d+)?)\s*%$/

const INTEGER = /([-\u2212]?\d[\d,]*)/

export interface MoneyReading {
  readonly amount: number
  readonly currency: string
  readonly formatted: string
}

function toNumber(raw: string): number {
  return Number(raw.replaceAll(',', '').replace('\u2212', '-'))
}

function tidy(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim()
}

export async function readMoney(locator: Locator): Promise<MoneyReading> {
  const text = tidy(await locator.innerText())
  const match = MONEY.exec(text)
  expect(match, `expected a money figure in ${JSON.stringify(text)}`).not.toBeNull()
  const formatted = match?.[1] ?? ''
  return { amount: toNumber(formatted), currency: match?.[2] ?? '', formatted }
}

export async function readPercent(locator: Locator): Promise<number> {
  const text = tidy(await locator.innerText())
  const match = PERCENT.exec(text)
  expect(match, `expected a percentage in ${JSON.stringify(text)}`).not.toBeNull()
  return toNumber(match?.[1] ?? '')
}

export async function readInteger(locator: Locator): Promise<number> {
  const text = tidy(await locator.innerText())
  const match = INTEGER.exec(text)
  expect(match, `expected a whole number in ${JSON.stringify(text)}`).not.toBeNull()
  return toNumber(match?.[1] ?? '')
}

export function numbersIn(text: string, pattern: RegExp): readonly number[] {
  return [...text.matchAll(pattern)].map((match) => toNumber(match[1] ?? ''))
}

export function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0)
}
