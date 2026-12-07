/**
 * Typed-data signatures that grant or move as much as a permit does, but are not one: a Compound III
 * `Authorization` (allowBySig), an Aave `DelegationWithSig`, Polygon's native `MetaTransaction` (a whole call signed as
 * the user), a Safe `SafeTx`, a CoW Shed `ExecuteHooks`, CoW / 1inch / 0x / Velora swap orders, and Across's deposit
 * speed-up. Read from the request the signer signs (readTypedData's declared fields only), by
 * shape: forks and fakes use other domain names — the engine decides by the verifying contract. Pure readers.
 */

import { ethers } from 'ethers'
import type { TypedDataRequest } from './typed-data.js'
import { declared, isUint, uintText, type Declared } from './typed-data-fields.js'

export type TypedGrant =
  /**
   * Compound III `allowBySig`: `operator` manages the user's whole position in `contract`. `canonical`: the type is
   * Comet's own `Authorization`, field for field — only then is a verified manager read whole.
   */
  | Readonly<{ kind: 'operator'; contract: string; operator: string; approved: boolean; deadline: string | null; canonical: boolean }>
  /** Aave `delegationWithSig`: `delegatee` may borrow up to `amount` in the user's name. `canonical`: Aave's own type. */
  | Readonly<{ kind: 'credit_delegation'; debtToken: string; delegatee: string; amount: bigint; deadline: string | null; canonical: boolean }>
  /** Polygon's native meta-transaction: `data` runs on `contract` as the user's own call. */
  | Readonly<{ kind: 'meta_transaction'; contract: string; data: string }>
  /**
   * A Safe transaction the user co-signs: `calls` run from the Safe (`safe`, the verifying contract); a `delegatecall`
   * runs code as the Safe itself. `refund` is what the Safe pays back for gas; `unreadable` a MultiSend batch that does
   * not read whole.
   */
  | Readonly<{ kind: 'safe_tx'; safe: string | null; calls: readonly SafeCall[]; refund: SafeRefund | null; unreadable: boolean }>
  /**
   * A swap order (CoW, 1inch, 0x, Velora Delta): what leaves the wallet, the least that comes back, and who receives it.
   * `extension`: the order lets another contract set what is paid back (1inch extensions and interactions).
   * `pricedBy`: `taker` — anyone fills it at the signed price (1inch limit orders, 0x); `solver` — solvers or resolvers
   * compete to fill it above it (CoW, Velora Delta, 1inch with an extension, i.e. Fusion). `delta`: Velora Delta's own
   * terms, null for any other order.
   */
  | Readonly<{
      kind: 'swap_order'
      give: Fungible
      get: Fungible
      receiver: string | null
      maker: string | null
      extension: boolean
      pricedBy: 'taker' | 'solver'
      delta: DeltaTerms | null
    }>
  /**
   * CoW Shed `ExecuteHooks`: `calls` the account (the verifying contract) runs, signed by its owner; `unreadable`
   * a list that does not read whole.
   */
  | Readonly<{ kind: 'account_hooks'; account: string; calls: readonly SafeCall[]; unreadable: boolean }>
  /**
   * Across `UpdateDepositDetails`: the depositor's speed-up of one of its bridges — any relayer may then deliver it
   * to `recipient` (null: a recipient that is no EVM address), for `outputAmount` of the token it delivers, with
   * `message`, and still be repaid all that was deposited. Across's domain binds no contract: any SpokePool takes it. A
   * field that does not read is null — never read as harmless.
   */
  | Readonly<{ kind: 'bridge_update'; recipient: string | null; recipientWord: string | null; outputAmount: bigint | null; message: string | null }>

/**
 * Velora Delta v2's terms beyond the amounts, as its settlement reads them (Portikus 2.0.0, `FeeManagerLib`
 * `processSellFees` and `BridgeLib`, Sourcify exact match, Arbitrum 2026-10-29): `partnerAndFee` = partner << 96 |
 * capSurplus << 9 | partnerTakesSurplus << 8 | fee in basis points (low 8 bits, at most 200). The partner's fee comes
 * out of what the order receives after the `destAmount` check — the user can get up to 2% under it. Velora keeps half
 * of what arrives above `expectedAmount` (capped at 1% of it with capSurplus), and with `partnerTakesSurplus` (and no
 * fee) the partner keeps the other half — the site writes `expectedAmount`, below `destAmount` too, so the user may
 * get as little as it. `readable` false: a `partnerAndFee` that is no uint — read as the worst.
 */
