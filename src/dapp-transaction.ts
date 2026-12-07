/**
 * A dApp's `eth_sendTransaction` read once — the same reading for the approval screens, the risk engine and the
 * signer, so what is shown and judged is what is sent.
 */

import { ethers } from 'ethers'
import { Err, Ok, type Result } from './result.js'

/** A uint256 as text: 78 decimal digits, or 0x and 64 hex digits — longer is no value a transaction can carry. */
const MAX_VALUE_TEXT = 78
/** Calldata as 0x-hex: 128 KB, what nodes accept in a transaction (txpool limit). */
export const MAX_CALLDATA_HEX = 2 + 2 * 131_072

/** A dApp's eth_sendTransaction as it is sent: what the approval screens show and both apps' signers send. */
export type DappTransaction = Readonly<{
  /** The sender the dApp names; null when it names none. A signer sends only from its wallet's account. */
  from: string | null
  to: string
  valueWei: bigint
  /** The calldata as sent (0x-hex), or null when there is none. */
  data: string | null
}>

export type DappTransactionError =
  | 'not_an_object'
  | 'bad_sender'
  | 'no_recipient'
  | 'bad_recipient'
  | 'bad_value'
  | 'bad_data'
  | 'data_too_large'
  | 'data_mismatch'

/**
 * The transaction a dApp asks to send, read once for the screens and the
 * signers, so they cannot differ. Read apart, they did: desktop showed the
 * request's JSON — cut at 64 KB, a recipient and value past the cut were sent
 * unseen — and its signer took only string fields (a numeric value was shown,
 * and sent as 0); mobile's signer took a field of any type. What is not an
 * address, a uint256 or 0x-hex calldata is refused, and so is a transaction
 * with no recipient: neither signer deploys contracts, and one was approved,
 * then refused. The calldata is `data`, or `input` (MetaMask's alias) when
 * there is no `data`; two that differ are refused.
 */
export function readDappTransaction(raw: unknown): Result<DappTransaction, DappTransactionError> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return Err('not_an_object')
  const from = addressOf(Reflect.get(raw, 'from'))
  if (from === undefined) return Err('bad_sender')
  const to = addressOf(Reflect.get(raw, 'to'))
  if (to === undefined) return Err('bad_recipient')
  if (to === null) return Err('no_recipient')
  const valueWei = weiOf(Reflect.get(raw, 'value'))
  if (valueWei === null) return Err('bad_value')
  const rawData: unknown = Reflect.get(raw, 'data')
  const rawInput: unknown = Reflect.get(raw, 'input')
  const data = calldataOf(rawData)
  if (!data.ok) return data
  // The same text is read once: twice, 128 KB of each cost JSC ~100 ms more.
  const input = rawInput === rawData ? data : calldataOf(rawInput)
  if (!input.ok) return input
  if (data.value !== null && input.value !== null && data.value !== input.value) return Err('data_mismatch')
  return Ok({ from, to, valueWei, data: data.value ?? input.value })
}

const ADDRESS_HEX = /^0x[0-9a-fA-F]{40}$/
const EVEN_HEX = /^0x(?:[0-9a-fA-F]{2})*$/

/** An address field: null when none is named; undefined when it is no address. */
function addressOf(raw: unknown): string | null | undefined {
  if (raw === undefined || raw === null || raw === '') return null
  // The pattern first: ethers' isAddress also takes ICAP ("XE…") and builds its error from the whole value.
  return typeof raw === 'string' && ADDRESS_HEX.test(raw) && ethers.isAddress(raw) ? raw : undefined
}

/**
 * A transaction's value in wei (0 when absent); null when it is no uint256 —
 * 2^511 wei made formatEther throw. A bigint is WalletConnect's reading of a
 * JSON number of 17 or more digits.
 */
function weiOf(raw: unknown): bigint | null {
  if (raw === undefined || raw === null) return 0n
  if (typeof raw !== 'string' && typeof raw !== 'number' && typeof raw !== 'bigint') return null
  if (typeof raw === 'string' && raw.length > MAX_VALUE_TEXT) return null
  try {
    const wei = BigInt(raw)
    return wei >= 0n && wei <= ethers.MaxUint256 ? wei : null
  } catch {
    return null
  }
}

/** A calldata field: null when there is none; refused when it is not 0x-hex of whole bytes, or past MAX_CALLDATA_HEX. */
function calldataOf(raw: unknown): Result<string | null, 'bad_data' | 'data_too_large'> {
  if (raw === undefined || raw === null || raw === '' || raw === '0x') return Ok(null)
  if (typeof raw !== 'string') return Err('bad_data')
  // Bounded before the pattern reads it.
  if (raw.length > MAX_CALLDATA_HEX) return Err('data_too_large')
  return EVEN_HEX.test(raw) ? Ok(raw) : Err('bad_data')
}
