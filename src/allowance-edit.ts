/**
 * The allowance editor: the user lowers the amount — and for Permit2 the expiry — of an approval
 * TRANSACTION before it is signed. Only transactions: a permit signature is checked against the struct the dApp
 * submits, so an edited one is void. This module validates the numbers and encodes the call; the screens, the OS dialog's
 * summary and the signer all read the params this returns, captured once at the press.
 */

import { ethers } from 'ethers'
import { readDappTransaction } from './dapp-transaction.js'
import { readGrantCall } from './grant-calls.js'
import type { RiskRegistry } from './registry.js'
import { Err, Ok, type Result } from './result.js'
import { knownTokenOf, unitsText } from './risk-text.js'
import { unreachable } from './risk-types.js'
import { isUnlimitedAllowance } from './tx-decoder.js'

export type EditableAllowance = Readonly<{
  kind: 'erc20' | 'permit2'
  selector: string
  /** erc20: the transaction's `to`; permit2: the decoded token. */
  token: string
  spender: string
  requestedAmount: bigint
  requestedUnlimited: boolean
  /** permit2 only (uint48; 0 = valid in the block it is sent in). */
  requestedExpiration: bigint | null
  /** The registry's, on the request's side; null for a token the wallet does not know (amounts are then in base units). */
  decimals: number | null
  symbol: string | null
}>

export type AllowanceRequest = Readonly<{ method: string; params: unknown; chainId: number | null; registry: RiskRegistry }>

const UINT160_LIMIT = 1n << 160n

function paramsOf(raw: unknown): readonly unknown[] {
  return Array.isArray(raw) ? raw : [raw]
}

/**
 * What of this request the user may lower; null when nothing (not an approval transaction, a revocation, unreadable).
 * An ERC-20 approval only on a token the registry knows on that chain: on another contract `approve`'s amount may be an
 * NFT's id, and "lowering" it would approve a different NFT. Not `approveAndCall`: re-encoding it would
 * drop the call it makes.
 */
export function editableAllowanceOf(p: AllowanceRequest): EditableAllowance | null {
  if (p.method !== 'eth_sendTransaction') return null
  const tx = readDappTransaction(paramsOf(p.params)[0])
  if (!tx.ok || tx.value.data === null) return null
  const grant = readGrantCall(p.registry, { chainId: p.chainId, to: tx.value.to, data: tx.value.data })
  if (grant === null || (grant.kind !== 'erc20' && grant.kind !== 'permit2') || grant.amount === 0n) return null
  if (grant.kind === 'erc20' && (!grant.tokenKnown || grant.fn === 'approveAndCall')) return null
  const known = knownTokenOf(p.registry, p.chainId, grant.token)
  return {
    kind: grant.kind,
    selector: grant.selector,
    token: grant.token,
    spender: grant.spender,
    requestedAmount: grant.amount,
    requestedUnlimited: isUnlimitedAllowance(grant.amount),
    requestedExpiration: grant.kind === 'permit2' ? grant.expiration : null,
    decimals: known?.decimals ?? null,
    symbol: known?.symbol ?? null,
  }
}

export type AllowanceEdit = Readonly<{ amount: bigint; expiration: bigint | null }>

export type AllowanceEditError =
  | 'not_editable'
  | 'zero_amount'
  | 'above_requested'
  | 'amount_too_large'
  | 'expiration_not_editable'
  | 'no_expiration'
  | 'expiration_in_past'
  | 'expiration_after_requested'