export type DeltaTerms = Readonly<{
  partner: string | null
  feeBps: bigint
  partnerTakesSurplus: boolean
  /** Surplus above `expectedAmount` is capped at 1% of it (bit 9): a low `expectedAmount` then costs at most that. */
  capSurplus: boolean
  /** The amount surplus is measured from — the site writes it, below `destAmount` too; null when absent. */
  expectedAmount: bigint | null
  readable: boolean
  bridge: DeltaBridge
}>
/**
 * Delta's `Bridge(protocolSelector, destinationChainId, outputToken, scalingFactor, protocolData)`: `none` when its
 * destination is no other network (the settlement pays on this one), `unreadable` a struct that does not read whole.
 */
export type DeltaBridge =
  | Readonly<{ kind: 'none' }>
  | Readonly<{ kind: 'unreadable' }>
  | Readonly<{ kind: 'bridge'; protocolSelector: string; destinationChainId: bigint; outputToken: string; scalingFactor: bigint; protocolData: string }>

export type SafeCall = Readonly<{ to: string; valueWei: bigint; data: string; delegatecall: boolean }>
/**
 * Safe pays `(gas used + baseGas) × gasPrice` of `gasToken` (zero: the chain's coin, at most the submitter's own gas
 * price, which the submitter picks) to `refundReceiver` (zero: the submitter). `safeTxGas` bounds the inner call's gas.
 */
export type SafeRefund = Readonly<{ gasPrice: bigint; baseGas: bigint; safeTxGas: bigint; gasToken: string; refundReceiver: string }>
export type Fungible = Readonly<{ token: string; amount: bigint }>

/**
 * Safe's MultiSend libraries (v1.3.0 canonical and EIP-155, v1.4.1), the one target a Safe batch delegatecalls — the same
 * address and code on every chain the wallet supports (safe-global/safe-deployments; eth_getCode checked 2026-10-24 on
 * the 7 mainnets, one code hash each). A delegatecall to anything else runs that code as the Safe.
 */
const SAFE_MULTISEND: ReadonlySet<string> = new Set(
  [
    '0xA238CBeb142c10Ef7Ad8442C6D1f9E89e07e7761',
    '0x998739BFdAAdde7C933B942a68053933098f9EDa',
    '0x40A2aCCbd92BCA938b02010E17A5b8929b49130D',
    '0xA1dabEF33b3B82c7814B6D82A79e50F4AC44102B',
    '0x38869bf66a61cF6bDB996A6aE40D5853Fd43B526',
    '0x9641d764fc13c8B624c04430C7356C1C7C8102e2',
  ].map((a) => a.toLowerCase()),
)
const MULTI_SEND = '0x8d80ff0a'
/** More calls than this in one Safe batch and it is read as one the wallet cannot read. */
const MAX_SAFE_CALLS = 32
const DELEGATECALL = 1n

/** The signature's grant or call; null when it is none of these shapes. */
export function readTypedGrant(t: TypedDataRequest): TypedGrant | null {
  const at = (name: string): Declared | null => declared(t, t.primaryType, t.message, name)
  // Field for field, type and name — the typehash's own string (names alone would let `uint8 nonce` pass).
  const declaredAs = (primaryType: string, fields: readonly string[]): boolean =>
    t.primaryType === primaryType && (t.types[t.primaryType] ?? []).map((f) => `${f.type} ${f.name}`).join(',') === fields.join(',')
  const contract = typeof t.domain.verifyingContract === 'string' ? ethers.getAddress(t.domain.verifyingContract) : null
  return (
    authorization(at, contract, declaredAs('Authorization', COMET_AUTHORIZATION)) ??
    delegation(at, contract, declaredAs('DelegationWithSig', AAVE_DELEGATION)) ??
    metaTransaction(at, contract) ??
    safeTransaction(at, contract) ??
    accountHooks(t, at, contract) ??
    acrossDepositUpdate(t, at) ??
    swapOrder(t, at)
  )
}

