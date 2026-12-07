/**
 * The calls that grant a permission over the wallet's tokens, read once for every reader that needs them — the risk
 * engine (assess-evm), the allowance editor (allowance-edit) and an app's permission log — so they cannot read the same
 * calldata apart (read separately, they did, and a fix had to land in three places).
 *
 * `approve(address,uint256)` is ERC-20's AND ERC-721's selector: on an NFT collection its second word is a token id,
 * not an amount — `approve(x, 0)` gives NFT #0 away, it revokes nothing. So a call to a contract the
 * registry does not know as a token on that chain is `tokenKnown: false`, and its readers treat it as possibly an NFT.
 */

import { ethers } from 'ethers'
import { argumentWords, selectorOf, wordAddress } from './abi-words.js'
import type { RiskRegistry } from './registry.js'
import { knownTokenOf, PERMIT2_NEVER } from './risk-text.js'
import { isPermit2Contract } from './verified-contracts.js'

export const ERC20_GRANT_SELECTORS = {
  '0x095ea7b3': 'approve',
  '0x39509351': 'increaseAllowance',
  '0xd73dd623': 'increaseApproval',
  '0xcae9ca51': 'approveAndCall',
} as const satisfies Readonly<Record<string, string>>

export type Erc20GrantFunction = (typeof ERC20_GRANT_SELECTORS)[keyof typeof ERC20_GRANT_SELECTORS]

/** Permit2's `approve(address token, address spender, uint160 amount, uint48 expiration)`. */
export const PERMIT2_APPROVE = '0x87517c45'
export const SET_APPROVAL_FOR_ALL = '0xa22cb465'
/** Aave's credit delegation on a debt token: `approveDelegation(address delegatee, uint256 amount)`. */
export const APPROVE_DELEGATION = '0xc04a8a10'

/**
 * Calls that make another account an operator over everything the user holds in a contract — an ERC-777 token, a
 * Compound III (Comet) or Morpho position, Balancer's Vault, Maker's Vat — read as grants (read as "an unknown
 * function", they were only info). `operatorWord` is the argument word naming the operator; `approvedWord` the bool word,
 * or null when the function itself says it (`authorizeOperator` grants, `revokeOperator` removes).
 */
const OPERATOR_CALLS = {
  '0x959b8c3f': { fn: 'authorizeOperator', words: 1, operatorWord: 0, approvedWord: null, grants: true },
  '0xfad8b32a': { fn: 'revokeOperator', words: 1, operatorWord: 0, approvedWord: null, grants: false },
  '0x110496e5': { fn: 'allow', words: 2, operatorWord: 0, approvedWord: 1, grants: true },
  '0xeecea000': { fn: 'setAuthorization', words: 2, operatorWord: 0, approvedWord: 1, grants: true },
  '0xfa6e671d': { fn: 'setRelayerApproval', words: 3, operatorWord: 1, approvedWord: 2, grants: true },
  '0xa3b22fc4': { fn: 'hope', words: 1, operatorWord: 0, approvedWord: null, grants: true },
  '0xdc4d20fa': { fn: 'nope', words: 1, operatorWord: 0, approvedWord: null, grants: false },
} as const satisfies Readonly<
  Record<string, Readonly<{ fn: string; words: number; operatorWord: number; approvedWord: number | null; grants: boolean }>>
>

export type OperatorFunction = (typeof OPERATOR_CALLS)[keyof typeof OPERATOR_CALLS]['fn']

/** A self-call batch (OpenZeppelin Multicall, Uniswap's `multicall(deadline, …)`): each call runs as the user's own. */
const MULTICALLS: ReadonlyMap<string, readonly string[]> = new Map([
  ['0xac9650d8', ['bytes[]']],
  ['0x5ae401dc', ['uint256', 'bytes[]']],
])
/** More inner calls than this and the batch is read as one call the wallet cannot read. */
export const MAX_MULTICALL_CALLS = 32

const UINT160_LIMIT = 1n << 160n

export type GrantCall =
  | Readonly<{
      kind: 'erc20'
      fn: Erc20GrantFunction
      selector: string
      /** The contract called (checksummed). */
      token: string
      spender: string
      /** An amount — or, on an NFT collection's `approve`, a token id. */
      amount: bigint
      /** The registry knows the contract as a token on this chain: `amount` is an amount. */
      tokenKnown: boolean
    }>
  | Readonly<{ kind: 'permit2'; selector: string; token: string; spender: string; amount: bigint; expiration: bigint }>
  | Readonly<{ kind: 'nft_operator'; collection: string; operator: string; approved: boolean }>
  /** An operator over everything the user holds in `contract`; `approved` false removes one. */
  | Readonly<{ kind: 'operator'; fn: OperatorFunction; contract: string; operator: string; approved: boolean }>
  /** Aave credit delegation: `delegatee` may borrow up to `amount` of the debt token's asset in the user's name. */
  | Readonly<{ kind: 'credit_delegation'; debtToken: string; delegatee: string; amount: bigint }>

