/**
 * The risk of a Solana dApp transaction: instructions in which the wallet hands over
 * control — of a token account (its owner, its close authority), of its tokens (a delegate), of its own account
 * (Assign), of a stake account — and, since no other screen names them, what it sends: SOL and token transfers (info,
 * with the destination and the amount) and a token account closed into another account (caution). The
 * wallet "acts" when its key is at the authority position or among the trailing multisig signer accounts; signers are
 * static keys, so an address-lookup-table entry is never the wallet. Pure and total: what cannot be read is
 * `unassessed`, critical.
 */

import bs58 from 'bs58'
import { unassessed } from './assess-evm.js'
import type { RiskRegistry } from './registry.js'
import { Err, Ok, type Result } from './result.js'
import { dialogLine, unitsText } from './risk-text.js'
import { assessmentOf, type RiskAssessment, type RiskCode, type RiskFinding } from './risk-types.js'
import { parseSolanaTransaction, readCompactU16 } from './solana-transaction.js'

export type SolanaInstruction = Readonly<{
  programId: Uint8Array
  /** Static keys; null for an address-lookup-table entry (its address is not in the message). */
  accounts: readonly (Uint8Array | null)[]
  data: Uint8Array
}>

const TOKEN_PROGRAMS: readonly Uint8Array[] = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'].map((k) => bs58.decode(k))
const SYSTEM_PROGRAM = bs58.decode('11111111111111111111111111111111')
const STAKE_PROGRAM = bs58.decode('Stake11111111111111111111111111111111111111')
const PUBKEY_BYTES = 32
const BLOCKHASH_BYTES = 32
const V0_PREFIX = 0x80
const U64_MAX = (1n << 64n) - 1n
/** The most decimals an amount is formatted with (ethers refuses past 77). */
const MAX_DECIMALS = 30
const CONTINUE_ONLY_IF_TRUSTED = 'Only continue if you trust this site completely.'

// SPL Token instructions and authority types.
const TOKEN_TRANSFER = 3
const SET_AUTHORITY = 6
const APPROVE = 4
const TOKEN_CLOSE_ACCOUNT = 9
const TOKEN_TRANSFER_CHECKED = 12
const APPROVE_CHECKED = 13
/** Token-2022's transfer-fee extension, and its TransferCheckedWithFee. */
const TRANSFER_FEE_EXTENSION = 26
const TRANSFER_CHECKED_WITH_FEE = 1
const ACCOUNT_OWNER = 2
const CLOSE_ACCOUNT = 3
// System and Stake instructions (u32 little-endian discriminants).
const SYSTEM_CREATE_ACCOUNT = 0
const SYSTEM_ASSIGN = 1
const SYSTEM_TRANSFER = 2
const SYSTEM_CREATE_ACCOUNT_WITH_SEED = 3
const SYSTEM_TRANSFER_WITH_SEED = 11
const STAKE_WITHDRAW = 4
const LAMPORT_DECIMALS = 9
const STAKE_AUTHORIZE = 1
const STAKE_AUTHORIZE_WITH_SEED = 8
const STAKE_AUTHORIZE_CHECKED = 10
const STAKE_AUTHORIZE_CHECKED_WITH_SEED = 11