/**
 * Across SpokePool: UpdateDepositDetails(depositId, originChainId, updatedOutputAmount, updatedRecipient, updatedMessage)
 * under its own domain (`ACROSS-V2`, no verifying contract) — the recipient a `bytes32` since Across V3.5, an `address`
 * before (`SpokePool.sol` UPDATE_BYTES32_DEPOSIT_DETAILS_HASH, Sourcify exact match, Arbitrum implementation 2026-10-29).
 */
function acrossDepositUpdate(t: TypedDataRequest, at: At): TypedGrant | null {
  if (t.primaryType !== 'UpdateDepositDetails' || t.domain.name !== 'ACROSS-V2') return null
  const outputAmount = uintOf(at('updatedOutputAmount'))
  const message = bytesOf(at('updatedMessage'))
  const recipient = at('updatedRecipient')
  if (recipient !== null && recipient.type === 'address') {
    const address = addressOf(recipient)
    return { kind: 'bridge_update', recipient: address, recipientWord: address, outputAmount, message }
  }
  const word = recipient !== null && recipient.type === 'bytes32' && typeof recipient.value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(recipient.value) ? recipient.value.toLowerCase() : null
  // An EVM address in its low 20 bytes, or a recipient on a network that is no EVM (Solana) — never read as an address.
  const evm = word !== null && word.slice(2, 26) === '0'.repeat(24) ? ethers.getAddress(`0x${word.slice(26)}`) : null
  return { kind: 'bridge_update', recipient: evm, recipientWord: word, outputAmount, message }
}

type At = (name: string) => Declared | null

const addressOf = (d: Declared | null): string | null => (d !== null && d.type === 'address' && typeof d.value === 'string' && ethers.isAddress(d.value) ? ethers.getAddress(d.value) : null)
const bytesOf = (d: Declared | null): string | null => (d !== null && d.type === 'bytes' && (typeof d.value === 'string' || d.value instanceof Uint8Array) ? ethers.hexlify(d.value).toLowerCase() : null)
const uintOf = (d: Declared | null): bigint | null => (d !== null && isUint(d) ? ethers.getBigInt(d.value) : null)

/** Comet's AUTHORIZATION_TYPEHASH and Aave's DELEGATION_WITH_SIG_TYPEHASH, field for field. */
const COMET_AUTHORIZATION = ['address owner', 'address manager', 'bool isAllowed', 'uint256 nonce', 'uint256 expiry'] as const
const AAVE_DELEGATION = ['address delegatee', 'uint256 value', 'uint256 nonce', 'uint256 deadline'] as const

/** Compound III: Authorization(owner, manager, isAllowed, nonce, expiry). */
function authorization(at: At, contract: string | null, canonical: boolean): TypedGrant | null {
  const manager = addressOf(at('manager'))
  const allowed = at('isAllowed')
  if (contract === null || manager === null || allowed === null || allowed.type !== 'bool' || addressOf(at('owner')) === null) return null
  // ethers signs a bool by its truthiness: so does this.
  return { kind: 'operator', contract, operator: manager, approved: Boolean(allowed.value), deadline: uintText(at('expiry')), canonical }
}

/** Aave: DelegationWithSig(delegatee, value, nonce, deadline). */
function delegation(at: At, contract: string | null, canonical: boolean): TypedGrant | null {
  const delegatee = addressOf(at('delegatee'))
  const amount = uintOf(at('value'))
  if (contract === null || delegatee === null || amount === null) return null
  return { kind: 'credit_delegation', debtToken: contract, delegatee, amount, deadline: uintText(at('deadline')), canonical }
}

/** Polygon PoS: MetaTransaction(nonce, from, functionSignature) — the call runs on the verifying contract. */
function metaTransaction(at: At, contract: string | null): TypedGrant | null {
  const data = bytesOf(at('functionSignature'))
  if (contract === null || data === null || addressOf(at('from')) === null) return null
  return { kind: 'meta_transaction', contract, data }
}

/**
 * Safe: SafeTx(to, value, data, operation, safeTxGas, baseGas, gasPrice, gasToken, refundReceiver, nonce). A batch
 * through MultiSend is read call by call; one that does not read whole is `unreadable`. The refund fields are read: Safe
 * pays them out of the Safe, uncapped for a token.
 */
