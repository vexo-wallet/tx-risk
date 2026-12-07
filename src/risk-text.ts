/**
 * How the risk findings word tokens, amounts, dates and the OS dialog's line — from the caller's registry only: a
 * symbol is the registry's for that contract on the request's chain, never what a dApp calls its token.
 */

import type { EvmNetworkInfo, RiskRegistry } from './registry.js'
import { groupedUnits, LAST_DATE_SECOND, utcText } from './typed-data-fields.js'
import { isUnlimitedAllowance } from './tx-decoder.js'
import { levelWord, unreachable, type RiskLevel } from './risk-types.js'

/** The wallet's EVM network for a chain id, and on which side; null for one it does not know. */
export function evmNetworkOf(reg: RiskRegistry, chainId: number | null): EvmNetworkInfo | null {
  return chainId === null ? null : reg.evmNetwork(chainId)
}

/** The name of the wallet's EVM network for a chain id ("Base", "Base Sepolia"); null for one it does not know. */
export function evmNetworkNameOf(reg: RiskRegistry, chainId: number): string | null {
  return reg.evmNetwork(chainId)?.name ?? null
}

export type KnownToken = Readonly<{ symbol: string; decimals: number }>

/**
 * A token contract as the wallet knows it on the request's chain (RiskRegistry.evmToken: at that chain's own address,
 * and a token the wallet ships only — one a user added from an airdrop banner carries the attacker's own symbol, and
 * would be priced as the real token). Null when unknown, or on a network the wallet does not know.
 */
export function knownTokenOf(reg: RiskRegistry, chainId: number | null, address: string | null): KnownToken | null {
  if (chainId === null || address === null || reg.evmNetwork(chainId) === null) return null
  const known = reg.evmToken(chainId, address)
  return known === null ? null : { symbol: known.symbol, decimals: known.decimals }
}

/** "USDC" for a token the wallet knows; the address, said to be unknown, otherwise. */
export function tokenLabel(reg: RiskRegistry, chainId: number | null, address: string | null): string {
  if (address === null) return 'a token the request does not name'
  return knownTokenOf(reg, chainId, address)?.symbol ?? `a token ${reg.walletName} does not know (${address})`
}

/** An amount in its own units, thousands grouped ("2,000,000,000,000"; "0.005"), a whole one without ".0". */
export const unitsText = groupedUnits

/** An amount in the token's own units ("1.5 USDC") when the wallet knows it; in base units otherwise, grouped too. */
export function amountText(reg: RiskRegistry, chainId: number | null, token: string | null, units: bigint): string {
  const known = knownTokenOf(reg, chainId, token)
  if (known === null) return `${unitsText(units, 0)} base units of ${tokenLabel(reg, chainId, token)}`
  return `${unitsText(units, known.decimals)} ${known.symbol}`
}

/** Whole tokens no balance comes near (a trillion), for a token the wallet knows. */
const BEYOND_ANY_BALANCE_TOKENS = 12
/** Base units past which an amount of a token the wallet does not know is beyond any balance. */
const BEYOND_ANY_BALANCE_UNITS = 10n ** 30n

/**
 * An allowance treated as unlimited for its level and its reminder to revoke: 2^128 and up (the decoder's line), or a
 * trillion whole tokens or more of a token the wallet knows, or 10^30 base units of one it does not. 2^128 − 1 read as
 * a bounded grant to a verified spender — calm, and never flagged to revoke. Its words still say the
 * amount (grantAmountText): a trillion SHIB is not every balance of SHIB.
 */
export function isEffectivelyUnlimited(reg: RiskRegistry, chainId: number | null, token: string | null, units: bigint): boolean {
  if (isUnlimitedAllowance(units)) return true
  const known = knownTokenOf(reg, chainId, token)
  return known === null ? units >= BEYOND_ANY_BALANCE_UNITS : units >= 10n ** BigInt(known.decimals + BEYOND_ANY_BALANCE_TOKENS)
}

/**
 * What a grant lets a spender take: all of a token (2^128 and up), or up to an amount — said exactly even when it is
 * unlimited in effect: "ALL your SHIB" overclaimed a bounded 2 trillion SHIB. Its level is the effect's.
 */
export function grantAmountText(reg: RiskRegistry, chainId: number | null, token: string | null, units: bigint): string {
  return isUnlimitedAllowance(units) ? `ALL your ${tokenLabel(reg, chainId, token)}` : `up to ${amountText(reg, chainId, token, units)}`
}

/** A native-coin amount ("0.5 ETH"). */
export function nativeAmountText(reg: RiskRegistry, chainId: number | null, wei: bigint): string {
  return `${unitsText(wei, 18)} ${evmNetworkOf(reg, chainId)?.nativeSymbol ?? 'of the native coin'}`
}

/** How long a grant lasts. */
export type Lapse = Readonly<{ kind: 'never' }> | Readonly<{ kind: 'same_block' }> | Readonly<{ kind: 'at'; seconds: bigint }>

export const NEVER: Lapse = { kind: 'never' }

/** Permit2's largest expiration (uint48): it never lapses. */
export const PERMIT2_NEVER = (1n << 48n) - 1n

/** A lapse as the phrase ending a sentence. */
export function lapseText(lapse: Lapse): string {
  switch (lapse.kind) {
    case 'never':
      return 'with no end date'
    case 'same_block':
      return 'only in the block it is submitted in'
    case 'at':
      return lapse.seconds > LAST_DATE_SECOND ? 'with no end date' : `until ${utcText(lapse.seconds.toString())} UTC`
    default:
      return unreachable(lapse)
  }
}

/** Permit2's expiration: 0 is the block the permission is submitted in, uint48's maximum never lapses. */
export function permit2Lapse(expiration: bigint): Lapse {
  if (expiration === 0n) return { kind: 'same_block' }
  if (expiration >= PERMIT2_NEVER) return NEVER
  return { kind: 'at', seconds: expiration }
}

/** When a signature can still be submitted. */
export function deadlineText(deadline: string | null): string {
  if (deadline === null || BigInt(deadline) > LAST_DATE_SECOND) return 'at any time: it has no deadline'
  return `until ${utcText(deadline)} UTC`
}

/** The OS confirmation dialog's widest line: a risk line stays on one line on Linux and Windows. */
export const DIALOG_LINE_MAX = 53
const DIALOG_TEXT = /^[\x20-\x7e]+$/

/** `<LEVEL WORD>: <reason>` — the first reason that fits in printable ASCII, else the fallback; null for info. */
export function dialogLine(level: RiskLevel, candidates: readonly (string | null)[], fallback: string): string | null {
  const word = levelWord(level)
  if (word === null) return null
  for (const reason of [...candidates, fallback]) {
    if (reason === null) continue
    const line = `${word}: ${reason}`
    if (line.length <= DIALOG_LINE_MAX && DIALOG_TEXT.test(line)) return line
  }
  return `${word}: review this request`
}

/** A registry symbol fit for the dialog line (short printable ASCII), or null. */
export function dialogSymbol(reg: RiskRegistry, chainId: number | null, token: string | null): string | null {
  const symbol = knownTokenOf(reg, chainId, token)?.symbol ?? null
  return symbol !== null && /^[A-Za-z0-9.+-]{1,8}$/.test(symbol) ? symbol : null
}
