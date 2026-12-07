/**
 * An EIP-712 request as the approval screens show it, built from the reading
 * the signer uses (readTypedData): the signed type's declared fields, in
 * declared order, and above them — for a token approval (Permit, Permit2) —
 * who may spend what, until when; for a marketplace order (Seaport), what
 * leaves the wallet and what comes back for it.
 *
 * Text a dApp chose cannot spoof the view: type and field names must be
 * identifiers (readTypedData refuses others), and string values, the domain
 * name and the type names are shown escaped — a newline could otherwise draw
 * a fake "spender:" line, and bidi or zero-width characters reorder or hide
 * what is read.
 */

import { ethers } from 'ethers'
import type { RiskRegistry } from './registry.js'
import { Err, Ok, type Result } from './result.js'
import { isUnlimitedAllowance } from './tx-decoder.js'
import { readTypedData, type TypedDataError, type TypedDataRequest } from './typed-data.js'
import { declared, isNumeric, isRecord, isUint, uintText, type Declared } from './typed-data-fields.js'
import { describeOrders, orderLines, type TypedDataOrder, type UsdPrices } from './typed-data-order.js'

export type TypedDataAllowance = Readonly<{
  /** The token contract; null when the domain names none. */
  token: string | null
  /** In the token's base units. */
  amount: string
  unlimited: boolean
  /** Permit2's allowance (PermitDetails): Unix seconds after which it lapses. Absent when the type declares none. */
  expiration?: string
}>

export type TypedDataApproval = Readonly<{
  /** permit: EIP-2612 or DAI-style, on the token itself. permit2: Uniswap's Permit2 (allowance or one-time transfer). */
  kind: 'permit' | 'permit2'
  spender: string
  allowances: readonly TypedDataAllowance[]
  /** Unix seconds after which the signature is void; null when it never is. */
  deadline: string | null
}>

/** EIP-3009 (USDC and kin): a signature that moves `value` from `from` to `to` once submitted between the two times. */
export type TypedDataAuthorization = Readonly<{
  /** The token contract (the domain's verifyingContract); null when the domain names none. */
  token: string | null
  from: string
  to: string
  /** Base units. */
  value: string
  validAfter: string
  validBefore: string
}>

export type TypedDataSummary = Readonly<{
  domainName: string | null
  /** The chain the signature is valid on; null when the domain names no chainId. */
  chainId: string | null
  /** The domain's salt, which some contracts bind to a chain instead of chainId; null when none. */
  salt: string | null
  verifyingContract: string | null
  /** The type that is signed (declared by the dApp, checked by readTypedData). */
  primaryType: string
  /** The signed fields, one per line, nested ones indented. Never cut: see TYPED_DATA_TEXT_LIMIT. */
  messageText: string
  approval: TypedDataApproval | null
  /** An EIP-3009 transfer it authorizes; null when it is none. */
  authorization: TypedDataAuthorization | null
  /** The marketplace orders it signs: one, or a bulk order's; empty when none. */
  orders: readonly TypedDataOrder[]
  /** The orders as the approval screens word them (orderLines), valued with the prices given. */
  orderLines: readonly string[]
}>

/** Longer than this, the request is unreadable (not approvable) rather than shown in part. */
export const TYPED_DATA_TEXT_LIMIT = 20_000

/** `prices`: the app's USD prices by CoinGecko id, to value what an order pays (empty: only stablecoins are valued). */
export function describeTypedData(reg: RiskRegistry, raw: unknown, requestChainId: number, prices: UsdPrices): Result<TypedDataSummary, TypedDataError> {
  const typed = readTypedData(raw, requestChainId)
  if (!typed.ok) return typed
  // readTypedData bounds the types and the message's size, and the order reader flattens only declared lists:
  // nothing known throws here. A path not yet known must not crash the approval screen — it is "not encodable".
  try {
    return summaryOf(reg, typed.value, requestChainId, prices)
  } catch (e) {
    return Err({ kind: 'not_encodable', message: e instanceof Error ? e.message : String(e) })
  }
}

