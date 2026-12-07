/**
 * The risk of an EVM dApp request: who gets the power to move the wallet's funds, over
 * what, how much, until when — and whether that someone is a verified service. Read the way the signer reads the
 * request (readDappTransaction, readTypedData / describeTypedData), so the level is of what is signed. Pure and total:
 * an internal error is `unassessed`, critical — never a silent pass.
 */

import { ethers } from 'ethers'
import { argumentWords, selectorOf } from './abi-words.js'
import { readDappTransaction } from './dapp-transaction.js'
import { multicallOf, readGrantCall, readTransferCall, type GrantCall, type OperatorFunction, type TransferCall } from './grant-calls.js'
import type { RiskRegistry } from './registry.js'
import { isUnlimitedAllowance } from './tx-decoder.js'
import { readTypedData } from './typed-data.js'
import { DUST_USD, fungibleUsdValue, orderReceipt, usdValueOf, type TypedDataOrder, type TypedDataOrderItem, type UsdPrices } from './typed-data-order.js'
import { AUTHORIZATION_TYPES, describeTypedData, PERMIT_TYPES, type TypedDataSummary } from './typed-data-view.js'
import {
  amountText,
  deadlineText,
  dialogLine,
  dialogSymbol,
  evmNetworkNameOf,
  evmNetworkOf,
  grantAmountText,
  isEffectivelyUnlimited,
  knownTokenOf,
  lapseText,
  nativeAmountText,
  NEVER,
  permit2Lapse,
  tokenLabel,
  unitsText,
  type Lapse,
} from './risk-text.js'
import { assessmentOf, levelWord, NO_RISK, raiseLevel, unreachable, type OriginFlag, type RiskAssessment, type RiskFinding } from './risk-types.js'
import { readTypedGrant, type DeltaBridge, type DeltaTerms, type Fungible, type SafeCall, type SafeRefund, type TypedGrant } from './typed-grants.js'
import {
  ACROSS_APP_HOSTS,
  ACROSS_MULTICALL_HANDLERS,
  DELTA_ACROSS_BRIDGE,
  DELTA_OTHER_BRIDGES,
  FUSION_PLUS_TAKER_ASSET,
  isInternalContract,
  isPermit2Contract,
  ONEINCH_APP_HOSTS,
  ONEINCH_LOP_V4,
  orderForwarderOf,
  orderSiteOf,
  verifiedServiceOf,
  type OrderForwarder,
  type OrderSite,
  type VerifiedRole,
  type VerifiedService,
} from './verified-contracts.js'
import { isOwnCowShedAccount } from './cow-shed.js'
import { readCowBridgeHook, type AcrossBridge } from './cow-bridge-hook.js'
import { readCowBungeeHook } from './cow-bungee-hook.js'

export type EvmRiskInput = Readonly<{
  method: string
  params: unknown
  /** The request's EVM chain; null → nothing is verified, and typed data is not assessed (the screens refuse it). */
  chainId: number | null
  /** The app's USD prices, to value what an order pays. */
  prices: UsdPrices
  /** What the app knows of the site asking (a phishing-list near miss, WalletConnect Verify's INVALID); [] when nothing. */
  origin: readonly OriginFlag[]
  /**
   * The wallet's own account — the one that signs, whatever the request's `from` or first param says (a dApp wrote
   * those: "pays someone else" once read the dApp's own params[0]). Null while the screens do not know it.
   */
  walletAddress: string | null
  /**
   * The site's host when the app vouches for it — the in-app browser's page origin, or a WalletConnect dApp's origin
   * Verify attested (VALID) — as `attestedHostOf` reads it; null otherwise. Only a service's own site may ask for what
   * reads calm from it alone (1inch Fusion's settlement receiver).
   */
  attestedHost: string | null
  /** The caller's networks, tokens and own contracts: the only source of what the engine calls known. */
  registry: RiskRegistry
}>

const CONTINUE_ONLY_IF_TRUSTED = 'Only continue if you trust this site completely.'
const REVOKE_AFTERWARDS = 'It is a real service, but if you will not use it again, revoke it afterwards.'
const SIGNATURE_FIXED = 'This is a signature: its amount and expiry cannot be changed here. Reject it if you do not want this.'
const unknownContract = (reg: RiskRegistry): string => `HIGH RISK — ${reg.walletName} does not recognise this contract`

/** The assessment of a request the engine could not read: critical, never a silent pass. */
export const unassessed = (reg: RiskRegistry): RiskAssessment =>
  assessmentOf(
  [
    {
      code: 'unassessed',
      level: 'critical',
      headline: `HIGH RISK — ${reg.walletName} could not check this request`,
      body: [`Something in this request kept ${reg.walletName} from checking what it allows.`, CONTINUE_ONLY_IF_TRUSTED],
      confirm: `I understand ${reg.walletName} could not check this request`,
      dialogLine: `HIGH RISK: ${reg.walletName} could not check this request`,
    },
  ],
  null,
)

export function assessEvmRequest(p: EvmRiskInput): RiskAssessment {
  try {
    return withOriginFlags(assess(p), p.origin)
  } catch {
    return unassessed(p.registry)
  }
}

function assess(p: EvmRiskInput): RiskAssessment {
  const reg = p.registry
  const params: readonly unknown[] = Array.isArray(p.params) ? p.params : [p.params]
  const wallet = p.walletAddress !== null && ethers.isAddress(p.walletAddress) ? ethers.getAddress(p.walletAddress) : null
  switch (p.method) {
    case 'eth_sendTransaction':
      return transactionRisk(reg, params[0], p.chainId, wallet)
    case 'eth_signTypedData':
    case 'eth_signTypedData_v4':
      // Both signers refuse typed data whose first param is not the wallet's account: it may stand in for the
      // wallet when the screen does not know it yet.
      return typedDataRisk(reg, { raw: params[1], chainId: p.chainId, prices: p.prices, wallet: wallet ?? signerOf(params[0]), attestedHost: p.attestedHost })
    default:
      return NO_RISK
  }
}

/** The verified service at `address` — never one of the wallet's own contracts, which a site never needs. */
function verifiedOf(reg: RiskRegistry, chainId: number | null, address: string | null): VerifiedService | null {
  return isInternalContract(reg, address) ? null : verifiedServiceOf(chainId, address)
}

const sameAddress = (a: string | null, b: string | null): boolean => a !== null && b !== null && a.toLowerCase() === b.toLowerCase()

/** The account a typed-data request names as its signer (its first param). */
function signerOf(value: unknown): string | null {
  return typeof value === 'string' && ethers.isAddress(value) ? ethers.getAddress(value) : null
}

// ── The site asking ─────────────────────────────────────────

/**
 * One level up for any number of flags, with a finding that says why. It leads unless the request is critical on its
 * own: then what is granted leads — the panel's title, the confirm sentence and the OS dialog's first risk line — and
 * the site comes after.
 */
export function withOriginFlags(a: RiskAssessment, flags: readonly OriginFlag[]): RiskAssessment {
  if (flags.length === 0) return a
  const level = raiseLevel(a.level)
  const lines = [...new Set(flags.map(originLine))]
  const finding: RiskFinding = {
    code: 'suspicious_origin',
    level,
    headline: `${levelWord(level) ?? 'CAUTION'} — this site may not be who it claims`,
    body: level === 'critical' ? [...lines, CONTINUE_ONLY_IF_TRUSTED] : lines,
    confirm: level === 'critical' ? 'I understand this site may not be who it claims' : null,
    dialogLine: dialogLine(level, [], 'site may not be who it claims'),
  }
  const lead = a.findings.filter((f) => f.level === level)
  const rest = a.findings.filter((f) => f.level !== level)
  return { level, findings: [...lead, finding, ...rest], counterparty: a.counterparty }
}

function originLine(flag: OriginFlag): string {
  switch (flag.kind) {
    case 'looks_like':
      return `Its address looks like ${flag.matched}, but it is not that site.`
    case 'verify_invalid':
      return 'WalletConnect could not confirm that this dApp is served from the domain it claims.'
    default:
      return unreachable(flag)
  }
}

/**
 * The OS confirmation dialog's risk lines: the lead finding's, then — when another finding says something else — the next
 * one's, at most two. A caution request on a flagged site kept only "site may not be who it claims".
 */
export function riskDialogLines(a: RiskAssessment): readonly string[] {
  const lines = a.findings.flatMap((f) => (f.dialogLine === null ? [] : [f.dialogLine]))
  return [...new Set(lines)].slice(0, 2)
}

// ── Grants: who may move what (shared by transactions and signatures) ──

type Allowance = Readonly<{
  token: string | null
  amount: bigint
  lapse: Lapse
  added: boolean
  /** An `approve` on a contract the registry does not know as a token: its amount may be an NFT's id (grant-calls). */
  maybeNft: boolean
}>

type GrantKind =
  | Readonly<{ kind: 'transaction' }>
  /** A permit: it takes effect once someone submits it before `deadline`. */
  | Readonly<{ kind: 'signature'; deadline: string | null }>
  /** Permit2's signature transfer: the spender takes it once. */
  | Readonly<{ kind: 'one_time'; deadline: string | null }>

/** Whose tokens a grant lets the spender move: the wallet's, a Safe's, or the user's CoW Shed account's. */
type Holder = 'wallet' | 'safe' | 'cow_shed'
const HOLDER_TEXT: Readonly<Record<Holder, string>> = { wallet: 'your wallet', safe: 'your Safe', cow_shed: 'your CoW Shed account' }

type Grant = Readonly<{ chainId: number | null; spender: string; allowances: readonly Allowance[]; how: GrantKind; holder: Holder }>

const TRANSACTION: GrantKind = { kind: 'transaction' }

const signatureLines = (how: GrantKind): readonly string[] =>
  how.kind === 'transaction' ? [] : [`The signature can be submitted ${deadlineText(how.deadline)}.`, SIGNATURE_FIXED]

function grantFindings(reg: RiskRegistry, g: Grant): readonly RiskFinding[] {
  if (isInternalContract(reg, g.spender)) return [internalFinding(reg, g.spender)]
  // An amount of 0 grants nothing — unless it may be NFT #0.
  const live = g.allowances.filter((a) => a.amount > 0n || a.maybeNft)
  const service = verifiedOf(reg, g.chainId, g.spender)
  const who = service === null ? g.spender : `${service.service} (${g.spender})`
  // A one-time transfer of nothing, or a batch of no tokens, removes nothing either: no "revocation" to show.
  if (live.length === 0) return g.how.kind === 'one_time' || g.allowances.length === 0 ? [] : [revocationFinding(reg, g, who)]
  // Unlimited in effect sets the level; the words say the amount as it is.
  const unlimited = live.some((a) => isEffectivelyUnlimited(reg, g.chainId, a.token, a.amount))
  const lines = live.map((a) => grantLine(reg, g, who, a))
  const signature = signatureLines(g.how)
  if (service === null) {
    return [unverifiedGrant(reg, g, live, unlimited, [...lines, 'Whoever controls this contract can use it.', ...signature, CONTINUE_ONLY_IF_TRUSTED])]
  }
  if (unlimited) return [verifiedUnlimitedGrant(reg, g, live, service, [...lines, ...signature, REVOKE_AFTERWARDS])]
  return [{ code: 'verified_bounded_grant', level: 'info', headline: `${service.service} (verified service)`, body: [...lines, ...signature], confirm: null, dialogLine: null }]
}

function grantLine(reg: RiskRegistry, g: Grant, who: string, a: Allowance): string {
  if (a.maybeNft && a.amount === 0n) {
    return `If ${a.token ?? 'this contract'} is an NFT collection, this lets ${who} transfer your NFT #0; if it is a token, it removes ${who}'s permission over it.`
  }
  const amount = isUnlimitedAllowance(a.amount)
    ? grantAmountText(reg, g.chainId, a.token, a.amount)
    : `up to ${amountText(reg, g.chainId, a.token, a.amount)}${a.added ? ' more' : ''}`
  if (g.how.kind === 'one_time') return `Lets ${who} take ${amount} from ${HOLDER_TEXT[g.holder]}, once.`
  const line = `Lets ${who} move ${amount} from ${HOLDER_TEXT[g.holder]}, ${lapseText(a.lapse)}.`
  return a.maybeNft ? `${line} If ${a.token ?? 'this contract'} is an NFT collection, it instead lets ${who} transfer your NFT #${a.amount.toString()}.` : line
}

/** The only token of a grant, when it names exactly one. */
function onlyToken(live: readonly Allowance[]): Allowance | null {
  const [first, ...rest] = live
  return first !== undefined && rest.length === 0 ? first : null
}

/** "unlimited" for 2^128 and up; "huge" for an amount that is only unlimited in effect. */
const sizeWord = (amount: bigint): string => (isUnlimitedAllowance(amount) ? 'unlimited' : 'huge')