function safeTransaction(at: At, safe: string | null): TypedGrant | null {
  const to = addressOf(at('to'))
  const valueWei = uintOf(at('value'))
  const data = bytesOf(at('data'))
  const operation = uintOf(at('operation'))
  if (to === null || valueWei === null || data === null || operation === null || at('safeTxGas') === null) return null
  const refund = safeRefund(at)
  const delegatecall = operation === DELEGATECALL
  if (delegatecall && SAFE_MULTISEND.has(to.toLowerCase())) {
    const calls = multiSendCalls(data)
    return calls === null ? { kind: 'safe_tx', safe, calls: [], refund, unreadable: true } : { kind: 'safe_tx', safe, calls, refund, unreadable: false }
  }
  return { kind: 'safe_tx', safe, calls: [{ to, valueWei, data, delegatecall }], refund, unreadable: false }
}

function safeRefund(at: At): SafeRefund | null {
  const gasPrice = uintOf(at('gasPrice'))
  // Safe 1.0.0 names it `dataGas`.
  const baseGas = uintOf(at('baseGas')) ?? uintOf(at('dataGas')) ?? 0n
  if (gasPrice === null || gasPrice === 0n) return null
  return {
    gasPrice,
    baseGas,
    safeTxGas: uintOf(at('safeTxGas')) ?? 0n,
    gasToken: addressOf(at('gasToken')) ?? ethers.ZeroAddress,
    refundReceiver: addressOf(at('refundReceiver')) ?? ethers.ZeroAddress,
  }
}

/**
 * MultiSend's `multiSend(bytes transactions)`: each transaction packed as operation (1 byte), to (20), value (32), data
 * length (32), data. Null when it is not that call, or does not read whole.
 */
function multiSendCalls(data: string): readonly SafeCall[] | null {
  if (!data.startsWith(MULTI_SEND)) return null
  let packed: string
  try {
    const [bytes] = ethers.AbiCoder.defaultAbiCoder().decode(['bytes'], `0x${data.slice(10)}`)
    if (typeof bytes !== 'string') return null
    packed = bytes.slice(2)
  } catch {
    return null
  }
  const calls: SafeCall[] = []
  let cursor = 0
  while (cursor < packed.length) {
    if (calls.length === MAX_SAFE_CALLS) return null
    const head = packed.slice(cursor, cursor + 170)
    if (head.length < 170) return null
    const operation = BigInt(`0x${head.slice(0, 2)}`)
    const to = ethers.getAddress(`0x${head.slice(2, 42)}`)
    const valueWei = BigInt(`0x${head.slice(42, 106)}`)
    const length = Number(BigInt(`0x${head.slice(106, 170)}`) * 2n)
    const body = packed.slice(cursor + 170, cursor + 170 + length)
    if (!Number.isSafeInteger(length) || body.length !== length) return null
    calls.push({ to, valueWei, data: `0x${body}`, delegatecall: operation === DELEGATECALL })
    cursor += 170 + length
  }
  return calls
}

/** CoW Shed's `Call` struct, field for field. */
const COW_SHED_CALL = ['address target', 'uint256 value', 'bytes callData', 'bool allowFailure', 'bool isDelegateCall'] as const

/**
 * CoW Shed: ExecuteHooks(Call[] calls, bytes32 nonce, uint256 deadline), Call(target, value, callData, allowFailure,
 * isDelegateCall) — run by the verifying contract, the owner's account. A list of another struct, or longer than a Safe
 * batch, or with a field that does not read, is `unreadable` — never fewer calls than are signed.
 */
function accountHooks(t: TypedDataRequest, at: At, account: string | null): TypedGrant | null {
  const calls = at('calls')
  if (t.primaryType !== 'ExecuteHooks' || account === null || calls === null || calls.type !== 'Call[]') return null
  const unreadable: TypedGrant = { kind: 'account_hooks', account, calls: [], unreadable: true }
  const struct = (t.types['Call'] ?? []).map((f) => `${f.type} ${f.name}`).join(',')
  if (struct !== COW_SHED_CALL.join(',') || !Array.isArray(calls.value) || calls.value.length > MAX_SAFE_CALLS) return unreadable
  const read: SafeCall[] = []
  for (const call of calls.value) {
    const field = (name: string): Declared | null => declared(t, 'Call', call, name)
    const to = addressOf(field('target'))
    const valueWei = uintOf(field('value'))
    const data = bytesOf(field('callData'))
    const delegate = field('isDelegateCall')
    if (to === null || valueWei === null || data === null || delegate === null || delegate.type !== 'bool') return unreadable
    // ethers signs a bool by its truthiness: so does this.
    read.push({ to, valueWei, data, delegatecall: Boolean(delegate.value) })
  }
  return { kind: 'account_hooks', account, calls: read, unreadable: false }
}

