/**
 * Transaction calldata decoder — detects dangerous ERC-20/ERC-721 patterns
 * in dApp `eth_sendTransaction` requests (WalletConnect and the in-app
 * browser), for the approval screens.
 *
 * The decoder matches the first 4 bytes (function selector) of calldata
 * against a list of known high-risk functions and extracts human-readable
 * intent. This helps users understand what a dApp is actually requesting
 * before they approve.
 *
 * Critical detections:
 *   - `approve(address,uint256)` / `increaseAllowance` for an amount no
 *     token supply reaches (MaxUint256, MaxUint256 − 1…) → "UNLIMITED APPROVAL"
 *   - `setApprovalForAll(address,bool)` → "ACCESS TO ALL YOUR NFTs"
 *   - `transferFrom(address,address,uint256)` → explicit transfer warning
 *   - `transfer(address,uint256)` → ERC-20 transfer
 * `increaseApproval`, the NFT `safeTransferFrom`s (ERC-721, ERC-1155) and `decreaseAllowance` are read too. The
 * approval screens colour by the risk engine's level (services/dapp/risk), not by this severity.
 * Calldata the decoder cannot read — too short to name a function, not hex,
 * missing a parameter — is a warning, never nothing: it is still sent.
 * Addresses are shown whole: abbreviated (0x1234...5678), the hidden middle
 * is where a lookalike differs — and an ERC-20 transfer's recipient is shown
 * only here.
 */

import { groupedUnits } from './typed-data-fields.js'

/** Base units grouped by thousands, as the risk panel beside the summary words them. */
const units = (amount: string): string => groupedUnits(BigInt(amount), 0)

/**
 * An allowance at or above this many base units is shown as unlimited: no
 * token supply comes near it. Only MaxUint256 was, so MaxUint256 − 1 read
 * as a bounded approval. Shared with the typed-data view (Permit, Permit2).
 */
export const UNLIMITED_ALLOWANCE_FROM = 2n ** 128n

export function isUnlimitedAllowance(amount: bigint): boolean {
  return amount >= UNLIMITED_ALLOWANCE_FROM
}

export type DecodedIntent = Readonly<{
  /** Human-readable summary of what the function does. */
  summary: string
  /** Severity: 'critical' (auto-block), 'warning' (show prominently), 'info'. */
  severity: 'critical' | 'warning' | 'info'
  /** The decoded function name, if recognized. */
  functionName: string
  /** Parsed parameters, when available. */
  params: Readonly<Record<string, string>>
}>

/**
 * Map of 4-byte function selectors to decoder functions.
 * Selectors are lowercase without 0x prefix.
 */
const DECODERS: Readonly<
  Record<string, (data: string) => DecodedIntent>
> = {
  // approve(address,uint256)
  '095ea7b3': (data) => allowanceIntent(data, 'approve'),

  // setApprovalForAll(address,bool)
  'a22cb465': (data) => {
    const words = wordsOf(data, 2)
    if (words === null) return malformed('setApprovalForAll')
    const operator = addressOf(words[0])
    const approved = BigInt(`0x${words[1]}`) !== 0n
    return {
      functionName: 'setApprovalForAll',
      summary: approved
        ? `GRANT ACCESS to ALL your NFTs to ${operator}`
        : `Revoke NFT access from ${operator}`,
      severity: approved ? 'critical' : 'info',
      params: { operator, approved: String(approved) },
    }
  },

  // transferFrom(address,address,uint256)
  '23b872dd': (data) => {
    const words = wordsOf(data, 3)
    if (words === null) return malformed('transferFrom')
    const from = addressOf(words[0])
    const to = addressOf(words[1])
    const amount = BigInt(`0x${words[2]}`).toString()
    return {
      functionName: 'transferFrom',
      summary: `Transfer ${units(amount)} base units from ${from} to ${to}`,
      severity: 'warning',
      params: { from, to, amount },
    }
  },

  // transfer(address,uint256) — ERC-20
  'a9059cbb': (data) => {
    const words = wordsOf(data, 2)
    if (words === null) return malformed('transfer')
    const to = addressOf(words[0])
    const amount = BigInt(`0x${words[1]}`).toString()
    return {
      functionName: 'transfer',
      summary: `Transfer ${units(amount)} base units to ${to}`,
      severity: 'info',
      params: { to, amount },
    }
  },

  // increaseAllowance(address,uint256) — OpenZeppelin extension
  '39509351': (data) => allowanceIntent(data, 'increaseAllowance'),

  // increaseApproval(address,uint256) — the older OpenZeppelin name
  'd73dd623': (data) => allowanceIntent(data, 'increaseApproval'),

  // safeTransferFrom(address,address,uint256) and (…,bytes) — ERC-721
  '42842e0e': (data) => nftTransferIntent(data),
  'b88d4fde': (data) => nftTransferIntent(data),

  // safeTransferFrom(address,address,uint256,uint256,bytes) — ERC-1155
  'f242432a': (data) => {
    const words = wordsOf(data, 4)
    if (words === null) return malformed('safeTransferFrom')
    const from = addressOf(words[0])
    const to = addressOf(words[1])
    const id = BigInt(`0x${words[2]}`).toString()
    const amount = BigInt(`0x${words[3]}`).toString()
    return { functionName: 'safeTransferFrom', summary: `Transfer ${units(amount)} of token #${id} from ${from} to ${to}`, severity: 'info', params: { from, to, id, amount } }
  },

  // safeBatchTransferFrom(address,address,uint256[],uint256[],bytes) — ERC-1155
  '2eb2c2d6': (data) => {
    const words = wordsOf(data, 2)
    if (words === null) return malformed('safeBatchTransferFrom')
    const from = addressOf(words[0])
    const to = addressOf(words[1])
    return { functionName: 'safeBatchTransferFrom', summary: `Transfer several tokens of this collection from ${from} to ${to}`, severity: 'info', params: { from, to } }
  },

  // decreaseAllowance(address,uint256) — lowers a permission
  'a457c2d7': (data) => {
    const words = wordsOf(data, 2)
    if (words === null) return malformed('decreaseAllowance')
    const spender = addressOf(words[0])
    const amount = BigInt(`0x${words[1]}`).toString()
    return { functionName: 'decreaseAllowance', summary: `Decrease the allowance of ${spender} by ${units(amount)} base units`, severity: 'info', params: { spender, amount } }
  },
}