function unverifiedGrant(reg: RiskRegistry, g: Grant, live: readonly Allowance[], unlimited: boolean, body: readonly string[]): RiskFinding {
  const only = onlyToken(live)
  const symbol = only === null ? null : knownTokenOf(reg, g.chainId, only.token)?.symbol ?? null
  const sym = only === null ? null : dialogSymbol(reg, g.chainId, only.token)
  const all = only !== null && isUnlimitedAllowance(only.amount)
  const confirm =
    only === null
      ? unlimited
        ? 'I understand this contract can take all of the tokens listed'
        : 'I understand this contract can take the tokens listed'
      : only.maybeNft
        ? 'I understand this contract can take this token or NFT from my wallet'
        : all
          ? `I understand this contract can take all my ${symbol ?? 'tokens of this kind'}`
          : `I understand this contract can take up to ${amountText(reg, g.chainId, only.token, only.amount)}`
  return {
    code: 'unverified_grant',
    level: 'critical',
    headline: unknownContract(reg),
    body,
    confirm,
    dialogLine: dialogLine(
      'critical',
      [unlimited && sym !== null && only !== null ? `unknown spender, ${sizeWord(only.amount)} ${sym}` : null, sym === null ? null : `unknown spender for ${sym}`],
      'unknown spender for your tokens',
    ),
  }
}

function verifiedUnlimitedGrant(reg: RiskRegistry, g: Grant, live: readonly Allowance[], service: VerifiedService, body: readonly string[]): RiskFinding {
  const only = onlyToken(live)
  const sym = only === null ? null : dialogSymbol(reg, g.chainId, only.token)
  const size = only === null ? 'unlimited' : sizeWord(only.amount)
  return {
    code: 'verified_unlimited_grant',
    level: 'caution',
    headline: `CAUTION — ${service.service} (verified service)`,
    body,
    confirm: null,
    dialogLine: dialogLine('caution', [sym === null ? null : `${size} ${sym} for ${service.service}`, `${size} permission for ${service.service}`], `${size} token permission`),
  }
}

function revocationFinding(reg: RiskRegistry, g: Grant, who: string): RiskFinding {
  return revocation(g.allowances.map((a) => `It sets the permission of ${who} over ${tokenLabel(reg, g.chainId, a.token)} to zero.`))
}

function revocation(body: readonly string[]): RiskFinding {
  return { code: 'revocation', level: 'info', headline: 'This removes a permission', body, confirm: null, dialogLine: null }
}

function internalFinding(reg: RiskRegistry, address: string): RiskFinding {
  return {
    code: 'internal_contract',
    level: 'critical',
    headline: `HIGH RISK — only ${reg.walletName} itself uses this contract`,
    body: [
      `${ethers.getAddress(address)} is one of ${reg.walletName}'s own contracts. ${reg.walletName} uses it by itself: a site never needs you to approve it, call it or sign for it.`,
      'A request for it is an attempt to move your funds.',
      CONTINUE_ONLY_IF_TRUSTED,
    ],
    confirm: 'I understand a website should never ask for this',
    dialogLine: dialogLine('critical', [`asks for ${reg.walletName}'s own contract`], `asks for a ${reg.walletName} contract`),
  }
}

// ── Operators and credit delegation ──────────────

type OperatorGrant = Readonly<{ chainId: number | null; fn: OperatorFunction | 'allowBySig'; contract: string; operator: string; approved: boolean; how: GrantKind }>

/** What an operator of each kind may do with what the user holds in `contract`. */
function operatorPower(reg: RiskRegistry, fn: OperatorGrant['fn'], chainId: number | null, contract: string): string {
  const where = verifiedOf(reg, chainId, contract)?.service ?? contract
  switch (fn) {
    case 'authorizeOperator':
    case 'revokeOperator':
      return `send all your ${knownTokenOf(reg, chainId, contract)?.symbol ?? `tokens of ${contract}`} — those you hold now and those you get later —`
    case 'allow':
    case 'allowBySig':
      return `withdraw what you supplied to ${where}, your collateral included, and borrow against it,`
    case 'setAuthorization':
      return `manage your positions on ${where}: withdraw your collateral and borrow in your name,`
    case 'setRelayerApproval':
      return `use your balances in ${where} and every token you approved to it,`
    case 'hope':
    case 'nope':
      return `move your balances inside ${where},`
    default:
      return unreachable(fn)
  }
}

function operatorFindings(reg: RiskRegistry, g: OperatorGrant): readonly RiskFinding[] {
  if (isInternalContract(reg, g.operator)) return [internalFinding(reg, g.operator)]
  const listed = verifiedOf(reg, g.chainId, g.operator)
  const service = listed !== null && listed.role === 'position_manager' ? listed : null
  const who = service === null ? g.operator : `${service.service} (${g.operator})`
  const where = verifiedOf(reg, g.chainId, g.contract)?.service ?? g.contract
  if (!g.approved) return [revocation([`It removes the access of ${who} to what you hold in ${where}.`])]
  const line = `Lets ${who} ${operatorPower(reg, g.fn, g.chainId, g.contract)} with no end date.`
  const signature = signatureLines(g.how)
  if (service === null) {
    return [
      {
        code: 'unverified_operator',
        level: 'critical',
        headline: unknownContract(reg),
        body: [line, 'Whoever controls this contract can do this at any time.', ...signature, CONTINUE_ONLY_IF_TRUSTED],
        confirm: 'I understand this contract can take what I hold there',
        dialogLine: dialogLine('critical', [], 'unknown operator over your funds'),
      },
    ]
  }
  return [
    {
      code: 'verified_operator',
      level: 'caution',
      headline: `CAUTION — ${service.service} (verified service)`,
      body: [line, ...signature, REVOKE_AFTERWARDS],
      confirm: null,
      dialogLine: dialogLine('caution', [`operator access for ${service.service}`], 'operator access to your funds'),
    },
  ]
}

type Delegation = Readonly<{ chainId: number | null; debtToken: string; delegatee: string; amount: bigint; how: GrantKind }>

/** Aave credit delegation: the delegatee borrows in the user's name, against the user's collateral. */
function delegationFindings(reg: RiskRegistry, d: Delegation): readonly RiskFinding[] {
  if (isInternalContract(reg, d.delegatee)) return [internalFinding(reg, d.delegatee)]
  const listed = verifiedOf(reg, d.chainId, d.delegatee)
  const service = listed !== null && listed.role === 'lending' ? listed : null
  const who = service === null ? d.delegatee : `${service.service} (${d.delegatee})`
  if (d.amount === 0n) return [revocation([`It removes the permission of ${who} to borrow in your name through the debt token ${d.debtToken}.`])]
  const unlimited = isEffectivelyUnlimited(reg, d.chainId, d.debtToken, d.amount)
  const amount = isUnlimitedAllowance(d.amount) ? 'any amount' : `up to ${unitsText(d.amount, 0)} base units`
  const line = `Lets ${who} borrow ${amount} in your name through the debt token ${d.debtToken}, against your collateral, with no end date — you owe what it borrows.`
  const signature = signatureLines(d.how)
  if (service === null) {
    return [
      {
        code: 'unverified_grant',
        level: 'critical',
        headline: unknownContract(reg),
        body: [line, 'Whoever controls this contract can borrow at any time.', ...signature, CONTINUE_ONLY_IF_TRUSTED],
        confirm: 'I understand this contract can borrow in my name',
        dialogLine: dialogLine('critical', [], 'unknown contract may borrow in your name'),
      },
    ]
  }
  if (!unlimited) return [{ code: 'verified_bounded_grant', level: 'info', headline: `${service.service} (verified service)`, body: [line, ...signature], confirm: null, dialogLine: null }]
  return [
    {
      code: 'verified_unlimited_grant',
      level: 'caution',
      headline: `CAUTION — ${service.service} (verified service)`,
      body: [line, ...signature, REVOKE_AFTERWARDS],
      confirm: null,
      dialogLine: dialogLine('caution', [`${sizeWord(d.amount)} borrowing for ${service.service}`], 'unlimited borrowing in your name'),
    },
  ]
}

// ── Calls: transactions, and the calls a signature runs ──

const NFT_ROLES: ReadonlySet<VerifiedRole> = new Set(['nft_marketplace', 'nft_conduit'])
const DECREASE_ALLOWANCE = '0xa457c2d7'
/**
 * Coin sent to a registry token that the token takes for itself: a wrap (`deposit()`), or Lido's stake
 * (`submit(address referral)`) — the main staking flow read as "you send ETH to a contract the wallet does not recognise"
 *.
 */
const COIN_DEPOSIT_CALLS: ReadonlySet<string> = new Set(['0xd0e30db0', '0xa1903eab'])
/**
 * A registry token's own calls that move none of the wallet's tokens — a wrap, an unwrap (`withdraw(uint256)`), Lido's
 * stake, governance delegation (`delegate`, `delegateByType`, `delegateBySig`): nothing to say.
 */
const KNOWN_TOKEN_CALLS: ReadonlySet<string> = new Set([...COIN_DEPOSIT_CALLS, '0x2e1a7d4d', '0x5c19a95c', '0xdc937e1c', '0xc3cda520'])
/** How deep a self-call batch inside a batch is read. */
const MULTICALL_DEPTH = 3

/**
 * Who runs a call, which decides how loud what it sends is:
 * - `transaction`: the wallet's own transaction — its screens print a standard transfer's recipient;
 * - `batch`: one call of a self-call batch the wallet sends — no screen prints it;
 * - `safe`: a call a Safe the user co-signs makes — the Safe's funds, signed as typed data;
 * - `meta`: a call signed as the user's own (Polygon's native meta-transaction) — anyone can relay it, at any time;
 * - `cow_shed`: a call the user's own CoW Shed account makes — what a cross-chain CoW order paid it, sent on.
 */
type CallContext = 'transaction' | 'batch' | 'safe' | 'meta' | 'cow_shed'

/** A call; `data` null for a plain coin transfer. `safe` is the account running it: the Safe, or the CoW Shed account. */
type Call = Readonly<{ chainId: number | null; to: string; valueWei: bigint; data: string | null; wallet: string | null; context: CallContext; safe: string | null }>
type DataCall = Call & Readonly<{ data: string }>

function transactionRisk(reg: RiskRegistry, raw: unknown, chainId: number | null, wallet: string | null): RiskAssessment {
  const tx = readDappTransaction(raw)
  if (!tx.ok) return NO_RISK
  const { to, valueWei, data } = tx.value
  const service = verifiedOf(reg, chainId, to)
  const counterparty = service === null ? null : { address: ethers.getAddress(to), service: service.service }
  return assessmentOf(callRisk(reg, { chainId, to, valueWei, data, wallet, context: 'transaction', safe: null }), counterparty)
}

/**
 * A call's findings: any call of — or coin sent to — one of the wallet's own contracts; what its calldata grants, sends or does;
 * and coin sent to a contract the wallet does not know, whatever the calldata. A plain coin transfer from the
 * wallet says nothing (the engine cannot tell a wallet from a contract); one a Safe makes is named.
 */
function callRisk(reg: RiskRegistry, call: Call): readonly RiskFinding[] {
  if (isInternalContract(reg, call.to)) return [internalFinding(reg, call.to)]
  if (call.data === null) {
    if (call.context !== 'safe' && call.context !== 'cow_shed') return []
    // Coin the user's CoW Shed account sends the user goes home.
    if (call.valueWei === 0n || (call.context === 'cow_shed' && sameAddress(call.to, call.wallet))) return []
    return sentFindings(reg, call, { coin: call.valueWei, to: call.to })
  }
  const value = valueFinding(reg, call)
  const found = dataFindings(reg, { ...call, data: call.data }, MULTICALL_DEPTH)
  // The value finding already says the contract is unknown: "an unknown function" on it adds nothing.
  return distinct(value === null ? found : [...found.filter((f) => f.code !== 'unknown_function'), value])
}

function dataFindings(reg: RiskRegistry, call: DataCall, depth: number): readonly RiskFinding[] {
  const selector = selectorOf(call.data)
  if (call.context === 'safe' && selector !== null && SAFE_ADMIN.has(selector) && (sameAddress(call.to, call.safe) || call.to === ethers.ZeroAddress)) {
    return [safeOwnerChange(call)]
  }
  const grant = readGrantCall(reg, call)
  if (grant !== null) return grantCallFindings(reg, call.chainId, grant, call.context === 'meta' ? { kind: 'signature', deadline: null } : TRANSACTION, holderOf(call.context))
  const transfer = readTransferCall(reg, call)
  if (transfer !== null) return transferFindings(reg, call, transfer)
  if (selector === DECREASE_ALLOWANCE) return []
  if (selector !== null && KNOWN_TOKEN_CALLS.has(selector) && knownTokenOf(reg, call.chainId, call.to) !== null) return []
  const batch = multicallOf(call.data)
  if (batch !== null) {
    if (batch.kind === 'unreadable' || depth === 0) return [unreadableBatch(reg, call)]
    // A self-call batch runs each call as the user's own: one approve inside it is an approve.
    const inner: DataCall = { ...call, valueWei: 0n, context: call.context === 'transaction' ? 'batch' : call.context }
    const found = batch.calls.flatMap((data) => dataFindings(reg, { ...inner, data }, depth - 1))
    // Several functions the wallet cannot read on one contract say it once.
    const firstUnknown = found.findIndex((f) => f.code === 'unknown_function')
    return found.filter((f, i) => f.code !== 'unknown_function' || i === firstUnknown)
  }
  return unknownFunction(reg, call)
}