/** The request's params with the approval lowered as `edit` says, or why it cannot be. */
export function applyAllowanceEdit(p: AllowanceRequest, edit: AllowanceEdit, nowSeconds: bigint): Result<readonly unknown[], AllowanceEditError> {
  const editable = editableAllowanceOf(p)
  if (editable === null) return Err('not_editable')
  const problem = editProblem(editable, edit, nowSeconds)
  if (problem !== null) return Err(problem)
  const coder = ethers.AbiCoder.defaultAbiCoder()
  const args =
    editable.kind === 'erc20'
      ? coder.encode(['address', 'uint256'], [editable.spender, edit.amount])
      : coder.encode(['address', 'address', 'uint160', 'uint48'], [editable.token, editable.spender, edit.amount, edit.expiration ?? editable.requestedExpiration ?? 0n])
  const data = `${editable.selector}${args.slice(2)}`
  const params = paramsOf(p.params)
  const original = params[0]
  if (typeof original !== 'object' || original === null) return Err('not_editable')
  // Every other field as the dApp sent it; the calldata only in `data` (an `input` alias would contradict it).
  const copy: Record<string, unknown> = Object.fromEntries(Object.entries(original).filter(([key]) => key !== 'input' && key !== 'data'))
  copy['data'] = data
  const reread = readDappTransaction(copy)
  if (!reread.ok || reread.value.data !== data) return Err('not_editable')
  return Ok([copy, ...params.slice(1)])
}

function editProblem(e: EditableAllowance, edit: AllowanceEdit, now: bigint): AllowanceEditError | null {
  if (edit.amount <= 0n) return 'zero_amount'
  if (edit.amount > e.requestedAmount) return 'above_requested'
  // An ERC-20 approval has no expiry to change: one asked for is an error, never silently dropped.
  if (e.kind === 'erc20') return edit.expiration !== null ? 'no_expiration' : edit.amount > ethers.MaxUint256 ? 'amount_too_large' : null
  if (edit.amount >= UINT160_LIMIT) return 'amount_too_large'
  if (edit.expiration === null || edit.expiration === e.requestedExpiration) return null
  if (e.requestedExpiration === 0n) return 'expiration_not_editable'
  if (edit.expiration <= now) return 'expiration_in_past'
  if (e.requestedExpiration !== null && edit.expiration > e.requestedExpiration) return 'expiration_after_requested'
  return null
}

export type AmountParseError = 'empty' | 'not_a_number' | 'too_many_decimals' | 'too_large'

export type AllowanceChoiceError = AmountParseError | AllowanceEditError

/** The sentence the editor shows for an invalid choice. */
export function describeAllowanceEditError(error: AllowanceChoiceError): string {
  switch (error) {
    case 'not_editable':
      return 'This request cannot be edited.'
    case 'zero_amount':
      return 'Enter an amount above zero (to allow nothing, reject the request).'
    case 'above_requested':
      return 'The amount can only be lowered, not raised above what the site asked for.'
    case 'amount_too_large':
    case 'too_large':
      return 'That amount is too large.'
    case 'expiration_not_editable':
      return 'This permission is only valid in the block it is sent in; its expiry cannot be changed.'
    case 'no_expiration':
      return 'This approval has no expiry to change.'
    case 'expiration_in_past':
      return 'The expiry must be in the future.'
    case 'expiration_after_requested':
      return 'The expiry can only be brought forward, not pushed past what the site asked for.'
    case 'empty':
      return 'Enter an amount.'
    case 'not_a_number':
      return 'Enter a number, such as 25 or 0.5.'
    case 'too_many_decimals':
      return 'That amount has more decimals than the token allows.'
    default:
      return unreachable(error)
  }
}

/** Characters of a typed amount: past a uint256's 78 digits and a fraction, it cannot be one. */
const MAX_AMOUNT_TEXT = 160

/**
 * A decimal amount in token units ("1.5", or "1,5") as base units. Total: a pasted number past what a uint256 holds is
 * `too_large` — ethers' parseUnits threw on it, in the render of the approval screen. Trailing zeros of
 * the fraction are not decimals ("1.0" of a token without decimals is 1).
 */