const ERC20_GRANTS: ReadonlyMap<string, Erc20GrantFunction> = new Map(Object.entries(ERC20_GRANT_SELECTORS))
const OPERATORS: ReadonlyMap<string, (typeof OPERATOR_CALLS)[keyof typeof OPERATOR_CALLS]> = new Map(Object.entries(OPERATOR_CALLS))

/** The ERC-20 grant a selector names; undefined for any other. */
export function erc20GrantOf(selector: string): Erc20GrantFunction | undefined {
  return ERC20_GRANTS.get(selector)
}

/**
 * The grant a call makes; null when it makes none, or its arguments cannot be what the contract reads (missing words;
 * a Permit2 amount or expiration wider than uint160 / uint48 reverts in Permit2's own decoder, so it grants nothing).
 */
export function readGrantCall(reg: RiskRegistry, p: Readonly<{ chainId: number | null; to: string; data: string }>): GrantCall | null {
  const selector = selectorOf(p.data)
  if (selector === null) return null
  const fn = erc20GrantOf(selector)
  if (fn !== undefined) {
    const words = argumentWords(p.data, 2)
    const spender = words?.[0]
    const amount = words?.[1]
    if (spender === undefined || amount === undefined) return null
    const token = ethers.getAddress(p.to)
    return { kind: 'erc20', fn, selector, token, spender: wordAddress(spender), amount, tokenKnown: knownTokenOf(reg, p.chainId, token) !== null }
  }
  if (selector === PERMIT2_APPROVE && isPermit2Contract(p.chainId, p.to)) {
    const words = argumentWords(p.data, 4)
    const token = words?.[0]
    const spender = words?.[1]
    const amount = words?.[2]
    const expiration = words?.[3]
    if (token === undefined || spender === undefined || amount === undefined || expiration === undefined) return null
    if (amount >= UINT160_LIMIT || expiration > PERMIT2_NEVER) return null
    return { kind: 'permit2', selector, token: wordAddress(token), spender: wordAddress(spender), amount, expiration }
  }
  if (selector === SET_APPROVAL_FOR_ALL) {
    const words = argumentWords(p.data, 2)
    const operator = words?.[0]
    const approved = words?.[1]
    if (operator === undefined || approved === undefined) return null
    return { kind: 'nft_operator', collection: ethers.getAddress(p.to), operator: wordAddress(operator), approved: approved !== 0n }
  }
  const operatorCall = OPERATORS.get(selector)
  if (operatorCall !== undefined) {
    const words = argumentWords(p.data, operatorCall.words)
    const operator = words?.[operatorCall.operatorWord]
    const flag = operatorCall.approvedWord === null ? null : words?.[operatorCall.approvedWord]
    if (words === null || operator === undefined || flag === undefined) return null
    // A Solidity bool argument reads true for any non-zero word (≤0.7 contracts do not check it).
    const approved = flag === null ? operatorCall.grants : flag !== 0n
    return { kind: 'operator', fn: operatorCall.fn, contract: ethers.getAddress(p.to), operator: wordAddress(operator), approved }
  }
  if (selector === APPROVE_DELEGATION) {
    const words = argumentWords(p.data, 2)
    const delegatee = words?.[0]
    const amount = words?.[1]
    if (delegatee === undefined || amount === undefined) return null
    return { kind: 'credit_delegation', debtToken: ethers.getAddress(p.to), delegatee: wordAddress(delegatee), amount }
  }
  return null
}

/** A self-call batch as read: its inner calls, or `unreadable` — it does not decode, or holds too many calls. */
export type Multicall = Readonly<{ kind: 'calls'; calls: readonly string[] }> | Readonly<{ kind: 'unreadable' }>

/**
 * The inner calls of a self-call batch (`multicall`), each run on the same contract as the user's own; null when the
 * calldata is not one. A batch that does not decode whole, or holds more than MAX_MULTICALL_CALLS calls, is
 * `unreadable` — never read as one plain call (33 calls once hid an operator grant).
 */