/** The same finding twice (one approve in a batch twice) is said once. */
function distinct(findings: readonly RiskFinding[]): readonly RiskFinding[] {
  const seen = new Set<string>()
  return findings.filter((f) => {
    const key = JSON.stringify([f.code, f.headline, f.body])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const holderOf = (context: CallContext): Holder => (context === 'safe' || context === 'cow_shed' ? context : 'wallet')

function grantCallFindings(reg: RiskRegistry, chainId: number | null, grant: GrantCall, how: GrantKind, holder: Holder): readonly RiskFinding[] {
  switch (grant.kind) {
    case 'erc20': {
      const added = grant.fn === 'increaseAllowance' || grant.fn === 'increaseApproval'
      if (grant.amount === 0n && added) return []
      // ERC-721 shares `approve`'s selector: on a contract the registry does not know as a token, the amount may be an
      // NFT's id — `approve(x, 0)` gives NFT #0 away, it revokes nothing.
      const maybeNft = grant.fn === 'approve' && !grant.tokenKnown
      return grantFindings(reg, { chainId, spender: grant.spender, allowances: [{ token: grant.token, amount: grant.amount, lapse: NEVER, added, maybeNft }], how, holder })
    }
    case 'permit2':
      return grantFindings(reg, {
        chainId,
        spender: grant.spender,
        allowances: [{ token: grant.token, amount: grant.amount, lapse: permit2Lapse(grant.expiration), added: false, maybeNft: false }],
        how,
        holder,
      })
    case 'nft_operator':
      return nftOperator(reg, chainId, grant)
    case 'operator':
      return operatorFindings(reg, { chainId, fn: grant.fn, contract: grant.contract, operator: grant.operator, approved: grant.approved, how })
    case 'credit_delegation':
      return delegationFindings(reg, { chainId, debtToken: grant.debtToken, delegatee: grant.delegatee, amount: grant.amount, how })
    default:
      return unreachable(grant)
  }
}

function nftOperator(reg: RiskRegistry, chainId: number | null, grant: Extract<GrantCall, Readonly<{ kind: 'nft_operator' }>>): readonly RiskFinding[] {
  const { operator, collection } = grant
  if (isInternalContract(reg, operator)) return [internalFinding(reg, operator)]
  const listed = verifiedOf(reg, chainId, operator)
  const service = listed !== null && NFT_ROLES.has(listed.role) ? listed : null
  const who = service === null ? operator : `${service.service} (${operator})`
  if (!grant.approved) return [revocation([`It removes the access of ${who} to every NFT you hold of ${collection}.`])]
  const line = `Lets ${who} transfer every NFT you hold of ${collection} — those you hold now and those you get later — with no end date.`
  if (service === null) {
    return [
      {
        code: 'unverified_nft_operator',
        level: 'critical',
        headline: unknownContract(reg),
        body: [line, 'Whoever controls this contract can take them at any time.', CONTINUE_ONLY_IF_TRUSTED],
        confirm: 'I understand this contract can transfer every NFT of this collection',
        dialogLine: dialogLine('critical', [], 'unknown operator for all your NFTs'),
      },
    ]
  }
  return [
    {
      code: 'verified_nft_operator',
      level: 'caution',
      headline: `CAUTION — ${service.service} (verified service)`,
      body: [line, REVOKE_AFTERWARDS],
      confirm: null,
      dialogLine: dialogLine('caution', [`all NFTs of a collection to ${service.service}`, `NFT access for ${service.service}`], 'access to all NFTs of a collection'),
    },
  ]
}

/**
 * Coin sent to a contract the wallet does not know; null otherwise. A verified service is exempt, and a registry token only
 * for what it takes coin for (a wrap, Lido's stake): coin sent with any other function of a token is neither.
 */
function valueFinding(reg: RiskRegistry, call: Call): RiskFinding | null {
  if (call.valueWei === 0n || verifiedOf(reg, call.chainId, call.to) !== null) return null
  const to = ethers.getAddress(call.to)
  const native = nativeAmountText(reg, call.chainId, call.valueWei)
  const symbol = native.split(' ').at(-1) ?? ''
  const token = knownTokenOf(reg, call.chainId, call.to)
  const selector = call.data === null ? null : selectorOf(call.data)
  if (token !== null) {
    if (selector !== null && COIN_DEPOSIT_CALLS.has(selector)) return null
    // A token the wallet knows: said as such, not as the "claim" scam's contract — and a function the wallet reads (a delegation, a
    // transfer) as one that takes no coin, not as one it cannot read.
    const read = call.data !== null && selector !== null && (KNOWN_TOKEN_CALLS.has(selector) || readGrantCall(reg, { ...call, data: call.data }) !== null || readTransferCall(reg, { ...call, data: call.data }) !== null)
    const how = read ? 'a function that takes no coin' : `a function ${reg.walletName} cannot read`
    return {
      code: 'value_to_unknown_contract',
      level: 'caution',
      headline: `CAUTION — you send ${native} to ${token.symbol} with ${how}`,
      body: [`It sends ${native} to ${token.symbol} (${to}), a token ${reg.walletName} knows, with ${how}. A token rarely needs coin sent to it.`],
      confirm: null,
      dialogLine: dialogLine(
        'caution',
        // "…, which takes no coin" fits every registry symbol in the 53 characters.
        [/^[A-Z]{2,6}$/.test(symbol) ? `sends ${symbol} to ${token.symbol}${read ? ', which takes no coin' : ' with an unknown call'}` : null],
        read ? 'sends coins with a call taking no coin' : 'sends coins with an unknown call',
      ),
    }
  }
  return {
    code: 'value_to_unknown_contract',
    level: 'caution',
    headline: `CAUTION — you send ${native} to a contract ${reg.walletName} does not recognise`,
    body: [`${to} is not on ${reg.walletName}'s list of verified services, and this call sends it ${native}.`, 'Sites that promise a reward for "claiming" often ask for exactly this.'],
    confirm: null,
    dialogLine: dialogLine('caution', [/^[A-Z]{2,6}$/.test(symbol) ? `sends ${symbol} to an unknown contract` : null], 'sends coins to an unknown contract'),
  }
}

/**
 * The smallest number an argument word holds when it names an address rather than an amount (a rough line: 2^96 is
 * 79 billion whole tokens at 18 decimals; a vanity address with eight or more leading zero bytes reads as an amount).
 */
const ADDRESS_WORD_FROM = 1n << 96n
const ADDRESS_WORD_BELOW = 1n << 160n

/** The most argument words read for addresses — the head and what dynamic arguments carry after it. */
const NAMED_WORDS = 32

/** The argument words of a call that look like addresses other than the wallet's (its first 32 words). */
function namedAddresses(data: string, wallet: string | null): readonly string[] {
  const count = Math.min(NAMED_WORDS, Math.floor((data.length - 10) / 64))
  const words = count > 0 ? argumentWords(data, count) ?? [] : []
  const addresses = words.filter((w) => w >= ADDRESS_WORD_FROM && w < ADDRESS_WORD_BELOW).map((w) => ethers.getAddress(`0x${w.toString(16).padStart(40, '0')}`))
  return [...new Set(addresses)].filter((a) => !sameAddress(a, wallet))
}

/**
 * A function the wallet cannot read: nothing on a verified service; on a token the wallet knows, a neutral line — or a caution
 * when it names another address (a transfer by another name); a caution on any other contract.
 */
function unknownFunction(reg: RiskRegistry, call: DataCall): readonly RiskFinding[] {
  const service = verifiedOf(reg, call.chainId, call.to)
  if (service !== null) return call.context === 'cow_shed' ? [unreadHookCall(reg, call, service)] : []
  const to = ethers.getAddress(call.to)
  const selector = selectorOf(call.data)
  const fn = selector === null ? 'a function it cannot name' : `function ${selector}`
  const token = knownTokenOf(reg, call.chainId, to)
  if (token !== null) {
    const named = namedAddresses(call.data, call.wallet)
    if (named.length === 0) {
      return [
        {
          code: 'unknown_function',
          level: 'info',
          headline: `${reg.walletName} does not recognise this function`,
          body: [`It calls ${fn} on ${token.symbol} (${to}), a token ${reg.walletName} knows; ${reg.walletName} cannot tell what this function does.`],
          confirm: null,
          dialogLine: null,
        },
      ]
    }
    return [
      {
        code: 'unknown_function',
        level: 'caution',
        headline: `CAUTION — ${reg.walletName} does not recognise this ${token.symbol} function`,
        body: [
          `It calls ${fn} on ${token.symbol} (${to}) and names ${named.join(', ')}. ${reg.walletName} cannot tell whether it sends your ${token.symbol} there.`,
          'Continue only if you know this site and expected this.',
        ],
        confirm: null,
        dialogLine: dialogLine('caution', [`unknown ${token.symbol} function names another address`], 'unknown token function names another address'),
      },
    ]
  }
  return [
    {
      code: 'unknown_function',
      level: 'caution',
      headline: `CAUTION — ${reg.walletName} does not recognise this contract`,
      body: [`It calls ${fn} on ${to}, which is not on ${reg.walletName}'s list of verified services, so ${reg.walletName} cannot tell what it does.`, 'Continue only if you know this site and expected this.'],
      confirm: null,
      dialogLine: dialogLine('caution', [], 'unknown function on an unknown contract'),
    },
  ]
}

/**
 * A call of the user's CoW Shed account to a verified service that the wallet cannot read: for a cross-chain swap, the
 * bridge deposit — its calldata names where the tokens arrive, which the wallet does not decode. Calm, it let a site bridge
 * the user's swap to its own address on another chain.
 */
function unreadHookCall(reg: RiskRegistry, call: DataCall, service: VerifiedService): RiskFinding {
  const selector = selectorOf(call.data)
  return {
    code: 'unknown_function',
    level: 'caution',
    headline: `CAUTION — ${reg.walletName} cannot read where ${service.service} sends your funds`,
    body: [
      `Your CoW Shed account calls ${selector === null ? 'a function' : `function ${selector}`} on ${service.service} (${ethers.getAddress(call.to)}), a real service, but ${reg.walletName} cannot read where it sends your tokens — for a bridge, the address and the network they arrive on.`,
      'Check the destination on the site before you sign.',
    ],
    confirm: null,
    dialogLine: dialogLine('caution', [`unreadable call to ${service.service}`], `a call ${reg.walletName} cannot read`),
  }
}

/**
 * A batch the wallet cannot read whole (too deep, too many calls, or not decodable): a caution on a verified service, critical
 * on anything else — never "an unknown function".
 */
function unreadableBatch(reg: RiskRegistry, call: DataCall): RiskFinding {
  const service = verifiedOf(reg, call.chainId, call.to)
  if (service !== null) {
    return {
      code: 'unreadable_batch',
      level: 'caution',
      headline: `CAUTION — ${reg.walletName} cannot read every call of this ${service.service} batch`,
      body: [`It runs a batch of calls on ${service.service} (${ethers.getAddress(call.to)}), a real service, that ${reg.walletName} cannot read whole.`, 'Check what it does on the site before you continue.'],
      confirm: null,
      dialogLine: dialogLine('caution', [`batch ${reg.walletName} cannot read on ${service.service}`], `a batch ${reg.walletName} cannot read`),
    }
  }
  return {
    code: 'unreadable_batch',
    level: 'critical',
    headline: `HIGH RISK — ${reg.walletName} cannot read every call of this batch`,
    body: [`It runs a batch of calls on ${ethers.getAddress(call.to)} that ${reg.walletName} cannot read whole, so it cannot tell what they allow.`, CONTINUE_ONLY_IF_TRUSTED],
    confirm: `I understand ${reg.walletName} cannot read what this batch does`,
    dialogLine: dialogLine('critical', [], `a batch ${reg.walletName} cannot read`),
  }
}

// ── What a call sends ─────────────────────────

/** What a transfer moves, in words: an amount of a token, an NFT, a share of a vault. */
function transferWhat(reg: RiskRegistry, chainId: number | null, t: TransferCall): string {
  const amount = t.amount ?? 0n
  switch (t.what) {
    case 'token':
      return amountText(reg, chainId, t.contract, amount)
    case 'token_or_nft': {
      const known = knownTokenOf(reg, chainId, t.contract)
      return known !== null ? amountText(reg, chainId, t.contract, amount) : `${unitsText(amount, 0)} base units — or NFT #${amount.toString()} — of ${t.contract}`
    }
    case 'nft':
      return `NFT #${(t.id ?? 0n).toString()} of ${t.contract}`
    case 'multi_token':
      return `${unitsText(amount, 0)} of token #${(t.id ?? 0n).toString()} of ${t.contract}`
    case 'multi_token_batch':
      return `several tokens of ${t.contract}`
    case 'shares':
      return `${unitsText(amount, 0)} shares of ${knownTokenOf(reg, chainId, t.contract)?.symbol ?? t.contract}`
    case 'vault_assets':
      return `${unitsText(amount, 0)} base units of what the vault ${t.contract} holds for you`
    case 'vault_shares':
      return `what ${unitsText(amount, 0)} of your shares of the vault ${t.contract} are worth`
    default:
      return unreachable(t.what)
  }
}

type Sent = Readonly<{ coin: bigint; to: string }> | Readonly<{ transfer: TransferCall }>

/** What a call sends, by who runs it: named in a batch, a caution from a Safe, a signature that sends money as the user's own. */
function transferFindings(reg: RiskRegistry, call: DataCall, t: TransferCall): readonly RiskFinding[] {
  // Moved to the account that sends it, it goes nowhere — and from the user's CoW Shed account to the user, home; nothing
  // of a token moves nothing (a transferFrom's 0 may be NFT #0).
  if (sameAddress(t.to, call.context === 'safe' || call.context === 'cow_shed' ? call.safe : call.wallet)) return []
  if (call.context === 'cow_shed' && sameAddress(t.to, call.wallet)) return []
  if (t.amount === 0n && (t.what === 'token' || t.what === 'shares')) return []
  // The wallet's own transaction: its screens print a standard transfer's recipient (the decoder's line).
  if (call.context === 'transaction' && t.shown) return []
  return sentFindings(reg, call, { transfer: t })
}

function sentFindings(reg: RiskRegistry, call: Call, sent: Sent): readonly RiskFinding[] {
  const what = 'coin' in sent ? nativeAmountText(reg, call.chainId, sent.coin) : transferWhat(reg, call.chainId, sent.transfer)
  const to = 'coin' in sent ? ethers.getAddress(sent.to) : sent.transfer.to
  // Whose funds an account's call sends: its own, or — a transferFrom through an allowance — the wallet's or another's
  //.
  const from = 'coin' in sent ? null : sent.transfer.from
  const source = (account: string): string => (from === null || sameAddress(from, call.safe) ? account : sameAddress(from, call.wallet) ? 'your wallet' : from)
  switch (call.context) {
    case 'transaction':
    case 'batch':
      return [{ code: 'call_transfer', level: 'info', headline: 'This sends funds from your wallet', body: [`It sends ${what} to ${to}.`], confirm: null, dialogLine: null }]
    case 'safe':
      return [
        {
          code: 'call_transfer',
          level: 'caution',
          headline: 'CAUTION — this Safe transaction sends funds',
          body: [`It sends ${what} from ${source('your Safe')} to ${to}.`, 'Check the address before you sign: a signature cannot be taken back once the Safe has enough of them.'],
          confirm: null,
          dialogLine: dialogLine('caution', [], 'Safe sends funds to another address'),
        },
      ]
    case 'cow_shed':
      return [
        {
          code: 'call_transfer',
          level: 'caution',
          headline: 'CAUTION — your CoW Shed account sends funds',
          body: [`It sends ${what} from ${source('your CoW Shed account')} to ${to}.`, 'Check the address before you sign.'],
          confirm: null,
          dialogLine: dialogLine('caution', [], 'CoW Shed account sends funds elsewhere'),
        },
      ]
    case 'meta': {
      const token = 'coin' in sent ? null : sent.transfer.what === 'token' || sent.transfer.what === 'token_or_nft' ? sent.transfer.contract : null
      return [signedTransfer(reg, { chainId: call.chainId, what, token, to, window: 'at any time: it has no deadline', receive: false })]
    }
    default:
      return unreachable(call.context)
  }
}

// ── Safe transactions ─────────────────────────────────

/** The Safe's own functions that change who controls it: owners, threshold, modules, guards, fallback handler. */
const SAFE_ADMIN: ReadonlySet<string> = new Set([
  '0x0d582f13',
  '0xf8dc5dd9',
  '0xe318b52b',
  '0x694e80c3',
  '0x610b5925',
  '0xe19a9dd9',
  '0xf08a0323',
  '0xe068df37',
  // changeMasterCopy (Safe ≤ 1.2): replaces the Safe's code.
  '0x7de7edef',
])

function safeOwnerChange(call: DataCall): RiskFinding {
  return {
    code: 'safe_owner_change',
    level: 'critical',
    headline: 'HIGH RISK — this changes who controls your Safe',
    body: [
      `It calls ${selectorOf(call.data) ?? 'a function'} on your Safe ${call.safe ?? ''}: it adds, removes or swaps an owner, changes the threshold, or installs a module, guard or handler — any of which can hand the Safe to someone else.`,
      CONTINUE_ONLY_IF_TRUSTED,
    ],
    confirm: 'I understand this changes who controls my Safe',
    dialogLine: dialogLine('critical', [], 'changes who controls your Safe'),
  }
}

function safeRisk(reg: RiskRegistry, chainId: number, grant: Extract<TypedGrant, Readonly<{ kind: 'safe_tx' }>>, wallet: string | null, prices: UsdPrices): readonly RiskFinding[] {
  const calls = grant.calls.flatMap((call) => safeCallRisk(reg, chainId, call, grant.safe, wallet))
  const unreadable: readonly RiskFinding[] = grant.unreadable
    ? [
        {
          code: 'unreadable_batch',
          level: 'critical',
          headline: `HIGH RISK — ${reg.walletName} cannot read every call of this Safe batch`,
          body: [`It runs a batch of calls from your Safe that ${reg.walletName} cannot read whole, so it cannot tell what they do with the Safe.`, CONTINUE_ONLY_IF_TRUSTED],
          confirm: `I understand ${reg.walletName} cannot read what this Safe batch does`,
          dialogLine: dialogLine('critical', [], `a Safe batch ${reg.walletName} cannot read`),
        },
      ]
    : []
  return distinct([...unreadable, ...calls, ...(grant.refund === null ? [] : [safeRefund(reg, chainId, grant.refund, prices)])])
}

/** One call of a Safe transaction: a delegatecall runs its target's code as the Safe; a call reads as the Safe's own. */
function safeCallRisk(reg: RiskRegistry, chainId: number, call: SafeCall, safe: string | null, wallet: string | null): readonly RiskFinding[] {
  if (!call.delegatecall) return callRisk(reg, { chainId, to: call.to, valueWei: call.valueWei, data: call.data === '0x' ? null : call.data, wallet, context: 'safe', safe })
  if (isInternalContract(reg, call.to)) return [internalFinding(reg, call.to)]
  return [
    {
      code: 'safe_delegatecall',
      level: 'critical',
      headline: "HIGH RISK — this runs another contract's code as your Safe",
      body: [
        `It makes your Safe run the code of ${call.to} as its own (a delegatecall): that code can do anything with the Safe — take everything in it and change its owners.`,
        CONTINUE_ONLY_IF_TRUSTED,
      ],
      confirm: 'I understand this contract gets full control of the Safe',
      dialogLine: dialogLine('critical', [], "Safe runs another contract's code"),
    },
  ]
}

/**
 * What `execTransaction` itself may use on top of the inner call, generously: with a refund (`gasPrice > 0`) Safe runs the
 * inner call with exactly `safeTxGas`, so "gas used" is at most `safeTxGas` plus this.
 */
const SAFE_EXEC_OVERHEAD_GAS = 500_000n
/** A refund in the chain's coin above this many wei (0.01 of an 18-decimal coin) is critical. */
const COIN_REFUND_BOUND = 10n ** 16n
/** A refund in a token worth more than this many dollars — or that the wallet cannot value — is critical. */
const TOKEN_REFUND_BOUND_USD = 5

/**
 * Safe pays `(gas used + baseGas) × gasPrice` back out of the Safe to `refundReceiver` (the submitter when zero) — in the
 * chain's coin at the submitter's own gas price, which the submitter picks (capped by `gasPrice`), and in a token at
 * `gasPrice` itself. Neither caps `baseGas`: a phishing site that submits the last signature collects `baseGas ×
 * gasPrice`. Its worst case — `safeTxGas` plus `execTransaction`'s own gas and `baseGas`, at `gasPrice` — is
 * said, and above a small bound it is critical.
 */
function safeRefund(reg: RiskRegistry, chainId: number, r: SafeRefund, prices: UsdPrices): RiskFinding {
  const receiver = r.refundReceiver === ethers.ZeroAddress ? 'whoever submits it' : r.refundReceiver
  const worst = (r.safeTxGas + SAFE_EXEC_OVERHEAD_GAS + r.baseGas) * r.gasPrice
  const coin = r.gasToken === ethers.ZeroAddress
  // Past a uint256 no balance pays it: said so, not formatted, without the formula's 78-digit numbers.
  const beyond = worst > ethers.MaxUint256
  const usd = coin || beyond ? null : fungibleUsdValue(reg, chainId, r.gasToken, worst, prices)
  const large = beyond || (coin ? worst > COIN_REFUND_BOUND : usd === null || usd > TOKEN_REFUND_BOUND_USD)
  const line = beyond
    ? `The Safe pays back more than any balance holds for gas, to ${receiver}.`
    : `The Safe pays back up to ${coin ? nativeAmountText(reg, chainId, worst) : amountText(reg, chainId, r.gasToken, worst)} for gas — (gas used + ${unitsText(r.baseGas, 0)}) × ${unitsText(r.gasPrice, 0)} — to ${receiver}.`
  if (!large) {
    return {
      code: 'safe_refund',
      level: 'caution',
      headline: 'CAUTION — this Safe transaction pays its gas back to someone',
      body: [line],
      confirm: null,
      dialogLine: dialogLine('caution', [], 'Safe pays a gas refund to another address'),
    }
  }
  return {
    code: 'safe_refund',
    level: 'critical',
    headline: 'HIGH RISK — this Safe transaction pays a large gas refund',
    body: [line, 'Whoever submits it can collect this, set by the numbers in the signature, not by what the gas really cost.', CONTINUE_ONLY_IF_TRUSTED],
    confirm: 'I understand the Safe may pay this refund to someone else',
    dialogLine: dialogLine('critical', [], 'Safe may pay a large gas refund'),
  }
}

// ── Typed data ──────────────────────────────────────────────

type TypedInput = Readonly<{ raw: unknown; chainId: number | null; prices: UsdPrices; wallet: string | null; attestedHost: string | null }>

function typedDataRisk(reg: RiskRegistry, p: TypedInput): RiskAssessment {
  if (p.chainId === null) return NO_RISK
  const chainId = p.chainId
  const read = describeTypedData(reg, p.raw, chainId, p.prices)
  if (!read.ok) return NO_RISK
  const s = read.value
  if (s.verifyingContract !== null && isInternalContract(reg, s.verifyingContract)) return assessmentOf([internalFinding(reg, s.verifyingContract)], null)
  // The same reading describeTypedData made: the signed type's declared fields.
  const typed = readTypedData(p.raw, chainId)
  const grant = typed.ok ? readTypedGrant(typed.value) : null
  const findings = [
    ...approvalRisk(reg, s, chainId),
    ...witnessRisk(reg, s, chainId),
    ...authorizationRisk(reg, s, chainId),
    ...orderRisk(reg, s.orders, p.prices),
    ...(grant === null ? [] : typedGrantRisk(reg, { grant, s, chainId, prices: p.prices, wallet: p.wallet, attestedHost: p.attestedHost })),
  ]
  const recognised = s.approval !== null || s.authorization !== null || s.orders.length > 0 || grant !== null || PERMIT_TYPES.has(s.primaryType) || AUTHORIZATION_TYPES.has(s.primaryType)
  return assessmentOf(recognised ? findings : unknownSignature(reg, chainId, s.verifyingContract), null)
}

/**
 * A signature no network binds: neither a chainId nor a salt that is the request's chain id (Polygon's USDT0 and its
 * MetaTransaction tokens bind the chain by salt). Any other salt binds nothing the wallet can tell.
 */
function unbound(s: TypedDataSummary, chainId: number): boolean {
  if (s.chainId !== null) return false
  if (s.salt === null) return true
  try {
    return BigInt(s.salt) !== BigInt(chainId)
  } catch {
    return true
  }
}

function approvalRisk(reg: RiskRegistry, s: TypedDataSummary, chainId: number): readonly RiskFinding[] {
  const a = s.approval
  if (a === null) return PERMIT_TYPES.has(s.primaryType) ? [unreadablePermit(reg, s.primaryType)] : []
  if (isInternalContract(reg, a.spender)) return [internalFinding(reg, a.spender)]
  if (a.kind === 'permit2' && !isPermit2Contract(chainId, s.verifyingContract)) return [permit2NotOfficial(reg, s.verifyingContract)]
  if (unbound(s, chainId)) return [unboundFinding('permission')]
  const oneTime = a.kind === 'permit2' && a.allowances.every((x) => x.expiration === undefined)
  return grantFindings(reg, {
    chainId,
    spender: a.spender,
    allowances: a.allowances.map((x) => ({
      token: x.token,
      amount: BigInt(x.amount),
      lapse: x.expiration === undefined ? NEVER : permit2Lapse(BigInt(x.expiration)),
      added: false,
      maybeNft: false,
    })),
    how: oneTime ? { kind: 'one_time', deadline: a.deadline } : { kind: 'signature', deadline: a.deadline },
    holder: 'wallet',
  })
}

/** Permit2's witness types: the permission is one leg of an order (UniswapX, LI.FI) whose other leg the wallet cannot read. */
const WITNESS_TYPES: ReadonlySet<string> = new Set(['PermitWitnessTransferFrom', 'PermitBatchWitnessTransferFrom'])

const termsUnread = (reg: RiskRegistry, reason: string): RiskFinding => ({
  code: 'order_terms_unread',
  level: 'caution',
  headline: `CAUTION — ${reg.walletName} cannot tell what you receive for this`,
  body: [reason, 'Check what you receive on the site before you sign.'],
  confirm: null,
  dialogLine: dialogLine('caution', [], `${reg.walletName} cannot read what you receive`),
})

/**
 * A Permit2 witness transfer to a verified spender reads its grant calmly — and the order it pays for is unread: what
 * comes back may be 1 wei. To an unverified spender the grant is already critical.
 */
function witnessRisk(reg: RiskRegistry, s: TypedDataSummary, chainId: number): readonly RiskFinding[] {
  const a = s.approval
  if (a === null || a.kind !== 'permit2' || !WITNESS_TYPES.has(s.primaryType) || !isPermit2Contract(chainId, s.verifyingContract) || unbound(s, chainId)) return []
  const service = verifiedOf(reg, chainId, a.spender)
  if (service === null) return []
  return [termsUnread(reg, `This permission is one part of an order: ${service.service} takes these tokens and pays you what the order says, and ${reg.walletName} cannot read that part.`)]
}

/**
 * EIP-3009. `TransferWithAuthorization`: anyone submits it, and the tokens land in `to` with no call of its — no verified
 * contract credits a bare transfer to the sender, so to any contract on the list it is critical, as to anyone else
 *. `ReceiveWithAuthorization`: only `to` can submit it, inside its own function — to a verified
 * contract, a caution.
 */
function authorizationRisk(reg: RiskRegistry, s: TypedDataSummary, chainId: number): readonly RiskFinding[] {
  const auth = s.authorization
  if (auth === null) return AUTHORIZATION_TYPES.has(s.primaryType) ? [unreadablePermit(reg, s.primaryType)] : []
  if (unbound(s, chainId)) return [unboundFinding('signature')]
  const value = BigInt(auth.value)
  if (value === 0n) return []
  const window = lapseText({ kind: 'at', seconds: BigInt(auth.validBefore) })
  return [signedTransfer(reg, { chainId, what: amountText(reg, chainId, auth.token, value), token: auth.token, to: auth.to, window, receive: s.primaryType === 'ReceiveWithAuthorization' })]
}

type SignedTransfer = Readonly<{ chainId: number | null; what: string; token: string | null; to: string; window: string; receive: boolean }>

/** A signature that sends money: once submitted it leaves the wallet, whatever happens next. */
function signedTransfer(reg: RiskRegistry, t: SignedTransfer): RiskFinding {
  const sym = t.token === null ? null : dialogSymbol(reg, t.chainId, t.token)
  const service = verifiedOf(reg, t.chainId, t.to)
  if (service !== null && t.receive) {
    return {
      code: 'verified_authorization_transfer',
      level: 'caution',
      headline: `CAUTION — this signature sends money to ${service.service} (verified service)`,
      body: [
        `It sends ${t.what} to ${service.service} (${t.to}), ${t.window}. Only ${service.service} can submit it, inside one of its own functions.`,
        'Reject it if you did not mean to send it.',
      ],
      confirm: null,
      dialogLine: dialogLine('caution', [sym === null ? null : `signature sends ${sym} to ${service.service}`, `signature sends money to ${service.service}`], 'this signature sends money'),
    }
  }
  if (service !== null) {
    return {
      code: 'authorization_to_pass_through',
      level: 'critical',
      headline: 'HIGH RISK — this signature sends money to a contract that will not credit it to you',
      body: [
        `It sends ${t.what} to ${service.service} (${t.to}) once someone submits it, ${t.window}.`,
        `${service.service} is a real service, but it does not hold tokens for you: what is sent to it this way is not credited to you, and you may not get it back — someone else may be able to take it.`,
        CONTINUE_ONLY_IF_TRUSTED,
      ],
      confirm: `I understand this signature sends ${t.what} to a contract that will not credit it to me`,
      dialogLine: dialogLine('critical', [sym === null ? null : `signature sends ${sym}, not credited to you`], 'signature sends money, not credited to you'),
    }
  }
  return {
    code: 'unverified_authorization_transfer',
    level: 'critical',
    headline: 'HIGH RISK — this signature sends money',
    body: [`This signature is not a sign-in: it sends ${t.what} to ${t.to} as soon as anyone submits it, ${t.window}.`, CONTINUE_ONLY_IF_TRUSTED],
    confirm: `I understand this signature sends ${t.what}`,
    dialogLine: dialogLine('critical', [sym === null ? null : `signature sends ${sym} to another address`], 'this signature sends money'),
  }
}

/** The signed types of typed-grants: operators, credit delegation, meta-transactions, Safe transactions, orders, v2. */
function typedGrantRisk(reg: RiskRegistry, 
  p: Readonly<{ grant: TypedGrant; s: TypedDataSummary; chainId: number; prices: UsdPrices; wallet: string | null; attestedHost: string | null }>,
): readonly RiskFinding[] {
  const { grant, s, chainId } = p
  // A reader knows a shape, not a contract: on a contract the wallet does not know, what it reads comes with the caution an
  // unknown signature gets — a recognised shape is never calmer than an unrecognised one.
  const unknownContract = knownContract(reg, chainId, s.verifyingContract) ? [] : unknownSignature(reg, chainId, s.verifyingContract)
  switch (grant.kind) {
    case 'operator':
      if (unbound(s, chainId)) return [unboundFinding('permission')]
      return [
        ...operatorFindings(reg, { chainId, fn: 'allowBySig', contract: grant.contract, operator: grant.operator, approved: grant.approved, how: { kind: 'signature', deadline: grant.deadline } }),
        // A Comet market the wallet does not list, managed by Compound's own Bulker, is read whole — Comet's own
        // type only: two borrowed field names made any contract's signature read calm.
        ...(grant.canonical && hasRole(reg, chainId, grant.operator, 'position_manager') ? [] : unknownContract),
      ]
    case 'credit_delegation':
      if (unbound(s, chainId)) return [unboundFinding('permission')]
      return [
        ...delegationFindings(reg, { chainId, debtToken: grant.debtToken, delegatee: grant.delegatee, amount: grant.amount, how: { kind: 'signature', deadline: grant.deadline } }),
        // An Aave debt token the wallet does not list, delegated to Aave's own gateway, is read whole — Aave's
        // own type only.
        ...(grant.canonical && hasRole(reg, chainId, grant.delegatee, 'lending') ? [] : unknownContract),
      ]
    case 'meta_transaction':
      if (unbound(s, chainId)) return [unboundFinding('signature')]
      return [...callRisk(reg, { chainId, to: grant.contract, valueWei: 0n, data: grant.data, wallet: p.wallet, context: 'meta', safe: null }), ...unknownContract]
    case 'safe_tx':
      return safeRisk(reg, chainId, grant, p.wallet, p.prices)
    case 'swap_order':
      return [...unknownContract, ...swapOrderRisk(reg, { chainId, order: grant, me: p.wallet ?? grant.maker, prices: p.prices, contract: s.verifyingContract, attestedHost: p.attestedHost })]
    case 'account_hooks':
      // Only the owner's signature moves an account's funds: one for another account (or with no wallet known) does
      // nothing the wallet can read — the unknown-signature caution it always had.
      if (!isOwnCowShedAccount(p.wallet, grant.account, chainId)) return unknownSignature(reg, chainId, grant.account)
      if (unbound(s, chainId)) return [unboundFinding('signature')]
      return accountHooksRisk(reg, chainId, grant, p.wallet)
    case 'bridge_update':
      return [bridgeUpdateFinding(reg, grant, p.wallet, p.attestedHost)]
    default:
      return unreachable(grant)
  }
}

/**
 * Across's speed-up: with it, any relayer delivers one of the wallet's bridges to the signed recipient, for the
 * signed amount, and is repaid all that was deposited — a site that gets it sends a pending bridge to itself. To
 * another recipient, with a message, or unread: critical. To the wallet itself, the amount anchors nothing the wallet
 * can see (the deposit is not in the request): a caution on Across's own app as attested, critical anywhere else —
 * a stuck bridge is the natural bait for "sign to speed it up".
 */
function bridgeUpdateFinding(reg: RiskRegistry, u: Extract<TypedGrant, Readonly<{ kind: 'bridge_update' }>>, wallet: string | null, attestedHost: string | null): RiskFinding {
  const toWallet = u.recipient !== null && sameAddress(u.recipient, wallet)
  if (!toWallet || u.message === null || u.message !== '0x' || u.outputAmount === null) {
    const where = u.recipient ?? (u.recipientWord === null ? `a recipient ${reg.walletName} cannot read` : `${u.recipientWord}, an address on a network that is not EVM`)
    return {
      code: 'bridge_update',
      level: 'critical',
      headline: toWallet ? 'HIGH RISK — this changes how one of your Across bridges is delivered' : 'HIGH RISK — this sends one of your Across bridges to another address',
      body: [
        toWallet
          ? `It lets any relayer deliver an Across bridge you made with a message ${reg.walletName} cannot check, and keep what you deposited.`
          : `It lets any relayer deliver an Across bridge you made to ${where} instead of to you — and be repaid all you deposited.`,
        CONTINUE_ONLY_IF_TRUSTED,
      ],
      confirm: 'I understand this changes where my bridge is delivered',
      dialogLine: dialogLine('critical', [], toWallet ? 'changes how your Across bridge delivers' : 'sends your Across bridge elsewhere'),
    }
  }
  const delivers = `It lets any relayer deliver an Across bridge you made, to your wallet, for ${unitsText(u.outputAmount, 0)} base unit${u.outputAmount === 1n ? '' : 's'} of the token it delivers — and be repaid all you deposited.`
  if (attestedHost === null || !ACROSS_APP_HOSTS.includes(attestedHost)) {
    return {
      code: 'bridge_update',
      level: 'critical',
      headline: 'HIGH RISK — this lets a relayer keep one of your Across bridges',
      body: [delivers, `${reg.walletName} cannot see the bridge to tell what that leaves you; only Across's own site asks for this, to speed up a bridge of yours.`, CONTINUE_ONLY_IF_TRUSTED],
      confirm: 'I understand a relayer may keep most of my bridge',
      dialogLine: dialogLine('critical', [], 'lets a relayer keep your Across bridge'),
    }
  }
  return {
    code: 'bridge_update',
    level: 'caution',
    headline: 'CAUTION — this changes what one of your Across bridges delivers',
    body: [delivers, `It reads as a caution only because ${attestedHost}, Across's own site, asks for it: sign it only to speed up a bridge of your own.`],
    confirm: null,
    dialogLine: dialogLine('caution', [], 'changes what your Across bridge delivers'),
  }
}

const percentOf = (bps: bigint): string => (bps <= 10_000n ? `${(Number(bps) / 100).toFixed(2)}%` : `${bps.toString()} basis points`)

// ── Orders ─────────────────────────────────────────────────────────

/** What an order pays back below this share of what it takes, it underpays. */
const UNDERPAID_SHARE = 0.5
/** The order protocols' name for the chain's own coin. */
const NATIVE_PLACEHOLDER = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'

/** "about $1,234.50"; "over $1,000,000,000,000" past a trillion. */
function aboutUsd(n: number): string {
  if (!Number.isFinite(n) || n >= 1e12) return 'over $1,000,000,000,000'
  const [whole = '0', cents = '00'] = n.toFixed(2).split('.')
  return `about $${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${cents}`
}

function underpaid(gave: number, got: number, body: string): RiskFinding {
  return {
    code: 'order_underpaid',
    level: 'critical',
    headline: 'HIGH RISK — you receive far less than you give',
    body: [`You give ${aboutUsd(gave)} and receive ${aboutUsd(got)}.`, body, CONTINUE_ONLY_IF_TRUSTED],
    confirm: 'I understand I receive far less than I give',
    dialogLine: dialogLine('critical', [], 'order pays under half of what you give'),
  }
}

const UNKNOWN_TOKEN_PAYMENT = 'A token of no value is a common way to make a giveaway look like a sale.'

/** An order that pays back nothing — a listing (Seaport) or a swap — whatever it gives. */
const GIVES_FOR_NOTHING: RiskFinding = {
  code: 'order_gives_for_nothing',
  level: 'critical',
  headline: 'HIGH RISK — you receive nothing for this order',
  body: ['Whoever fills this order takes what it gives from your wallet, and pays you nothing.', 'A real sale or swap always pays you something.', CONTINUE_ONLY_IF_TRUSTED],
  confirm: 'I understand I receive nothing for what this order gives',
  dialogLine: dialogLine('critical', [], 'order gives your assets for nothing'),
}

/** An order that pays back under $1 in all, whatever it gives. */
const GIVES_FOR_DUST: RiskFinding = {
  code: 'order_gives_for_dust',
  level: 'critical',
  headline: 'HIGH RISK — you receive almost nothing for this order',
  body: ['Whoever fills this order takes what it gives from your wallet, and pays you less than $1 in all.', CONTINUE_ONLY_IF_TRUSTED],
  confirm: 'I understand I receive under $1 for what this order gives',
  dialogLine: dialogLine('critical', [], 'order gives your assets for under $1'),
}

type SwapOrder = Readonly<{
  chainId: number
  order: Extract<TypedGrant, Readonly<{ kind: 'swap_order' }>>
  me: string | null
  prices: UsdPrices
  /** The order's verifying contract (the protocol's). */
  contract: string | null
  attestedHost: string | null
}>

/**
 * A swap order: who receives what it pays (against the wallet's own account, never the dApp's params), what it pays
 * when the wallet cannot value it (a token the wallet does not know is critical, as Seaport's), whether it pays back at least half,
 * and whether another contract sets its price (1inch extensions).
 */
function swapOrderRisk(reg: RiskRegistry, o: SwapOrder): readonly RiskFinding[] {
  const { order } = o
  const findings: RiskFinding[] = []
  // Any receiver but the wallet — a verified contract too: a router's balance is anyone's to sweep, and a taker fills
  // and sweeps in one transaction. Two receivers are the user's after all: the user's own CoW Shed
  // account, and — on the service's own site only — a service's order forwarder.
  const receiver = order.receiver === null || sameAddress(order.receiver, o.me) ? null : order.receiver
  const forwarder =
    receiver === null || !order.extension ? null : orderForwarderOf({ chainId: o.chainId, verifyingContract: o.contract, receiver, attestedHost: o.attestedHost })
  const site = receiver === null ? null : orderSiteOf({ chainId: o.chainId, verifyingContract: o.contract, attestedHost: o.attestedHost })
  // 1inch Fusion+: the taker asset stands for what arrives on another network — said by the extension, not valued here.
  // It pays nothing on this network by itself (its transferFrom always succeeds): calm-ish on 1inch's own app only
  //.
  const placeholder = order.extension && sameAddress(o.contract, ONEINCH_LOP_V4) && sameAddress(order.get.token, FUSION_PLUS_TAKER_ASSET)
  const crossChain = placeholder && o.attestedHost !== null && ONEINCH_APP_HOSTS.includes(o.attestedHost)
  if (receiver !== null && isOwnCowShedAccount(o.me, receiver, o.chainId)) {
    findings.push(paysOwnCowShed(receiver))
  } else if (receiver !== null && forwarder !== null) {
    findings.push(forwardedReceipt(reg, forwarder, o.attestedHost ?? ''))
  } else if (receiver !== null && site !== null) {
    findings.push(paysAnotherOnSite(reg, site, receiver, o.attestedHost ?? ''))
  } else if (receiver !== null) {
    findings.push({
      code: 'order_pays_someone_else',
      level: 'critical',
      headline: 'HIGH RISK — this order pays someone else',
      body: [`What you receive for this order goes to ${receiver}, not to your wallet.`, 'Scam sites put their own address here.', CONTINUE_ONLY_IF_TRUSTED],
      confirm: 'I understand what I receive goes to another address',
      dialogLine: dialogLine('critical', [], 'order pays another address'),
    })
  }
  // A forwarded receipt already says another contract decides what arrives.
  if (crossChain) {
    findings.push(
      termsUnread(reg, 
        `This is a cross-chain order (1inch Fusion+): the token, the amount and the network you receive on are written in its extension, which ${reg.walletName} cannot read — it reads as a caution only because ${o.attestedHost ?? ''}, 1inch's own site, asks for it.`,
      ),
    )
  } else if (placeholder) {
    findings.push(fusionPlusOffSite(reg))
  } else if (order.extension && forwarder === null) {
    findings.push(termsUnread(reg, `The order lets another contract decide what you receive, so ${reg.walletName} cannot read it from the order — on a site you do not trust, it can be nothing.`))
  }
  // What a Delta order pays at worst: what Velora and the site's partner may take out of its least.
  const get: Fungible = order.delta === null ? order.get : { ...order.get, amount: deltaFloor(order.get.amount, order.delta) }
  const gave = fungibleUsdValue(reg, o.chainId, order.give.token, order.give.amount, o.prices)
  const got = fungibleUsdValue(reg, o.chainId, get.token, get.amount, o.prices)
  // What comes back needs no price for what leaves: nothing, or under $1 in all, is a giveaway of a token the wallet cannot
  // value too — a long-tail token, one the user added, any token before the prices load, as Seaport's.
  const gives = order.give.amount > 0n
  if (order.delta !== null) findings.push(...deltaTermsRisk(reg, { chainId: o.chainId, delta: order.delta, least: order.get.amount, get }))
  if (gives && get.amount === 0n) {
    findings.push(GIVES_FOR_NOTHING)
  } else if (placeholder) {
    // What arrives is on another network, in a token the extension names: there is nothing here to value.
  } else if (got === null) {
    findings.push(unvaluedReceipt(reg, o.chainId, get, order.pricedBy))
  } else if (gives && gave === null && got < DUST_USD) {
    findings.push(GIVES_FOR_DUST)
  } else if (gave !== null && gave > 0 && got < gave * UNDERPAID_SHARE) {
    findings.push(underpaid(gave, got, 'Whoever fills this order keeps the difference.'))
  } else if (gives && gave === null && order.pricedBy === 'taker') {
    findings.push(unvaluedGive(reg, o.chainId, order, got))
  }
  return findings
}

const BPS = 10_000n
/** A Delta partner's fee from this share (basis points) is a caution: Velora's own app writes 1. */
const HIGH_PARTNER_FEE_BPS = 100n
/** Delta's cap on the surplus, with capSurplus: 1% of `expectedAmount` (FeeManagerLib SURPLUS_CAP_IN_BASIS_POINTS). */
const DELTA_SURPLUS_CAP_BPS = 100n
const DELTA_MAX_FEE_BPS = 200n

/**
 * What a Delta order pays at worst — `processSellFees` at the least the contract accepts (it pays more for more): the
 * surplus above `expectedAmount` (capped with capSurplus) is half Velora's, and with `partnerTakesSurplus` the other half
 * the partner's; else the partner's fee comes out of the rest. A `partnerAndFee` that does not read is read as the worse
 * of a 2% fee and the partner's surplus. Without `expectedAmount` the order is no Delta v2 order (its type signs it):
 * nothing is measured below the least.
 */
function deltaFloor(least: bigint, d: DeltaTerms): bigint {
  const expected = d.expectedAmount ?? least
  const above = expected >= least ? 0n : least - expected
  const cap = (expected * DELTA_SURPLUS_CAP_BPS) / BPS
  const surplus = d.capSurplus && above > cap ? cap : above
  const protocol = surplus / 2n
  const returned = least - protocol
  const takes = returned - (surplus - protocol)
  const feed = (fee: bigint): bigint => (returned * (BPS - fee)) / BPS
  if (!d.readable) return takes < feed(DELTA_MAX_FEE_BPS) ? takes : feed(DELTA_MAX_FEE_BPS)
  return d.partnerTakesSurplus ? takes : feed(d.feeBps)
}

/** 1inch's cross-chain placeholder asked for by a site other than 1inch's own. */
const fusionPlusOffSite = (reg: RiskRegistry): RiskFinding => ({
  code: 'order_pays_unknown_tokens',
  level: 'critical',
  headline: 'HIGH RISK — this order pays you in a placeholder worth nothing here',
  body: [
    `What you receive is 1inch's cross-chain placeholder token, which pays nothing on this network: only 1inch's escrow extension, which ${reg.walletName} cannot read, makes it a payment on another network.`,
    "1inch's own site is the only one that asks for these orders.",
    CONTINUE_ONLY_IF_TRUSTED,
  ],
  confirm: 'I understand I may receive nothing for this order',
  dialogLine: dialogLine('critical', [], 'order pays a placeholder worth nothing'),
})

/**
 * Velora Delta's own terms: a partner's fee from 1% (the contract allows 2%, taken below the order's least), a
 * fee field that does not read, and the bridge to another network.
 */
function deltaTermsRisk(reg: RiskRegistry, p: Readonly<{ chainId: number; delta: DeltaTerms; least: bigint; get: Fungible }>): readonly RiskFinding[] {
  const { delta } = p
  const findings: RiskFinding[] = []
  // Surplus measured from below the least, uncapped: Velora (and, with partnerTakesSurplus, the partner) keep what
  // solvers add above it — the user may get as little as `expectedAmount`. Velora's own app writes it
  // at the least or above, capped.
  const expected = delta.expectedAmount ?? p.least
  if (delta.readable && expected < p.least && !delta.capSurplus) {
    const keepers = delta.partnerTakesSurplus && delta.partner !== null ? `Velora and ${delta.partner}, a partner the site chose,` : 'Velora'
    findings.push({
      code: 'order_underpaid',
      level: 'caution',
      headline: 'CAUTION — you may receive less than this order names',
      body: [
        `This order lets ${keepers} keep ${delta.partnerTakesSurplus ? 'all' : 'half'} of what it receives above ${amountText(reg, p.chainId, p.get.token, expected)} — below the least it names: you may receive as little as ${amountText(reg, p.chainId, p.get.token, p.get.amount)}.`,
        'Check the order on the site before you sign.',
      ],
      confirm: null,
      dialogLine: dialogLine('caution', [], 'you may receive less than the order names'),
    })
  }
  if (!delta.readable) {
    findings.push(termsUnread(reg, `${reg.walletName} cannot read the fee this order lets a partner of the site take: it can be up to 2% of what you receive, and what solvers add.`))
  } else if (delta.partner !== null && delta.feeBps >= HIGH_PARTNER_FEE_BPS) {
    const pct = percentOf(delta.feeBps)
    findings.push({
      code: 'order_partner_fee',
      level: 'caution',
      headline: `CAUTION — a partner of the site takes ${pct} of what you receive`,
      body: [
        `Velora Delta pays ${delta.partner}, a partner the site chose, ${pct} of what this order receives — taken after the least it names: you may get ${pct} less than that.`,
        'Check the fee on the site before you sign.',
      ],
      confirm: null,
      dialogLine: dialogLine('caution', [`a partner of the site takes ${pct}`], 'a partner of the site takes a fee'),
    })
  }
  switch (delta.bridge.kind) {
    case 'none':
      return findings
    case 'unreadable':
      return [...findings, termsUnread(reg, `This order bridges what you receive to another network, and ${reg.walletName} cannot read the bridge whole.`)]
    case 'bridge':
      return [...findings, deltaBridgeFinding(reg, { chainId: p.chainId, bridge: delta.bridge, get: p.get })]
    default:
      return unreachable(delta.bridge)
  }
}

/**
 * A token's asset as a bridge carries it: its wrapped coin as the coin; the protocols' native placeholder as the coin
 * on the side it leaves from — Across delivers no placeholder.
 */
function bridgedAsset(reg: RiskRegistry, chainId: number, token: string, side: 'from' | 'to'): Readonly<{ symbol: string; decimals: number }> | null {
  const network = evmNetworkOf(reg, chainId)
  if (network === null) return null
  if (token.toLowerCase() === NATIVE_PLACEHOLDER) return side === 'from' ? { symbol: network.nativeSymbol, decimals: 18 } : null
  const known = knownTokenOf(reg, chainId, token)
  if (known === null) return null
  const coin = known.symbol === 'WETH' ? 'ETH' : known.symbol === `W${network.nativeSymbol}` ? network.nativeSymbol : known.symbol
  return { symbol: coin, decimals: known.decimals }
}

/**
 * The bridge a Delta order pays through: to a network the wallet knows on the same side, the same asset (built-in tokens
 * only), the exact decimal conversion — anything else critical, it is all signed. Across's own module is read whole:
 * no handler or Across's own, a relayer fee capped at 1% calm, to 10% a caution, beyond critical. Velora's choice at
 * settlement (no selector) or another bridge module: a caution, the wallet cannot read their terms.
 */
function deltaBridgeFinding(reg: RiskRegistry, p: Readonly<{ chainId: number; bridge: Extract<DeltaBridge, Readonly<{ kind: 'bridge' }>>; get: Fungible }>): RiskFinding {
  const { bridge } = p
  const destination = bridge.destinationChainId < BigInt(Number.MAX_SAFE_INTEGER) ? Number(bridge.destinationChainId) : null
  const network = destination === null ? null : evmNetworkNameOf(reg, destination)
  const side = destination === null ? null : evmNetworkOf(reg, destination)
  const sameSide = side !== null && side.testnet === evmNetworkOf(reg, p.chainId)?.testnet
  const sent = bridgedAsset(reg, p.chainId, p.get.token, 'from')
  const arrives = destination === null ? null : bridgedAsset(reg, destination, bridge.outputToken, 'to')
  if (network === null || !sameSide || sent === null || arrives === null || sent.symbol !== arrives.symbol) {
    return bridgeRefused(
      'order_pays_unknown_tokens',
      `HIGH RISK — this order bridges what you receive into something ${reg.walletName} cannot check`,
      `It bridges ${sent?.symbol ?? p.get.token} to ${network ?? `chain ${bridge.destinationChainId.toString()}`}, to arrive as ${arrives?.symbol ?? bridge.outputToken} — ${network === null || !sameSide ? `a network ${reg.walletName} does not support` : `not the same token, as ${reg.walletName} knows it there`}.`,
      `bridge into a token ${reg.walletName} cannot check`,
    )
  }
  // `_convertToDestDecimals`: the amount that arrives is scaled by 10^scalingFactor — any other factor than the two
  // tokens' own difference delivers a fraction of what leaves, and the relayer keeps the rest.
  if (bridge.scalingFactor !== BigInt(arrives.decimals - sent.decimals)) {
    return bridgeRefused('order_underpaid', 'HIGH RISK — this bridge delivers a fraction of what it takes', `It converts what it bridges with the wrong number of decimals: ${arrives.symbol} on ${network} would arrive as a fraction of what leaves.`, 'bridge delivers a fraction of the amount')
  }
  // The selector is delegatecalled on Velora's contract — a bridge module's, or any function of its other modules.
  if (bridge.protocolSelector === '0x00000000') return termsUnread(reg, `This order bridges what you receive to ${network} with a bridge Velora chooses when it settles: ${reg.walletName} cannot read its fee.`)
  const other = DELTA_OTHER_BRIDGES.get(bridge.protocolSelector)
  if (other !== undefined) return termsUnread(reg, `This order bridges what you receive to ${network} with ${other}: ${reg.walletName} cannot read its fee.`)
  if (bridge.protocolSelector !== DELTA_ACROSS_BRIDGE) {
    return {
      code: 'order_terms_unread',
      level: 'critical',
      headline: `HIGH RISK — this order runs a function of Velora's that ${reg.walletName} cannot identify`,
      body: [`It names ${bridge.protocolSelector} as its bridge: not one of Velora Delta's bridges — any function of its contract can run there.`, CONTINUE_ONLY_IF_TRUSTED],
      confirm: `I understand ${reg.walletName} cannot tell what this order runs`,
      dialogLine: dialogLine('critical', [], `order runs a function ${reg.walletName} cannot identify`),
    }
  }
  const data = acrossBridgeData(bridge.protocolData)
  if (data === null) return termsUnread(reg, `This order bridges what you receive to ${network} with Across, with terms ${reg.walletName} cannot read.`)
  if (data.handler !== null && !(ACROSS_MULTICALL_HANDLERS.get(data.handler.toLowerCase()) ?? []).includes(destination ?? -1)) {
    return bridgeRefused('order_pays_someone_else', `HIGH RISK — this bridge delivers to a contract ${reg.walletName} does not know`, `Across would deliver what you receive to ${data.handler} on ${network}, to pass on to you — or not.`, 'bridge delivers to an unknown contract')
  }
  const share = p.get.amount === 0n ? 0n : (data.maxRelayerFee * 10n ** 18n) / p.get.amount
  const fee = feeText(share > 10n ** 18n ? 10n ** 18n : share)
  if (share > MAX_BRIDGE_FEE) {
    return bridgeRefused('order_underpaid', `HIGH RISK — this bridge may keep ${fee} of what you receive`, `Velora's agent may pay Across's relayer up to ${fee} of what this order receives, out of it.`, 'bridge fee may keep most of it')
  }
  const body = [
    `Velora Delta sends the ${sent.symbol} this order receives to Across, which delivers it to you on ${network} as ${arrives.symbol}, ${data.maxRelayerFee === 0n ? 'with no relayer fee' : lessFee(fee, true, 'the relayer')}.`,
    'If no relayer delivers it in time, Across returns it to your wallet.',
  ]
  if (share > HIGH_BRIDGE_FEE) {
    return {
      code: 'order_underpaid',
      level: 'caution',
      headline: `CAUTION — this order bridges what you receive to ${network}, for up to a ${fee} fee`,
      body: [...body, `A ${fee} fee is far above a usual bridge fee (about 0.01% from $100): check it on the site before you sign.`],
      confirm: null,
      dialogLine: dialogLine('caution', [`bridge fee up to ${fee}`], 'a high bridge fee'),
    }
  }
  return { code: 'call_transfer', level: 'info', headline: `This order bridges what you receive to ${network} with Across`, body, confirm: null, dialogLine: null }
}

/** Delta's AcrossBridgeData(address multiCallHandler, uint256 maxRelayerFee), canonically encoded; null otherwise. */
function acrossBridgeData(protocolData: string): Readonly<{ handler: string | null; maxRelayerFee: bigint }> | null {
  try {
    const coder = ethers.AbiCoder.defaultAbiCoder()
    const [handler, maxRelayerFee] = coder.decode(['address', 'uint256'], protocolData)
    if (typeof handler !== 'string' || typeof maxRelayerFee !== 'bigint') return null
    if (coder.encode(['address', 'uint256'], [handler, maxRelayerFee]).toLowerCase() !== protocolData.toLowerCase()) return null
    return { handler: handler === ethers.ZeroAddress ? null : ethers.getAddress(handler), maxRelayerFee }
  } catch {
    return null
  }
}

/** An order paying the user's own CoW Shed account: a cross-chain CoW swap, bridged on by a second signature. */
function paysOwnCowShed(account: string): RiskFinding {
  return {
    code: 'order_pays_own_account',
    level: 'info',
    headline: 'This order pays your CoW Shed account',
    body: [
      `What you receive goes to ${ethers.getAddress(account)}, your own CoW Shed account: the account CoW Swap keeps for you, which acts only on calls you sign.`,
      'A second signature says what it does next — for a cross-chain swap, the bridge.',
    ],
    confirm: null,
    dialogLine: null,
  }
}

/**
 * An order paying a service's own forwarder, asked for by the service's own site: the forwarder takes the order's
 * fees and sends the rest on to a receiver the wallet cannot read — the service's site set it. From any other site, the same
 * order is critical: a site can write its own receiver there.
 */
function forwardedReceipt(reg: RiskRegistry, f: OrderForwarder, host: string): RiskFinding {
  return {
    code: 'order_terms_unread',
    level: 'caution',
    headline: `CAUTION — ${f.service} forwards what you receive`,
    body: [
      `What you receive goes to ${f.service}'s settlement contract (${ethers.getAddress(f.forwarder)}), which takes the order's fees and sends the rest on to the receiver written in the order — a part of it ${reg.walletName} cannot read.`,
      `It reads as a caution only because ${host}, ${f.service}'s own site, asks for it; from any other site this order would be a high risk.`,
      'Check what you receive on the site before you sign.',
    ],
    confirm: null,
    dialogLine: dialogLine('caution', [`${f.service} forwards what you receive`], 'a service forwards what you receive'),
  }
}

/**
 * An order paying another address, asked for by the service's own app: CoW Swap writes a bridge's deposit address
 * there for a cross-chain swap (NEAR Intents), or the recipient the user typed. The wallet can check neither: a caution, said
 * plainly, on the app's attested host only — anywhere else the same order is critical.
 */
function paysAnotherOnSite(reg: RiskRegistry, site: OrderSite, receiver: string, host: string): RiskFinding {
  return {
    code: 'order_pays_someone_else',
    level: 'caution',
    headline: `CAUTION — ${site.service} pays what you receive to another address`,
    body: [
      `What you receive goes to ${ethers.getAddress(receiver)}, not to your wallet: ${site.service} writes there the deposit address of a bridge for a cross-chain swap, or a recipient you chose.`,
      `${reg.walletName} cannot check where that address sends it. It reads as a caution only because ${host}, ${site.service}'s own site, asks for it; from any other site this order would be a high risk.`,
      'Check the recipient on the site before you sign.',
    ],
    confirm: null,
    dialogLine: dialogLine('caution', [`${site.service} pays another address`], 'order pays another address'),
  }
}

/**
 * A CoW Shed `ExecuteHooks` for the user's own account: the calls it runs, read as the account's own — what it
 * sends named, a delegatecall critical, a call the wallet cannot read on a verified service (a bridge deposit) a caution.
 */
function accountHooksRisk(reg: RiskRegistry, chainId: number, grant: Extract<TypedGrant, Readonly<{ kind: 'account_hooks' }>>, wallet: string | null): readonly RiskFinding[] {
  if (grant.unreadable) {
    return [
      {
        code: 'unreadable_batch',
        level: 'critical',
        headline: `HIGH RISK — ${reg.walletName} cannot read every call of this CoW Shed signature`,
        body: [`It lets your CoW Shed account run calls ${reg.walletName} cannot read whole, so it cannot tell what they do with the funds in it.`, CONTINUE_ONLY_IF_TRUSTED],
        confirm: `I understand ${reg.walletName} cannot read what these calls do`,
        dialogLine: dialogLine('critical', [], `CoW Shed calls ${reg.walletName} cannot read`),
      },
    ]
  }
  return distinct(
    grant.calls.flatMap((call): readonly RiskFinding[] => {
      // A call of the account itself (updateTrustedExecutor…) can hand it to someone who then needs no signature at all;
      // CoW's own hooks never make one.
      if (!call.delegatecall && sameAddress(call.to, grant.account)) return [cowShedSelfCall()]
      // CoW's own bridge hooks, read whole — Across and Bungee's route to Across: what it bridges,
      // where, to whom, for what fee.
      const hook = { chainId, account: grant.account, target: call.to, data: call.data, valueWei: call.valueWei }
      const bridge = call.delegatecall ? (readCowBridgeHook(hook) ?? readCowBungeeHook(hook)) : null
      if (bridge !== null) return [acrossBridgeFinding(reg, { chainId, bridge, account: grant.account, wallet })]
      if (!call.delegatecall) return callRisk(reg, { chainId, to: call.to, valueWei: call.valueWei, data: call.data === '0x' ? null : call.data, wallet, context: 'cow_shed', safe: grant.account })
      if (isInternalContract(reg, call.to)) return [internalFinding(reg, call.to)]
      return [
        {
          code: 'safe_delegatecall',
          level: 'critical',
          headline: "HIGH RISK — this runs another contract's code as your CoW Shed account",
          body: [
            `It makes your CoW Shed account run the code of ${call.to} as its own (a delegatecall): that code can do anything with the account, and take everything in it.`,
            CONTINUE_ONLY_IF_TRUSTED,
          ],
          confirm: 'I understand this contract gets full control of the account',
          dialogLine: dialogLine('critical', [], "CoW Shed runs another contract's code"),
        },
      ]
    }),
  )
}

/** A bridge fee above this share (1e18 = 100%) is critical: the relayer keeps the rest of what was swapped. */
const MAX_BRIDGE_FEE = 10n ** 17n
/** Above this share (1%) a caution: real Across quotes are ~0.01% from $100, and reach 1% only near its $0.50 minimum. */
const HIGH_BRIDGE_FEE = 10n ** 16n

/** A fee share (1e18 = 100%) as a percentage: two decimals from 1%, two significant digits under it. */
/** "less 0.12% for its fee" — or, for a fee too small to print, "with a fee under 0.0001%". */
function lessFee(fee: string, atMost: boolean, forWhom: 'its fee' | 'the relayer'): string {
  if (fee.startsWith('under ')) return `with ${forWhom === 'its fee' ? 'a fee' : 'a relayer fee'} ${fee}`
  return `less ${atMost ? 'at most ' : ''}${fee} for ${forWhom}`
}

function feeText(feePct: bigint): string {
  const pct = Number(feePct) / 1e16
  // Under a millionth of a percent, "1.0e-16%" says nothing a person reads.
  if (pct > 0 && pct < 0.0001) return 'under 0.0001%'
  return `${pct >= 1 ? pct.toFixed(2) : pct.toPrecision(2)}%`
}

/**
 * CoW's Across bridge hook, read whole: calm when it delivers to the wallet (or its own CoW Shed account) on a network
 * the wallet knows, in the same token, refunding the account, for a fee under 1%; a caution up to 10%; critical otherwise — a
 * site writes all of these in the plan.
 */
function acrossBridgeFinding(reg: RiskRegistry, p: Readonly<{ chainId: number; bridge: AcrossBridge; account: string; wallet: string | null }>): RiskFinding {
  const { bridge } = p
  const destination = bridge.destinationChainId < BigInt(Number.MAX_SAFE_INTEGER) ? Number(bridge.destinationChainId) : null
  const network = destination === null ? null : evmNetworkNameOf(reg, destination)
  const side = destination === null ? null : evmNetworkOf(reg, destination)
  const sameSide = side !== null && side.testnet === evmNetworkOf(reg, p.chainId)?.testnet
  const sent = knownTokenOf(reg, p.chainId, bridge.inputToken)
  const arrives = destination === null ? null : knownTokenOf(reg, destination, bridge.outputToken)
  const fee = feeText(bridge.feePct)
  const toWallet = sameAddress(bridge.recipient, p.wallet)
  if (!toWallet && !(destination !== null && isOwnCowShedAccount(p.wallet, bridge.recipient, destination))) {
    return bridgeRefused('order_pays_someone_else', 'HIGH RISK — this bridges your funds to another address', `What your CoW Shed account holds is bridged to ${bridge.recipient}${network === null ? '' : ` on ${network}`}, not to your wallet.`, 'bridges your funds to another address')
  }
  // The CoW Shed account, as CoW writes it: a wallet depositor could sign Across's speed-up, which sends the bridge
  // anywhere.
  if (!sameAddress(bridge.depositor, p.account)) {
    return bridgeRefused('order_pays_someone_else', 'HIGH RISK — this bridge is not your CoW Shed account\'s', `It names ${bridge.depositor} as the depositor, who gets the refund and can change where the bridge delivers.`, 'bridge depositor is another address')
  }
  if (network === null || side === null || !sameSide || sent === null || arrives === null || sent.symbol !== arrives.symbol || sent.decimals !== arrives.decimals) {
    return bridgeRefused(
      'order_pays_unknown_tokens',
      `HIGH RISK — this bridges your funds into something ${reg.walletName} cannot check`,
      `It bridges ${sent?.symbol ?? bridge.inputToken} to ${network ?? `chain ${bridge.destinationChainId.toString()}`}, to arrive as ${arrives?.symbol ?? bridge.outputToken} — ${network === null || !sameSide ? `a network ${reg.walletName} does not support` : `not the same token, as ${reg.walletName} knows it there`}.`,
      `bridge into a token ${reg.walletName} cannot check`,
    )
  }
  // Bungee's route converts the amount with the decimals its data names: any other than the two tokens' own delivers a
  // fraction (or a multiple no relayer fills).
  if (bridge.decimals !== null && (bridge.decimals.input !== sent.decimals || bridge.decimals.output !== arrives.decimals)) {
    return bridgeRefused('order_underpaid', 'HIGH RISK — this bridge delivers a fraction of what it takes', `It converts what it bridges with the wrong number of decimals: ${arrives.symbol} on ${network} would arrive as a fraction of what leaves.`, 'bridge delivers a fraction of the amount')
  }
  if (bridge.feePct > MAX_BRIDGE_FEE) {
    return bridgeRefused('order_underpaid', `HIGH RISK — this bridge keeps ${fee} of your funds`, `Across's relayer keeps ${fee} of what your CoW Shed account holds as its fee, and delivers only the rest.`, 'bridge fee keeps most of your funds')
  }
  // Across unwraps its wrapped coin into the coin itself for a wallet (not for a contract such as the CoW Shed account).
  const delivered = toWallet && arrives.symbol === `W${side.nativeSymbol}` ? `${side.nativeSymbol} (Across unwraps ${arrives.symbol})` : arrives.symbol
  const whom = toWallet ? 'your wallet' : 'your CoW Shed account'
  const exclusive = bridge.exclusivity !== 0n && bridge.exclusiveRelayer !== ethers.ZeroAddress ? [`At first, only the relayer ${bridge.exclusiveRelayer} may deliver it.`] : []
  const body = [
    `Your CoW Shed account sends all the ${sent.symbol} it holds${bridge.via === null ? '' : ` through ${bridge.via}`} to Across (${bridge.spokePool}), which delivers it to ${whom} (${bridge.recipient}) on ${network} in ${delivered}, ${bridge.feePct === 0n ? 'with no fee' : lessFee(fee, bridge.via !== null, 'its fee')}.`,
    ...exclusive,
    'If no relayer delivers it in time, Across returns it to your CoW Shed account.',
  ]
  const headline = `your CoW Shed account's ${sent.symbol} to ${network} with Across`
  if (bridge.feePct > HIGH_BRIDGE_FEE) {
    return {
      code: 'order_underpaid',
      level: 'caution',
      headline: `CAUTION — this bridges ${headline}, for a ${fee} fee`,
      body: [...body, `A ${fee} fee is far above a usual bridge fee (about 0.01% from $100): check it on the site before you sign.`],
      confirm: null,
      dialogLine: dialogLine('caution', [`bridge fee of ${fee}`], 'a high bridge fee'),
    }
  }
  return { code: 'call_transfer', level: 'info', headline: `This bridges ${headline}`, body, confirm: null, dialogLine: null }
}

function bridgeRefused(code: 'order_pays_someone_else' | 'order_pays_unknown_tokens' | 'order_underpaid', headline: string, line: string, dialogReason: string): RiskFinding {
  return { code, level: 'critical', headline, body: [line, CONTINUE_ONLY_IF_TRUSTED], confirm: 'I understand where this bridge sends my funds', dialogLine: dialogLine('critical', [], dialogReason) }
}

function cowShedSelfCall(): RiskFinding {
  return {
    code: 'safe_owner_change',
    level: 'critical',
    headline: 'HIGH RISK — this changes who controls your CoW Shed account',
    body: [
      'It makes your CoW Shed account call itself: such a call can let another address run any call of the account without your signature, and take everything sent to it.',
      CONTINUE_ONLY_IF_TRUSTED,
    ],
    confirm: 'I understand this changes who controls the account',
    dialogLine: dialogLine('critical', [], 'changes who controls your CoW Shed'),
  }
}

/**
 * What a taker-priced order (a 1inch limit order, 0x) gives when the wallet cannot value it: whoever fills it pays exactly
 * the amount signed, so $10,000 of a long-tail token sold for $2 read calm. Where solvers compete, they
 * pay more than the signed minimum.
 */
function unvaluedGive(reg: RiskRegistry, chainId: number, order: Extract<TypedGrant, Readonly<{ kind: 'swap_order' }>>, got: number): RiskFinding {
  return {
    code: 'order_unvalued',
    level: 'caution',
    headline: `CAUTION — ${reg.walletName} cannot value what you give`,
    body: [
      `You give ${amountText(reg, chainId, order.give.token, order.give.amount)} and receive ${amountText(reg, chainId, order.get.token, order.get.amount)} (${aboutUsd(got)}).`,
      'Whoever fills this order pays exactly that amount: check it is worth what you give before you sign.',
    ],
    confirm: null,
    dialogLine: dialogLine('caution', [], `order gives what ${reg.walletName} cannot value`),
  }
}

/**
 * What an order pays when the wallet cannot value it. In a token it does not know, filled by anyone at the signed price (a
 * 1inch limit order, 0x), critical: the attacker fills it with a worthless token of their own. Where solvers compete
 * to fill it (CoW, Velora Delta, 1inch Fusion) a long-tail buy is an ordinary trade: a caution. In a known token with
 * no price, a caution.
 */
function unvaluedReceipt(reg: RiskRegistry, chainId: number, get: Fungible, pricedBy: 'taker' | 'solver'): RiskFinding {
  const known = get.token.toLowerCase() === NATIVE_PLACEHOLDER || knownTokenOf(reg, chainId, get.token) !== null
  if (known || pricedBy === 'solver') {
    return {
      code: 'order_unvalued',
      level: 'caution',
      headline: `CAUTION — ${reg.walletName} cannot value what you receive`,
      body: [
        known
          ? `You receive ${amountText(reg, chainId, get.token, get.amount)}, and ${reg.walletName} has no price for it. Check what it is worth before you sign.`
          : `You receive at least ${amountText(reg, chainId, get.token, get.amount)}. ${reg.walletName} cannot value it: check the token and the amount before you sign.`,
      ],
      confirm: null,
      dialogLine: dialogLine('caution', [], `order pays what ${reg.walletName} cannot value`),
    }
  }
  return {
    code: 'order_pays_unknown_tokens',
    level: 'critical',
    headline: `HIGH RISK — this order pays you only in a token ${reg.walletName} does not know`,
    body: [`You receive ${amountText(reg, chainId, get.token, get.amount)} for what you give.`, UNKNOWN_TOKEN_PAYMENT, CONTINUE_ONLY_IF_TRUSTED],
    confirm: 'I understand I may receive nothing of value for this order',
    dialogLine: dialogLine('critical', [], 'order pays only in unknown tokens'),
  }
}

const hasRole = (reg: RiskRegistry, chainId: number, address: string, role: VerifiedRole): boolean => verifiedOf(reg, chainId, address)?.role === role

/** A contract the wallet knows: a verified service's, or a token of the registry. */
function knownContract(reg: RiskRegistry, chainId: number | null, address: string | null): boolean {
  return address !== null && (verifiedOf(reg, chainId, address) !== null || knownTokenOf(reg, chainId, address) !== null)
}

/**
 * A signature none of the readers knows. For no contract (a sign-in, a vote; the zero address too) or a registry token,
 * nothing; for a verified service, a caution — "a real service, but the wallet cannot read this" (verified must never make
 * an order calmer than an unknown contract's); for any other contract, a caution.
 */
function unknownSignature(reg: RiskRegistry, chainId: number, contract: string | null): readonly RiskFinding[] {
  if (contract === null || contract === ethers.ZeroAddress || knownTokenOf(reg, chainId, contract) !== null) return []
  const service = verifiedOf(reg, chainId, contract)
  if (service !== null) {
    return [
      {
        code: 'unknown_signature',
        level: 'caution',
        headline: `CAUTION — ${reg.walletName} cannot read this ${service.service} signature`,
        body: [`It is a signature for ${service.service} (${contract}), a real service, but of a kind ${reg.walletName} cannot read, so it cannot tell what it allows.`, 'Check what it does on the site before you sign.'],
        confirm: null,
        dialogLine: dialogLine('caution', [`${service.service} signature ${reg.walletName} cannot read`], `a signature ${reg.walletName} cannot read`),
      },
    ]
  }
  return [
    {
      code: 'unknown_signature',
      level: 'caution',
      headline: `CAUTION — ${reg.walletName} cannot tell what this signature allows`,
      body: [
        `It is a signature for the contract ${contract}, which is not on ${reg.walletName}'s list of verified services, so ${reg.walletName} cannot tell what it allows.`,
        'A signature can move funds just as a transaction can. Continue only if you know this site and expected this.',
      ],
      confirm: null,
      dialogLine: dialogLine('caution', [], 'signature for an unknown contract'),
    },
  ]
}

/**
 * An order the wallet cannot value only because what it pays is fungible and partly in tokens the registry does not know —
 * the attacker's own worthless token is the usual one, added to a giveaway so it would read as "cannot value" instead
 * of "you receive nothing". An NFT, or a known coin without a price, stays a caution.
 */
function paysOnlyUnknownTokens(order: TypedDataOrder): boolean {
  const received = order.toOfferer.filter((item) => item.startAmount !== '0' || item.endAmount !== '0')
  return received.every((item) => item.kind === 'erc20' || item.kind === 'native') && received.some((item) => item.kind === 'erc20' && item.asset === null)
}

/**
 * The dollars a list of items is worth; null when any item that moves something cannot be valued. What the offerer
 * gives is valued at the larger of its amounts — the filler picks when to fill, so an offer that grows to 10,000 USDC
 * gives 10,000 — and what it receives at the smaller.
 */
function itemsUsd(items: readonly TypedDataOrderItem[], prices: UsdPrices, side: 'give' | 'get'): number | null {
  let total = 0
  for (const item of items) {
    if (item.startAmount === '0' && item.endAmount === '0') continue
    const start = BigInt(item.startAmount)
    const end = BigInt(item.endAmount)
    const most = (start > end ? start : end).toString()
    const value = usdValueOf(side === 'give' ? { ...item, startAmount: most, endAmount: most } : item, prices)
    if (value === null) return null
    total += value
  }
  return total
}

/** A fair-looking order (≥ $1 back) that pays back under half of what it takes, when both sides can be valued. */
function underpaidOrder(order: TypedDataOrder, prices: UsdPrices): Readonly<{ gave: number; got: number }> | null {
  const gave = itemsUsd(order.offer, prices, 'give')
  const got = itemsUsd(order.toOfferer, prices, 'get')
  return gave !== null && got !== null && gave > 0 && got < gave * UNDERPAID_SHARE ? { gave, got } : null
}

function orderRisk(reg: RiskRegistry, orders: readonly TypedDataOrder[], prices: UsdPrices): readonly RiskFinding[] {
  const receipts = new Set(orders.map((order) => {
    const receipt = orderReceipt(order, prices)
    return receipt === 'unvalued' && paysOnlyUnknownTokens(order) ? 'unknown_tokens' : receipt
  }))
  const findings: RiskFinding[] = []
  if (receipts.has('unknown_tokens')) {
    findings.push({
      code: 'order_pays_unknown_tokens',
      level: 'critical',
      headline: `HIGH RISK — this order pays you only in tokens ${reg.walletName} does not know`,
      body: [
        `Whoever fills this order takes what it gives from your wallet, and pays you in tokens ${reg.walletName} does not know, and less than $1 of anything it can value.`,
        UNKNOWN_TOKEN_PAYMENT,
        CONTINUE_ONLY_IF_TRUSTED,
      ],
      confirm: 'I understand I may receive nothing of value for this order',
      dialogLine: dialogLine('critical', [], 'order pays only in unknown tokens'),
    })
  }
  if (receipts.has('nothing')) findings.push(GIVES_FOR_NOTHING)
  if (receipts.has('dust')) findings.push(GIVES_FOR_DUST)
  const short = orders.flatMap((order) => (orderReceipt(order, prices) === 'fair' ? [underpaidOrder(order, prices)] : [])).find((u) => u !== null)
  if (short !== undefined && short !== null) findings.push(underpaid(short.gave, short.got, 'Whoever fills this order takes what it gives from your wallet and keeps the difference.'))
  if (receipts.has('unvalued')) {
    findings.push({
      code: 'order_unvalued',
      level: 'caution',
      headline: `CAUTION — ${reg.walletName} cannot value what you receive`,
      body: [`${reg.walletName} cannot tell what you receive for this order is worth (an NFT, a token it does not know, or a coin it has no price for). Check it before you sign.`],
      confirm: null,
      dialogLine: dialogLine('caution', [], `order pays what ${reg.walletName} cannot value`),
    })
  }
  return findings
}

function unreadablePermit(reg: RiskRegistry, primaryType: string): RiskFinding {
  // `primaryType` is one of PERMIT_TYPES / AUTHORIZATION_TYPES here: our own names, not the dApp's text.
  return {
    code: 'unreadable_permit',
    level: 'critical',
    headline: `HIGH RISK — ${reg.walletName} cannot read what this permission allows`,
    body: [`It is a ${primaryType} signature, but not in a form ${reg.walletName} can read, so ${reg.walletName} cannot tell who could take what.`, CONTINUE_ONLY_IF_TRUSTED],
    confirm: 'I understand I cannot see what I am allowing',
    dialogLine: dialogLine('critical', [], `${reg.walletName} cannot read this permission`),
  }
}

function permit2NotOfficial(reg: RiskRegistry, verifyingContract: string | null): RiskFinding {
  return {
    code: 'permit2_not_official',
    level: 'critical',
    headline: 'HIGH RISK — this is not the real Permit2 contract',
    body: [
      `It is shaped like a Permit2 permission, but it is signed for ${verifyingContract ?? 'no contract'}, not for the Permit2 contract ${reg.walletName} knows on this network.`,
      CONTINUE_ONLY_IF_TRUSTED,
    ],
    confirm: 'I understand this may not be what it claims',
    dialogLine: dialogLine('critical', [], 'not the real Permit2 contract'),
  }
}

function unboundFinding(what: 'permission' | 'signature'): RiskFinding {
  return {
    code: 'unbound_grant',
    level: 'critical',
    headline: `HIGH RISK — this ${what} is valid on every network`,
    body: ['Its signature names no network, so it can be used on every network where the same contract exists.', 'No real service asks for this.', CONTINUE_ONLY_IF_TRUSTED],
    confirm: 'I understand this signature works on every network',
    dialogLine: dialogLine('critical', [`${what} valid on every network`], 'valid on every network'),
  }
}