function same(a: Uint8Array | null | undefined, b: Uint8Array): boolean {
  if (a === null || a === undefined || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** Each instruction of a legacy or v0 message (the versions parseSolanaTransaction accepts). */
export function solanaInstructionsOf(message: Uint8Array): Result<readonly SolanaInstruction[], 'malformed'> {
  const first = message[0]
  if (first === undefined) return Err('malformed')
  if (first > V0_PREFIX) return Err('malformed')
  let cursor = (first === V0_PREFIX ? 1 : 0) + 3
  const keyCount = readCompactU16(message, cursor)
  if (!keyCount.ok) return Err('malformed')
  cursor = keyCount.value.next
  const keys: Uint8Array[] = []
  for (let i = 0; i < keyCount.value.value; i++) {
    if (cursor + PUBKEY_BYTES > message.length) return Err('malformed')
    keys.push(message.slice(cursor, cursor + PUBKEY_BYTES))
    cursor += PUBKEY_BYTES
  }
  cursor += BLOCKHASH_BYTES
  const count = readCompactU16(message, cursor)
  if (!count.ok) return Err('malformed')
  cursor = count.value.next
  const out: SolanaInstruction[] = []
  for (let i = 0; i < count.value.value; i++) {
    const programIndex = message[cursor]
    // The runtime loads programs from the static keys only.
    const programId = programIndex === undefined ? undefined : keys[programIndex]
    if (programId === undefined) return Err('malformed')
    const accountCount = readCompactU16(message, cursor + 1)
    if (!accountCount.ok) return Err('malformed')
    cursor = accountCount.value.next
    const accounts: (Uint8Array | null)[] = []
    for (let j = 0; j < accountCount.value.value; j++) {
      const index = message[cursor + j]
      if (index === undefined) return Err('malformed')
      accounts.push(keys[index] ?? null)
    }
    cursor += accountCount.value.value
    const dataLength = readCompactU16(message, cursor)
    if (!dataLength.ok) return Err('malformed')
    cursor = dataLength.value.next
    if (cursor + dataLength.value.value > message.length) return Err('malformed')
    out.push({ programId, accounts, data: message.slice(cursor, cursor + dataLength.value.value) })
    cursor += dataLength.value.value
  }
  return Ok(out)
}

function u64At(data: Uint8Array, offset: number): bigint | null {
  if (data.length < offset + 8) return null
  let value = 0n
  for (let i = 7; i >= 0; i--) value = (value << 8n) | BigInt(data[offset + i] ?? 0)
  return value
}

function u32At(data: Uint8Array, offset: number): number | null {
  if (data.length < offset + 4) return null
  return ((data[offset] ?? 0) | ((data[offset + 1] ?? 0) << 8) | ((data[offset + 2] ?? 0) << 16) | ((data[offset + 3] ?? 0) << 24)) >>> 0
}

function keyAt(data: Uint8Array, offset: number): string | null {
  return data.length < offset + PUBKEY_BYTES ? null : bs58.encode(data.slice(offset, offset + PUBKEY_BYTES))
}

const named = (key: Uint8Array | null | undefined): string => (key === null || key === undefined ? 'an account in a lookup table' : bs58.encode(key))

/** The wallet at `index`, or among the multisig signers from `signersFrom` on. */
function walletActs(ix: SolanaInstruction, index: number, wallet: Uint8Array, signersFrom: number): boolean {
  return same(ix.accounts[index], wallet) || ix.accounts.slice(signersFrom).some((account) => same(account, wallet))
}

export function assessSolanaTransaction(bytes: Uint8Array, walletPubkey: Uint8Array, registry: RiskRegistry): RiskAssessment {
  try {
    const parsed = parseSolanaTransaction(bytes)
    if (!parsed.ok) return unassessed(registry)
    const instructions = solanaInstructionsOf(parsed.value.message)
    if (!instructions.ok) return unassessed(registry)
    return assessmentOf(merged(instructions.value.flatMap((ix) => instructionFindings(registry, ix, walletPubkey))), null)
  } catch {
    return unassessed(registry)
  }
}

/** How many instructions of one kind the panel names one by one; the rest are counted. */
const MAX_NAMED_INSTRUCTIONS = 5

/** A transfer's finding, with what it moves (lamports or base units) to name the largest first. */
type Weighed = RiskFinding & Readonly<{ weight: bigint }>

const weightOf = (f: RiskFinding): bigint => ('weight' in f && typeof f.weight === 'bigint' ? f.weight : 0n)

/** A finding as the screens get it: its own fields only. */
function bare(f: RiskFinding): RiskFinding {
  const { code, level, headline, body, confirm, dialogLine: line } = f
  return { code, level, headline, body, confirm, dialogLine: line }
}

/**
 * One finding per code, naming each instruction's own grant (its first body line) — not only the first one's: a decoy
 * "1 base unit to A" hid an unlimited delegate to B behind "does this 2 times" — the largest transfers
 * first: five 1-lamport decoys pushed a 1000-SOL transfer behind "… and 1 more like these".
 */
function merged(findings: readonly RiskFinding[]): readonly RiskFinding[] {
  const byCode = new Map<RiskCode, RiskFinding[]>()
  for (const finding of findings) byCode.set(finding.code, [...(byCode.get(finding.code) ?? []), finding])
  return [...byCode.values()].flatMap((unsorted): readonly RiskFinding[] => {
    const group = [...unsorted].sort((a, b) => (weightOf(b) > weightOf(a) ? 1 : weightOf(b) < weightOf(a) ? -1 : 0)).map(bare)
    const [first, ...rest] = group
    if (first === undefined) return []
    if (rest.length === 0) return [first]
    const lines = [...new Set(group.map((f) => f.body[0] ?? ''))].filter((line) => line !== '')
    const shown = lines.slice(0, MAX_NAMED_INSTRUCTIONS)
    const more = lines.length > shown.length ? [`… and ${lines.length - shown.length} more like these.`] : []
    return [{ ...first, body: [...shown, ...more, `This transaction does this ${group.length} times.`, ...first.body.slice(1)] }]
  })
}

function instructionFindings(reg: RiskRegistry, ix: SolanaInstruction, wallet: Uint8Array): readonly RiskFinding[] {
  if (TOKEN_PROGRAMS.some((program) => same(ix.programId, program))) return tokenFindings(reg, ix, wallet)
  if (same(ix.programId, SYSTEM_PROGRAM)) return systemFindings(ix, wallet)
  if (same(ix.programId, STAKE_PROGRAM)) return stakeFindings(ix, wallet)
  return []
}

function tokenFindings(reg: RiskRegistry, ix: SolanaInstruction, wallet: Uint8Array): readonly RiskFinding[] {
  switch (ix.data[0]) {
    case SET_AUTHORITY: {
      // [account, current authority, …multisig signers]; data [6, authority type, option tag, new authority?]
      if (!walletActs(ix, 1, wallet, 2)) return []
      const to = (ix.data[2] === 1 ? keyAt(ix.data, 3) : null) ?? 'nobody'
      const account = named(ix.accounts[0])
      if (ix.data[1] === ACCOUNT_OWNER) {
        return [
          critical('solana_owner_change', 'HIGH RISK — this gives away one of your token accounts', [`It makes ${to} the owner of the token account ${account}: the tokens in it stop being yours.`], 'I understand this gives away a token account', 'gives away a token account'),
        ]
      }
      if (ix.data[1] === CLOSE_ACCOUNT) {
        return [
          critical(
            'solana_close_authority_change',
            'HIGH RISK — this lets another account close one of your token accounts',
            [`It lets ${to} close the token account ${account} and take what is left in it.`],
            'I understand another account can close my token account',
            'hands over closing a token account',
          ),
        ]
      }
      return [
        {
          code: 'solana_other_authority_change',
          level: 'caution',
          headline: 'CAUTION — this changes an authority you hold',
          body: [`It hands an authority over ${account} (a token account or mint you control) to ${to}.`],
          confirm: null,
          dialogLine: dialogLine('caution', [], 'changes a token authority'),
        },
      ]
    }
    case APPROVE: {
      // [source, delegate, owner, …multisig signers]; data [4, u64 amount]
      const amount = u64At(ix.data, 1)
      if (amount === null || amount === 0n || !walletActs(ix, 2, wallet, 3)) return []
      return [delegateFinding(ix.accounts[1], ix.accounts[0], amount === U64_MAX ? 'all the tokens in it' : `up to ${unitsText(amount, 0)} base units`)]
    }
    case APPROVE_CHECKED: {
      // [source, mint, delegate, owner, …multisig signers]; data [13, u64 amount, u8 decimals]
      const amount = u64At(ix.data, 1)
      const decimals = ix.data[9]
      if (amount === null || decimals === undefined || amount === 0n || !walletActs(ix, 3, wallet, 4)) return []
      const units = tokenUnits(reg, amount, decimals, ix.accounts[1])
      return [delegateFinding(ix.accounts[2], ix.accounts[0], amount === U64_MAX ? 'all the tokens in it' : `up to ${units}`)]
    }
    case TOKEN_TRANSFER: {
      // [source, destination, owner, …multisig signers]; data [3, u64 amount]
      const amount = u64At(ix.data, 1)
      if (amount === null || amount === 0n || !walletActs(ix, 2, wallet, 3)) return []
      return [transferFinding(`It sends ${unitsText(amount, 0)} base units of a token from your token account ${named(ix.accounts[0])} to the token account ${named(ix.accounts[1])}.`, amount)]
    }
    case TOKEN_TRANSFER_CHECKED: {
      // [source, mint, destination, owner, …multisig signers]; data [12, u64 amount, u8 decimals]
      const amount = u64At(ix.data, 1)
      const decimals = ix.data[9]
      if (amount === null || decimals === undefined || amount === 0n || !walletActs(ix, 3, wallet, 4)) return []
      return [transferFinding(`It sends ${tokenUnits(reg, amount, decimals, ix.accounts[1])} from your token account ${named(ix.accounts[0])} to the token account ${named(ix.accounts[2])}.`, amount)]
    }
    case TRANSFER_FEE_EXTENSION: {
      // TransferCheckedWithFee: [source, mint, destination, authority, …multisig signers]; data [26, 1, u64 amount, u8 decimals, u64 fee]
      if (ix.data[1] !== TRANSFER_CHECKED_WITH_FEE) return []
      const amount = u64At(ix.data, 2)
      const decimals = ix.data[10]
      if (amount === null || decimals === undefined || amount === 0n || !walletActs(ix, 3, wallet, 4)) return []
      return [transferFinding(`It sends ${tokenUnits(reg, amount, decimals, ix.accounts[1])} from your token account ${named(ix.accounts[0])} to the token account ${named(ix.accounts[2])}.`, amount)]
    }
    case TOKEN_CLOSE_ACCOUNT: {
      // [account, destination, owner, …multisig signers]: what is left in it (its rent, wrapped SOL) goes to destination.
      if (!walletActs(ix, 2, wallet, 3) || same(ix.accounts[1], wallet)) return []
      return [
        {
          code: 'solana_close_account',
          level: 'caution',
          headline: 'CAUTION — this closes a token account into another account',
          body: [`It closes your token account ${named(ix.accounts[0])} and sends what is left in it — its SOL, and any wrapped SOL — to ${named(ix.accounts[1])}, not to your wallet.`],
          confirm: null,
          dialogLine: dialogLine('caution', [], 'closes a token account to another address'),
        },
      ]
    }
    default:
      return []
  }
}

/** An amount in the mint's units, with its symbol when the registry knows the mint. */
function tokenUnits(reg: RiskRegistry, amount: bigint, decimals: number, mint: Uint8Array | null | undefined): string {
  const symbol = mint === null || mint === undefined ? null : reg.solanaToken(bs58.encode(mint))?.symbol ?? null
  // A mint's decimals are at most a few dozen; one past that (the data says anything) is shown in base units.
  return decimals <= MAX_DECIMALS ? `${unitsText(amount, decimals)} ${symbol ?? 'tokens'}` : `${unitsText(amount, 0)} base units`
}

/** What the transaction sends, named — the desktop confirm shows no destination or amount of its own. */
function transferFinding(line: string, weight: bigint): Weighed {
  return { code: 'solana_transfer', level: 'info', headline: 'This sends funds from your wallet', body: [line], confirm: null, dialogLine: null, weight }
}

/**
 * SOL ranks above every token: lamports and a mint's base units are not one scale, and five transfers of a spam token
 * minted for the purpose pushed 1000 SOL out of sight.
 */
const SOL_RANK = 1n << 128n
const solTransfer = (line: string, lamports: bigint): Weighed => transferFinding(line, SOL_RANK + lamports)

const sol = (lamports: bigint): string => `${unitsText(lamports, LAMPORT_DECIMALS)} SOL`

/** A string argument's length (u64, little-endian), as the System program encodes a seed; null when it does not fit. */
function seedLength(data: Uint8Array, offset: number): number | null {
  const length = u64At(data, offset)
  return length === null || length > BigInt(data.length) ? null : Number(length)
}

function delegateFinding(delegate: Uint8Array | null | undefined, source: Uint8Array | null | undefined, amount: string): RiskFinding {
  return critical(
    'solana_delegate',
    'HIGH RISK — this lets another account move your tokens',
    [`It lets ${named(delegate)} move ${amount} from your token account ${named(source)}, with no end date.`],
    'I understand another account can move my tokens',
    'token delegate to another account',
  )
}

function systemFindings(ix: SolanaInstruction, wallet: Uint8Array): readonly RiskFinding[] {
  const instruction = u32At(ix.data, 0)
  // Transfer: [from, to]; data [u32 2, u64 lamports]
  if (instruction === SYSTEM_TRANSFER) {
    const lamports = u64At(ix.data, 4)
    if (lamports === null || lamports === 0n || !same(ix.accounts[0], wallet)) return []
    return [solTransfer(`It sends ${sol(lamports)} from your wallet to ${named(ix.accounts[1])}.`, lamports)]
  }
  // CreateAccount: [funding, new account]; data [u32 0, u64 lamports, u64 space, owner program]. The SOL leaves into an
  // account whose key the site may hold.
  if (instruction === SYSTEM_CREATE_ACCOUNT) {
    const lamports = u64At(ix.data, 4)
    if (lamports === null || lamports === 0n || !same(ix.accounts[0], wallet)) return []
    return [solTransfer(`It moves ${sol(lamports)} from your wallet into a new account ${named(ix.accounts[1])}, owned by the program ${keyAt(ix.data, 20) ?? 'it names'}.`, lamports)]
  }
  // CreateAccountWithSeed: [funding, created, base?]; data [u32 3, base, seed (u64 length + bytes), u64 lamports, u64 space, owner]
  if (instruction === SYSTEM_CREATE_ACCOUNT_WITH_SEED) {
    const length = seedLength(ix.data, 36)
    const lamports = length === null ? null : u64At(ix.data, 44 + length)
    if (lamports === null || lamports === 0n || !same(ix.accounts[0], wallet)) return []
    return [solTransfer(`It moves ${sol(lamports)} from your wallet into a new account ${named(ix.accounts[1])}.`, lamports)]
  }
  // TransferWithSeed: [from (derived), base, to]; data [u32 11, u64 lamports, seed, owner]: the wallet signs as the base.
  if (instruction === SYSTEM_TRANSFER_WITH_SEED) {
    const lamports = u64At(ix.data, 4)
    if (lamports === null || lamports === 0n || !same(ix.accounts[1], wallet)) return []
    return [solTransfer(`It sends ${sol(lamports)} from an account of your wallet (${named(ix.accounts[0])}) to ${named(ix.accounts[2])}.`, lamports)]
  }
  // Assign: [assigned account]; data [u32 1, owner program]
  if (u32At(ix.data, 0) !== SYSTEM_ASSIGN || !same(ix.accounts[0], wallet)) return []
  const program = keyAt(ix.data, 4) ?? 'a program'
  return [
    critical(
      'solana_assign',
      'HIGH RISK — this hands your account to a program',
      [`It makes the program ${program} the owner of your account ${bs58.encode(wallet)}: that program could then move your SOL.`],
      'I understand this hands my account to a program',
      'hands your account to a program',
    ),
  ]
}

function stakeFindings(ix: SolanaInstruction, wallet: Uint8Array): readonly RiskFinding[] {
  const instruction = u32At(ix.data, 0)
  // Withdraw: [stake, recipient, clock, stake history, withdraw authority, custodian?]; data [u32 4, u64 lamports]
  if (instruction === STAKE_WITHDRAW) {
    const lamports = u64At(ix.data, 4)
    if (lamports === null || lamports === 0n || !same(ix.accounts[4], wallet) || same(ix.accounts[1], wallet)) return []
    return [solTransfer(`It withdraws ${sol(lamports)} from your stake account ${named(ix.accounts[0])} to ${named(ix.accounts[1])}.`, lamports)]
  }
  // Authorize / AuthorizeChecked: the authority is account 2; the seeded ones: the base, account 1.
  const authorityIndex =
    instruction === STAKE_AUTHORIZE || instruction === STAKE_AUTHORIZE_CHECKED
      ? 2
      : instruction === STAKE_AUTHORIZE_WITH_SEED || instruction === STAKE_AUTHORIZE_CHECKED_WITH_SEED
        ? 1
        : null
  if (authorityIndex === null || !same(ix.accounts[authorityIndex], wallet)) return []
  const checked = instruction === STAKE_AUTHORIZE_CHECKED || instruction === STAKE_AUTHORIZE_CHECKED_WITH_SEED
  const newAuthority = checked ? (ix.accounts[3] === null || ix.accounts[3] === undefined ? null : bs58.encode(ix.accounts[3])) : keyAt(ix.data, 4)
  return [
    critical(
      'solana_stake_authority',
      'HIGH RISK — this hands over control of a stake account',
      [`It changes who controls the stake account ${named(ix.accounts[0])}${newAuthority === null ? '' : ` to ${newAuthority}`}.`],
      'I understand this hands over a stake account',
      'hands over control of your stake',
    ),
  ]
}

function critical(code: RiskCode, headline: string, body: readonly string[], confirm: string, dialogReason: string): RiskFinding {
  return { code, level: 'critical', headline, body: [...body, CONTINUE_ONLY_IF_TRUSTED], confirm, dialogLine: dialogLine('critical', [dialogReason], 'review this transaction') }
}