export function parseTokenAmount(text: string, decimals: number): Result<bigint, AmountParseError> {
  // Thousands grouped as the editor shows them ("1,000", "1,000.5") lose their commas; otherwise a single decimal comma
  // (the keypad of many locales) reads as the point — "1,000" read as 1 once amounts were shown grouped.
  // A group never starts with 0: "0,500" is half a token, not 500.
  const typed = text.trim()
  const grouped = /^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(typed)
  const trimmed = grouped ? typed.replace(/,/g, '') : typed.includes('.') ? typed : typed.replace(',', '.')
  if (trimmed === '') return Err('empty')
  if (trimmed.length > MAX_AMOUNT_TEXT) return Err('too_large')
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return Err('not_a_number')
  const [whole = '', rawFraction = ''] = trimmed.split('.')
  const fraction = rawFraction.replace(/0+$/, '')
  if (fraction.length > decimals) return Err('too_many_decimals')
  try {
    const units = ethers.parseUnits(fraction === '' ? whole : `${whole}.${fraction}`, decimals)
    return units > ethers.MaxUint256 ? Err('too_large') : Ok(units)
  } catch {
    return Err('too_large')
  }
}

/**
 * What a typed amount reads as, in the editor's words ("1,500 USDC"; "500 base units"), shown under the field before
 * the user approves: "1,500" and "1,5" read apart, and the user sees which. Null when it is no amount.
 */
export function typedAmountText(e: EditableAllowance, text: string): string | null {
  const parsed = parseTokenAmount(text, e.decimals ?? 0)
  if (!parsed.ok) return null
  return e.decimals === null ? `${unitsText(parsed.value, 0)} base units` : `${unitsText(parsed.value, e.decimals)} ${e.symbol ?? 'tokens'}`
}

export const EXPIRATION_PRESETS = [
  { label: '1 day', seconds: 86_400n },
  { label: '7 days', seconds: 604_800n },
  { label: '30 days', seconds: 2_592_000n },
] as const

export type ExpirationPreset = (typeof EXPIRATION_PRESETS)[number]

/** The presets that end before the requested expiry (Permit2 only; none for a same-block one). */
export function expirationPresetsFor(e: EditableAllowance, nowSeconds: bigint): readonly ExpirationPreset[] {
  if (e.kind !== 'permit2' || e.requestedExpiration === null || e.requestedExpiration === 0n) return []
  const requested = e.requestedExpiration
  return EXPIRATION_PRESETS.filter((preset) => nowSeconds + preset.seconds < requested)
}

/** What the editor on screen says: the amount as requested or typed, the expiry as requested or a preset. */
export type AllowanceChoice = Readonly<{
  amount: Readonly<{ kind: 'requested' }> | Readonly<{ kind: 'custom'; text: string }>
  expiration: Readonly<{ kind: 'requested' }> | Readonly<{ kind: 'preset'; seconds: bigint }>
}>

export const AS_REQUESTED: AllowanceChoice = { amount: { kind: 'requested' }, expiration: { kind: 'requested' } }

/** The edit a choice makes, or null for "as requested" in full; typed amounts in token units (base units when unknown). */
export function editFromChoice(e: EditableAllowance, choice: AllowanceChoice, nowSeconds: bigint): Result<AllowanceEdit | null, AllowanceChoiceError> {
  if (choice.amount.kind === 'requested' && choice.expiration.kind === 'requested') return Ok(null)
  let amount = e.requestedAmount
  if (choice.amount.kind === 'custom') {
    const parsed = parseTokenAmount(choice.amount.text, e.decimals ?? 0)
    if (!parsed.ok) return parsed
    amount = parsed.value
  }
  const expiration = choice.expiration.kind === 'preset' ? nowSeconds + choice.expiration.seconds : null
  const edit = { amount, expiration }
  const problem = editProblem(e, edit, nowSeconds)
  return problem === null ? Ok(edit) : Err(problem)
}

/** The params an editor's choice makes the request into — its own when as requested — or why the choice cannot stand. */
export function effectiveAllowanceParams(
  p: AllowanceRequest,
  choice: AllowanceChoice,
  nowSeconds: bigint,
): Result<readonly unknown[] | null, AllowanceChoiceError> {
  const editable = editableAllowanceOf(p)
  if (editable === null) return Ok(null)
  const edit = editFromChoice(editable, choice, nowSeconds)
  if (!edit.ok) return edit
  if (edit.value === null) return Ok(null)
  return applyAllowanceEdit(p, edit.value, nowSeconds)
}