function summaryOf(reg: RiskRegistry, t: TypedDataRequest, requestChainId: number, prices: UsdPrices): Result<TypedDataSummary, TypedDataError> {
  const lines: string[] = []
  renderStruct(t, { typeName: t.primaryType, value: t.message, depth: 0 }, lines)
  const messageText = lines.join('\n')
  const domainName = typeof t.domain.name === 'string' ? visibleText(t.domain.name) : null
  // Everything the screens show counts: a domain name of 262 000 zero-width spaces escaped to 1.5 M characters.
  const shown = messageText.length + (domainName?.length ?? 0) + t.primaryType.length
  if (shown > TYPED_DATA_TEXT_LIMIT) return Err({ kind: 'too_long', length: shown })
  return Ok({
    domainName,
    chainId: t.domain.chainId === undefined || t.domain.chainId === null ? null : BigInt(t.domain.chainId).toString(),
    salt: typeof t.domain.salt === 'string' ? t.domain.salt : null,
    // As 0x checksum: ethers also accepts ICAP (XE…) for an address.
    verifyingContract: typeof t.domain.verifyingContract === 'string' ? ethers.getAddress(t.domain.verifyingContract) : null,
    primaryType: visibleText(t.primaryType),
    messageText,
    approval: describeApproval(t),
    authorization: describeAuthorization(t),
    ...ordersOf(reg, t, requestChainId, prices),
  })
}

function ordersOf(reg: RiskRegistry, t: TypedDataRequest, requestChainId: number, prices: UsdPrices): Pick<TypedDataSummary, 'orders' | 'orderLines'> {
  const orders = describeOrders(reg, t, requestChainId)
  return { orders, orderLines: orders.flatMap((order) => orderLines(reg, order, prices)) }
}

// ── The field tree ──────────────────────────────────────────────────

type StructAt = Readonly<{ typeName: string; value: unknown; depth: number }>
type FieldAt = Readonly<{ label: string; type: string; value: unknown; depth: number }>

function renderStruct(t: TypedDataRequest, at: StructAt, out: string[]): void {
  const record = isRecord(at.value) ? at.value : {}
  for (const field of t.types[at.typeName] ?? []) {
    renderField(t, { label: field.name, type: field.type, value: record[field.name], depth: at.depth }, out)
  }
}

function renderField(t: TypedDataRequest, at: FieldAt, out: string[]): void {
  const pad = '  '.repeat(at.depth)
  const array = /^(.+)\[(\d*)\]$/.exec(at.type)
  if (array !== null) {
    const items: readonly unknown[] = Array.isArray(at.value) ? at.value : []
    out.push(`${pad}${visibleText(at.label)}: ${items.length} ${items.length === 1 ? 'item' : 'items'}`)
    items.forEach((item, i) => renderField(t, { label: `[${i}]`, type: array[1] ?? '', value: item, depth: at.depth + 1 }, out))
    return
  }
  if (t.types[at.type] !== undefined) {
    out.push(`${pad}${visibleText(at.label)}:`)
    renderStruct(t, { typeName: at.type, value: at.value, depth: at.depth + 1 }, out)
    return
  }
  out.push(`${pad}${visibleText(at.label)}: ${atomText(at.type, at.value)}`)
}

/** An atomic value as it is encoded (readTypedData already had ethers accept it). */
function atomText(type: string, value: unknown): string {
  // JSON escapes quotes, backslashes and C0 controls (a newline reads \n); visibleText the rest.
  if (type === 'string') return visibleText(JSON.stringify(String(value)))
  // ethers encodes any truthy value as true — the string "false" included.
  if (type === 'bool') return value ? 'true' : 'false'
  if (type === 'address' && typeof value === 'string') return ethers.getAddress(value)
  if (/^u?int\d*$/.test(type) && isNumeric(value)) return ethers.getBigInt(value).toString()
  if (/^bytes\d*$/.test(type) && (typeof value === 'string' || value instanceof Uint8Array)) return ethers.hexlify(value)
  return visibleText(String(value))
}

/** Control, format (bidi, zero-width) and line-separator characters, as \u escapes. */
function visibleText(text: string): string {
  return text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => `\\u${(c.codePointAt(0) ?? 0).toString(16).padStart(4, '0')}`)
}

// ── Token approvals ─────────────────────────────────────────────────