export function multicallOf(data: string): Multicall | null {
  const selector = selectorOf(data)
  const types = selector === null ? undefined : MULTICALLS.get(selector)
  if (types === undefined) return null
  try {
    const decoded = ethers.AbiCoder.defaultAbiCoder().decode(types, `0x${data.slice(10)}`)
    const calls: unknown = decoded[types.length - 1]
    if (!Array.isArray(calls) || calls.length > MAX_MULTICALL_CALLS) return { kind: 'unreadable' }
    // ethers decodes `bytes` as 0x-hex strings.
    const hex = calls.filter((call: unknown): call is string => typeof call === 'string')
    return hex.length === calls.length ? { kind: 'calls', calls: hex.map((call) => call.toLowerCase()) } : { kind: 'unreadable' }
  } catch {
    return { kind: 'unreadable' }
  }
}

// ── Transfers ───────────────────────────────────────────────────────

/**
 * Calls that send the user's tokens to a recipient: the standard transfers the calldata decoder names (`shown`: the
 * approval screens print their recipient for a transaction), and the aliases it does not — DAI `push` / `move`, stETH
 * `transferShares(From)`, ERC-677 `transferAndCall`, ERC-777 `send`, ERC-4626 `withdraw` / `redeem` — that sent a
 * registry token to an attacker with no recipient named anywhere. `from` is null when the caller pays.
 */
const TRANSFER_CALLS = {
  '0xa9059cbb': { what: 'token', words: 2, from: null, to: 0, amount: 1, id: null, shown: true },
  '0x23b872dd': { what: 'token_or_nft', words: 3, from: 0, to: 1, amount: 2, id: null, shown: true },
  '0x42842e0e': { what: 'nft', words: 3, from: 0, to: 1, amount: null, id: 2, shown: true },
  '0xb88d4fde': { what: 'nft', words: 3, from: 0, to: 1, amount: null, id: 2, shown: true },
  '0xf242432a': { what: 'multi_token', words: 4, from: 0, to: 1, amount: 3, id: 2, shown: true },
  '0x2eb2c2d6': { what: 'multi_token_batch', words: 2, from: 0, to: 1, amount: null, id: null, shown: true },
  '0xb753a98c': { what: 'token', words: 2, from: null, to: 0, amount: 1, id: null, shown: false },
  '0xbb35783b': { what: 'token', words: 3, from: 0, to: 1, amount: 2, id: null, shown: false },
  '0x8fcb4e5b': { what: 'shares', words: 2, from: null, to: 0, amount: 1, id: null, shown: false },
  '0x6d780459': { what: 'shares', words: 3, from: 0, to: 1, amount: 2, id: null, shown: false },
  '0x4000aea0': { what: 'token', words: 2, from: null, to: 0, amount: 1, id: null, shown: false },
  '0x9bd9bbc6': { what: 'token', words: 2, from: null, to: 0, amount: 1, id: null, shown: false },
  '0xb460af94': { what: 'vault_assets', words: 3, from: 2, to: 1, amount: 0, id: null, shown: false },
  '0xba087652': { what: 'vault_shares', words: 3, from: 2, to: 1, amount: 0, id: null, shown: false },
} as const satisfies Readonly<
  Record<string, Readonly<{ what: string; words: number; from: number | null; to: number; amount: number | null; id: number | null; shown: boolean }>>
>

export type TransferWhat = (typeof TRANSFER_CALLS)[keyof typeof TRANSFER_CALLS]['what']

export type TransferCall = Readonly<{
  what: TransferWhat
  /** The contract called: the token, the collection or the vault (checksummed). */
  contract: string
  from: string | null
  to: string
  amount: bigint | null
  id: bigint | null
  /** The calldata decoder names this call and its recipient on a transaction's screens. */
  shown: boolean
}>

const TRANSFERS: ReadonlyMap<string, (typeof TRANSFER_CALLS)[keyof typeof TRANSFER_CALLS]> = new Map(Object.entries(TRANSFER_CALLS))

/**
 * The transfer a call makes; null for any other call, or one whose arguments stop short. The aliases are read on a
 * registry token only: on any other contract their selector means nothing in particular, and it stays "a function the wallet
 * does not recognise".
 */
export function readTransferCall(reg: RiskRegistry, p: Readonly<{ chainId: number | null; to: string; data: string }>): TransferCall | null {
  const selector = selectorOf(p.data)
  const call = selector === null ? undefined : TRANSFERS.get(selector)
  if (call === undefined) return null
  if (!call.shown && knownTokenOf(reg, p.chainId, p.to) === null) return null
  const words = argumentWords(p.data, call.words)
  if (words === null) return null
  const at = (index: number | null): bigint | null => (index === null ? null : words[index] ?? null)
  const to = at(call.to)
  const from = at(call.from)
  if (to === null) return null
  return {
    what: call.what,
    contract: ethers.getAddress(p.to),
    from: from === null ? null : wordAddress(from),
    to: wordAddress(to),
    amount: at(call.amount),
    id: at(call.id),
    shown: call.shown,
  }
}