/** ERC-721 safeTransferFrom: one NFT, from and to. */
function nftTransferIntent(data: string): DecodedIntent {
  const words = wordsOf(data, 3)
  if (words === null) return malformed('safeTransferFrom')
  const from = addressOf(words[0])
  const to = addressOf(words[1])
  const id = BigInt(`0x${words[2]}`).toString()
  return { functionName: 'safeTransferFrom', summary: `Transfer NFT #${id} from ${from} to ${to}`, severity: 'info', params: { from, to, id } }
}

/** approve / increaseAllowance / increaseApproval: who may spend, and how much — unlimited is critical. */
function allowanceIntent(data: string, functionName: 'approve' | 'increaseAllowance' | 'increaseApproval'): DecodedIntent {
  const words = wordsOf(data, 2)
  if (words === null) return malformed(functionName)
  const spender = addressOf(words[0])
  const amount = BigInt(`0x${words[1]}`)
  const unlimited = isUnlimitedAllowance(amount)
  const verb = functionName === 'approve' ? 'Approve' : 'Increase the allowance of'
  return {
    functionName,
    summary: unlimited
      ? `UNLIMITED APPROVAL to ${spender}`
      : `${verb} ${spender} to spend ${units(amount.toString())} base units`,
    severity: unlimited ? 'critical' : 'warning',
    params: { spender, amount: unlimited ? 'UNLIMITED' : amount.toString() },
  }
}

/**
 * Decode a transaction's calldata into a human-readable intent.
 * Returns null if the calldata is empty (plain ETH transfer) or
 * the function selector is not recognized.
 */
export function decodeTxCalldata(dataHex: string | undefined): DecodedIntent | null {
  if (dataHex === undefined || dataHex === '' || dataHex === '0x') return null

  // Strip 0x prefix.
  const raw = dataHex.startsWith('0x') ? dataHex.slice(2) : dataHex
  if (!/^(?:[0-9a-fA-F]{2})*$/.test(raw)) return unreadableCall('Calldata that is not valid hex — review carefully')
  // A function selector takes 4 bytes; shorter data is still sent (a contract's fallback runs).
  if (raw.length < 8) return unreadableCall(`Calldata too short to name a function (${raw.length / 2} bytes) — review carefully`)

  const selector = raw.slice(0, 8).toLowerCase()
  const decoder = DECODERS[selector]
  if (decoder === undefined) {
    return {
      functionName: `unknown (0x${selector})`,
      summary: 'Unknown contract interaction — review carefully',
      severity: 'warning',
      params: {},
    }
  }

  return decoder(raw)
}

// ── Helpers ────────────────────────────────────────────────────────

/** The first `count` 32-byte parameters after the selector, as hex; null when the data stops short. */
function wordsOf(data: string, count: number): readonly string[] | null {
  const words: string[] = []
  for (let i = 0; i < count; i++) {
    const start = 8 + i * 64 // 8 = selector length
    const word = data.slice(start, start + 64)
    if (word.length !== 64) return null
    words.push(word)
  }
  return words
}

/** An ABI-encoded address: the last 20 bytes of its 32-byte word. */
function addressOf(word: string | undefined): string {
  return `0x${(word ?? '').slice(24)}`
}

function malformed(functionName: string): DecodedIntent {
  return {
    functionName,
    summary: `Malformed ${functionName} call (parameters missing) — review carefully`,
    severity: 'warning',
    params: {},
  }
}

function unreadableCall(summary: string): DecodedIntent {
  return { functionName: 'unreadable', summary, severity: 'warning', params: {} }
}