/** 1inch LOP v4 `makerTraits`: the order carries an extension that may set what the taker pays (`_HAS_EXTENSION_FLAG`). */
const HAS_EXTENSION = 1n << 249n

/**
 * Swap orders, by their fields (on a verifying contract the wallet does not know, the engine adds the unknown-signature caution):
 * - CoW: Order(sellToken, buyToken, receiver, sellAmount, buyAmount, …, feeAmount, …) — at most sellAmount + feeAmount
 *   leaves, at least buyAmount comes back; a zero receiver is the signer.
 * - 1inch: Order(…, maker, receiver, makerAsset, takerAsset, makingAmount, takingAmount, makerTraits | interactions …) —
 *   makingAmount leaves, takingAmount comes back unless an extension (v4) or interactions (v3/v5) set it; a zero receiver
 *   is the maker.
 * - 0x: LimitOrder / RfqOrder(makerToken, takerToken, makerAmount, takerAmount, maker, …) — the maker is paid.
 * - Velora Delta: Order(owner, beneficiary, srcToken, destToken, srcAmount, destAmount, …) — the beneficiary is paid.
 */
function swapOrder(t: TypedDataRequest, at: At): TypedGrant | null {
  const cow = fungiblePair(at, 'sellToken', 'sellAmount', 'buyToken', 'buyAmount')
  if (cow !== null) {
    const fee = uintOf(at('feeAmount')) ?? 0n
    const payee = payeeOf(at('receiver'))
    return payee === undefined
      ? null
      : { kind: 'swap_order', give: { ...cow.give, amount: cow.give.amount + fee }, get: cow.get, receiver: payee, maker: null, extension: false, pricedBy: 'solver', delta: null }
  }
  const lop = fungiblePair(at, 'makerAsset', 'makingAmount', 'takerAsset', 'takingAmount')
  if (lop !== null) {
    const payee = payeeOf(at('receiver'))
    const traits = uintOf(at('makerTraits'))
    const interactions = bytesOf(at('interactions'))
    const extension = (traits !== null && (traits & HAS_EXTENSION) !== 0n) || (interactions !== null && interactions !== '0x')
    return payee === undefined
      ? null
      : { kind: 'swap_order', give: lop.give, get: lop.get, receiver: payee, maker: addressOf(at('maker')), extension, pricedBy: extension ? 'solver' : 'taker', delta: null }
  }
  const zeroEx = fungiblePair(at, 'makerToken', 'makerAmount', 'takerToken', 'takerAmount')
  if (zeroEx !== null) return { kind: 'swap_order', give: zeroEx.give, get: zeroEx.get, receiver: null, maker: addressOf(at('maker')), extension: false, pricedBy: 'taker', delta: null }
  const delta = fungiblePair(at, 'srcToken', 'srcAmount', 'destToken', 'destAmount')
  if (delta !== null) {
    const payee = payeeOf(at('beneficiary'))
    if (payee === undefined) return null
    const terms = deltaTerms(t, at)
    // A partner that keeps what solvers add leaves the user what the site wrote: the signed price, as a taker's order.
    return { kind: 'swap_order', give: delta.give, get: delta.get, receiver: payee, maker: addressOf(at('owner')), extension: false, pricedBy: terms.partnerTakesSurplus ? 'taker' : 'solver', delta: terms }
  }
  return null
}

const DELTA_FEE_MASK = 0xffn
const DELTA_MAX_FEE_BPS = 200n
const DELTA_PARTNER_TAKES_SURPLUS = 0x100n
const DELTA_CAP_SURPLUS = 0x200n
/** Delta's `Bridge` struct, field for field. */
const DELTA_BRIDGE = ['bytes4 protocolSelector', 'uint256 destinationChainId', 'address outputToken', 'int8 scalingFactor', 'bytes protocolData'] as const