/** The permit types the screens name: one the engine cannot read as an approval is said to be unreadable, never nothing. */
export const PERMIT_TYPES: ReadonlySet<string> = new Set([
  'Permit',
  'PermitSingle',
  'PermitBatch',
  'PermitTransferFrom',
  'PermitWitnessTransferFrom',
  'PermitBatchTransferFrom',
  'PermitBatchWitnessTransferFrom',
])

/** EIP-3009's transfer types. */
export const AUTHORIZATION_TYPES: ReadonlySet<string> = new Set(['TransferWithAuthorization', 'ReceiveWithAuthorization'])

function describeAuthorization(t: TypedDataRequest): TypedDataAuthorization | null {
  if (!AUTHORIZATION_TYPES.has(t.primaryType)) return null
  const at = (name: string): Declared | null => declared(t, t.primaryType, t.message, name)
  const from = at('from')
  const to = at('to')
  const value = uintText(at('value'))
  const validAfter = uintText(at('validAfter'))
  const validBefore = uintText(at('validBefore'))
  const nonce = at('nonce')
  // EIP-3009's struct, whole: without its bytes32 nonce it is not one the token would accept.
  if (nonce === null || nonce.type !== 'bytes32') return null
  if (from === null || to === null || from.type !== 'address' || to.type !== 'address') return null
  if (typeof from.value !== 'string' || typeof to.value !== 'string' || value === null || validAfter === null || validBefore === null) return null
  return {
    token: typeof t.domain.verifyingContract === 'string' ? ethers.getAddress(t.domain.verifyingContract) : null,
    from: ethers.getAddress(from.value),
    to: ethers.getAddress(to.value),
    value,
    validAfter,
    validBefore,
  }
}

function describeApproval(t: TypedDataRequest): TypedDataApproval | null {
  const spender = declared(t, t.primaryType, t.message, 'spender')
  if (spender === null || spender.type !== 'address' || typeof spender.value !== 'string') return null
  const at = (name: string): Declared | null => declared(t, t.primaryType, t.message, name)
  const permit2 = at('details') ?? at('permitted')
  if (permit2 !== null) {
    const allowances = permit2Allowances(t, permit2)
    if (allowances === null) return null
    return { kind: 'permit2', spender: ethers.getAddress(spender.value), allowances, deadline: uintText(at('sigDeadline') ?? at('deadline')) }
  }
  const token = typeof t.domain.verifyingContract === 'string' ? ethers.getAddress(t.domain.verifyingContract) : null
  const value = at('value')
  if (value !== null && isUint(value)) {
    return { kind: 'permit', spender: ethers.getAddress(spender.value), allowances: [allowance(token, value.value)], deadline: uintText(at('deadline')) }
  }
  // DAI: `allowed` sets the allowance to the maximum or to 0; an `expiry` of 0 never expires.
  const allowed = at('allowed')
  if (allowed !== null && allowed.type === 'bool') {
    const expiry = uintText(at('expiry'))
    return {
      kind: 'permit',
      spender: ethers.getAddress(spender.value),
      allowances: [allowance(token, allowed.value ? ethers.MaxUint256 : 0n)],
      deadline: expiry === '0' ? null : expiry,
    }
  }
  return null
}

/** Permit2's `details` / `permitted`: one `{ token, amount }` struct, or an array of them. */
function permit2Allowances(t: TypedDataRequest, field: Declared): readonly TypedDataAllowance[] | null {
  const typeName = field.type.replace(/\[\d*\]$/, '')
  const items: readonly unknown[] = field.type.endsWith(']') ? (Array.isArray(field.value) ? field.value : []) : [field.value]
  const out: TypedDataAllowance[] = []
  for (const item of items) {
    const token = declared(t, typeName, item, 'token')
    const amount = declared(t, typeName, item, 'amount')
    if (token === null || amount === null || token.type !== 'address' || typeof token.value !== 'string' || !isUint(amount)) return null
    const expiration = uintText(declared(t, typeName, item, 'expiration'))
    out.push({ ...allowance(ethers.getAddress(token.value), amount.value), ...(expiration === null ? {} : { expiration }) })
  }
  return out
}

function allowance(token: string | null, amount: ethers.BigNumberish): TypedDataAllowance {
  const units = ethers.getBigInt(amount)
  return { token, amount: units.toString(), unlimited: isUnlimitedAllowance(units) }
}


