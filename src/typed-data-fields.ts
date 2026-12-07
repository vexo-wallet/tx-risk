/**
 * Reading the declared fields of a typed-data request — shared by the view
 * (typed-data-view) and the marketplace-order summary
 * (typed-data-order). A key the types do not declare is not signed, so it
 * is never read.
 */

import { ethers } from 'ethers'
import type { TypedDataRequest } from './typed-data.js'

/** The last second a Date can hold (±8.64e15 ms). */
export const LAST_DATE_SECOND = 8_640_000_000_000n

/** Unix seconds (at most LAST_DATE_SECOND) as "YYYY-MM-DD HH:MM". */
export function utcText(seconds: string): string {
  return new Date(Number(seconds) * 1000).toISOString().replace('T', ' ').slice(0, 16)
}

/**
 * Base units in their own units, thousands grouped, a whole amount without ".0" ("2,000,000,000,000"; "0.005") — the
 * one wording of an amount for the risk panel and the order lines ("1,000 USDC" never above "1000 USDC").
 */
export function groupedUnits(units: bigint, decimals: number): string {
  const [whole = '0', fraction] = ethers.formatUnits(units, decimals).split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return fraction === undefined || fraction === '0' ? grouped : `${grouped}.${fraction}`
}

/** A declared field of a type, and its value in the message. */
export type Declared = Readonly<{ type: string; value: unknown }>

export function declared(t: TypedDataRequest, typeName: string, record: unknown, name: string): Declared | null {
  const field = t.types[typeName]?.find((f) => f.name === name)
  if (field === undefined || !isRecord(record)) return null
  return { type: field.type, value: record[name] }
}

export function isUint(d: Declared): d is Readonly<{ type: string; value: ethers.BigNumberish }> {
  return /^uint\d*$/.test(d.type) && isNumeric(d.value)
}

/** A uint field's value in decimal; null when the field is missing or not a uint. */
export function uintText(d: Declared | null): string | null {
  return d !== null && isUint(d) ? ethers.getBigInt(d.value).toString() : null
}

export function isNumeric(v: unknown): v is ethers.BigNumberish {
  return typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint'
}

export function isRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