/** Delta's `partnerAndFee` and `bridge`, as `processSellFees` and `isBridge` read them (an absent field: none). */
function deltaTerms(t: TypedDataRequest, at: At): DeltaTerms {
  const bridge = deltaBridge(t, at('bridge'), t.domain.chainId)
  // Delta v2 `expectedAmount`; v1 named it `expectedDestAmount`.
  const expectedAmount = uintOf(at('expectedAmount')) ?? uintOf(at('expectedDestAmount'))
  const field = at('partnerAndFee')
  const packed = field === null ? 0n : uintOf(field)
  if (packed === null) return { partner: null, feeBps: DELTA_MAX_FEE_BPS, partnerTakesSurplus: true, capSurplus: false, expectedAmount, readable: false, bridge }
  const word = packed >> 96n
  const partner = word === 0n ? null : ethers.getAddress(`0x${word.toString(16).padStart(40, '0')}`)
  const fee = packed & DELTA_FEE_MASK
  const feeBps = partner === null ? 0n : fee > DELTA_MAX_FEE_BPS ? DELTA_MAX_FEE_BPS : fee
  // The contract takes the partner's surplus share only with a partner and no fee set.
  return {
    partner,
    feeBps,
    partnerTakesSurplus: partner !== null && feeBps === 0n && (packed & DELTA_PARTNER_TAKES_SURPLUS) !== 0n,
    capSurplus: (packed & DELTA_CAP_SURPLUS) !== 0n,
    expectedAmount,
    readable: true,
    bridge,
  }
}

function deltaBridge(t: TypedDataRequest, field: Declared | null, domainChainId: ethers.BigNumberish | null | undefined): DeltaBridge {
  if (field === null) return { kind: 'none' }
  const struct = (t.types['Bridge'] ?? []).map((f) => `${f.type} ${f.name}`).join(',')
  if (field.type !== 'Bridge' || struct !== DELTA_BRIDGE.join(',')) return { kind: 'unreadable' }
  const at = (name: string): Declared | null => declared(t, 'Bridge', field.value, name)
  const selector = at('protocolSelector')
  const destinationChainId = uintOf(at('destinationChainId'))
  const outputToken = addressOf(at('outputToken'))
  const scaling = at('scalingFactor')
  const protocolData = bytesOf(at('protocolData'))
  const protocolSelector = selector !== null && typeof selector.value === 'string' && /^0x[0-9a-fA-F]{8}$/.test(selector.value) ? selector.value.toLowerCase() : null
  const scalingFactor = scaling !== null && (typeof scaling.value === 'string' || typeof scaling.value === 'number') && /^-?\d+$/.test(String(scaling.value)) ? BigInt(scaling.value) : null
  if (protocolSelector === null || destinationChainId === null || outputToken === null || scalingFactor === null || protocolData === null) return { kind: 'unreadable' }
  if (scalingFactor < -128n || scalingFactor > 127n) return { kind: 'unreadable' }
  // `isBridge`: no destination, or this network's own, pays here.
  const here = domainChainId === null || domainChainId === undefined ? null : ethers.getBigInt(domainChainId)
  if (destinationChainId === 0n || (here !== null && destinationChainId === here)) return { kind: 'none' }
  return { kind: 'bridge', protocolSelector, destinationChainId, outputToken, scalingFactor, protocolData }
}

/** Who an order pays: null for none named (or the zero address: the signer); undefined when the field is not an address. */
function payeeOf(field: Declared | null): string | null | undefined {
  if (field === null) return null
  const address = addressOf(field)
  if (address === null) return undefined
  return address === ethers.ZeroAddress ? null : address
}

function fungiblePair(at: At, giveToken: string, giveAmount: string, getToken: string, getAmount: string): Readonly<{ give: Fungible; get: Fungible }> | null {
  const gt = addressOf(at(giveToken))
  const ga = uintOf(at(giveAmount))
  const rt = addressOf(at(getToken))
  const ra = uintOf(at(getAmount))
  if (gt === null || ga === null || rt === null || ra === null) return null
  return { give: { token: gt, amount: ga }, get: { token: rt, amount: ra } }
}
