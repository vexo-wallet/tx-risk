/**
 * The risk of a Solana dApp transaction: messages built byte by byte, legacy and v0.
 */

import { describe, expect, it } from 'vitest'
import bs58 from 'bs58'
import { assessSolanaTransaction, solanaInstructionsOf } from '../src/assess-solana.js'
import { DIALOG_LINE_MAX } from '../src/risk-text.js'
import { REGISTRY } from './fixtures/registry.js'

const key = (fill: number): Uint8Array => new Uint8Array(32).fill(fill)
const WALLET = key(1)
const OTHER = key(2)
const TARGET = key(3)
const MULTISIG = key(4)
const TOKEN = bs58.decode('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
const TOKEN_2022 = bs58.decode('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb')
const SYSTEM = bs58.decode('11111111111111111111111111111111')
const STAKE = bs58.decode('Stake11111111111111111111111111111111111111')
const USDC_MINT = bs58.decode('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')

function compactU16(n: number): number[] {
  const out: number[] = []
  let v = n
  for (;;) {
    const b = v & 0x7f
    v >>= 7
    if (v === 0) {
      out.push(b)
      return out
    }
    out.push(b | 0x80)
  }
}
const u64 = (n: bigint): number[] => Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(8 * i)) & 0xffn))
const u32 = (n: number): number[] => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff]

type Ix = Readonly<{ program: number; accounts: readonly number[]; data: readonly number[] }>

function message(p: Readonly<{ v0?: boolean; keys: readonly Uint8Array[]; instructions: readonly Ix[] }>): Uint8Array {
  const bytes: number[] = []
  if (p.v0 === true) bytes.push(0x80)
  bytes.push(1, 0, 0)
  bytes.push(...compactU16(p.keys.length))
  for (const k of p.keys) bytes.push(...k)
  bytes.push(...new Array<number>(32).fill(7))
  bytes.push(...compactU16(p.instructions.length))
  for (const ix of p.instructions) bytes.push(ix.program, ...compactU16(ix.accounts.length), ...ix.accounts, ...compactU16(ix.data.length), ...ix.data)
  if (p.v0 === true) bytes.push(...compactU16(1), ...new Array<number>(32).fill(9), ...compactU16(1), 0, ...compactU16(0))
  return Uint8Array.from(bytes)
}
const transaction = (msg: Uint8Array): Uint8Array => Uint8Array.from([...compactU16(1), ...new Array<number>(64).fill(0), ...msg])
const assess = (keys: readonly Uint8Array[], instructions: readonly Ix[], v0 = false) => assessSolanaTransaction(transaction(message({ v0, keys, instructions })), WALLET, REGISTRY)
const codes = (a: ReturnType<typeof assess>): readonly string[] => a.findings.map((f) => f.code)

// Keys: 0 wallet (fee payer, signer), 1 other, 2 target account, 3 token program, 4 multisig, 5 mint.
const KEYS = [WALLET, OTHER, TARGET, TOKEN, MULTISIG, USDC_MINT]
const setAuthority = (type: number, authority = 0, newKey: Uint8Array | null = OTHER): Ix => ({
  program: 3,
  accounts: [2, authority],
  data: [6, type, ...(newKey === null ? [0] : [1, ...newKey])],
})

describe('SPL Token', () => {
  it('a new owner of a token account the wallet holds is critical, naming the new owner', () => {
    const a = assess(KEYS, [setAuthority(2)])
    expect(a.level).toBe('critical')
    expect(codes(a)).toEqual(['solana_owner_change'])
    expect(a.findings[0]?.body[0]).toBe(`It makes ${bs58.encode(OTHER)} the owner of the token account ${bs58.encode(TARGET)}: the tokens in it stop being yours.`)
    expect(a.findings[0]?.dialogLine).toBe('HIGH RISK: gives away a token account')
  })

  it('a close authority handed over is critical; another authority a caution; "nobody" when cleared', () => {
    expect(codes(assess(KEYS, [setAuthority(3)]))).toEqual(['solana_close_authority_change'])
    const mint = assess(KEYS, [setAuthority(0, 0, null)])
    expect(codes(mint)).toEqual(['solana_other_authority_change'])
    expect(mint.level).toBe('caution')
    expect(mint.findings[0]?.body[0]).toContain('to nobody')
  })

  it('reads Token-2022 alike', () => {
    expect(codes(assess([WALLET, OTHER, TARGET, TOKEN_2022], [setAuthority(2)]))).toEqual(['solana_owner_change'])
  })

  it('says nothing when another account holds the authority', () => {
    expect(assess(KEYS, [setAuthority(2, 1)]).findings).toEqual([])
  })

  it('the wallet among the multisig signers acts', () => {
    expect(codes(assess(KEYS, [{ program: 3, accounts: [2, 4, 0], data: [6, 2, 1, ...OTHER] }]))).toEqual(['solana_owner_change'])
  })

  it('a delegate is critical, a zero one nothing; ApproveChecked in the token units', () => {
    expect(codes(assess(KEYS, [{ program: 3, accounts: [2, 1, 0], data: [4, ...u64(5n)] }]))).toEqual(['solana_delegate'])
    expect(assess(KEYS, [{ program: 3, accounts: [2, 1, 0], data: [4, ...u64(0n)] }]).findings).toEqual([])
    const all = assess(KEYS, [{ program: 3, accounts: [2, 1, 0], data: [4, ...u64((1n << 64n) - 1n)] }])
    expect(all.findings[0]?.body[0]).toContain('move all the tokens in it')
    const checked = assess(KEYS, [{ program: 3, accounts: [2, 5, 1, 0], data: [13, ...u64(1_500_000n), 6] }])
    expect(checked.findings[0]?.body[0]).toContain('up to 1.5 USDC')
  })

  it('merges repeated instructions into one finding that says how many', () => {
    const ix: Ix = { program: 3, accounts: [2, 1, 0], data: [4, ...u64(5n)] }
    const a = assess(KEYS, [ix, ix, ix])
    expect(codes(a)).toEqual(['solana_delegate'])
    expect(a.findings[0]?.body).toContain('This transaction does this 3 times.')
    expect(a.findings[0]?.body.at(-1)).toBe('Only continue if you trust this site completely.')
  })

  // A decoy first instruction hid what the later ones grant.
  it('names every distinct grant of a repeated instruction, not only the first', () => {
    const decoy: Ix = { program: 3, accounts: [2, 1, 0], data: [4, ...u64(1n)] }
    const drain: Ix = { program: 3, accounts: [2, 4, 0], data: [4, ...u64((1n << 64n) - 1n)] }
    const body = assess(KEYS, [decoy, drain]).findings[0]?.body ?? []
    expect(body.some((line) => line.includes('up to 1 base units'))).toBe(true)
    expect(body.some((line) => line.includes(`${bs58.encode(MULTISIG)} move all the tokens in it`))).toBe(true)
  })

  it('shows an amount in base units when its decimals are past any mint', () => {
    const odd = assess(KEYS, [{ program: 3, accounts: [2, 5, 1, 0], data: [13, ...u64(5n), 200] }])
    expect(codes(odd)).toEqual(['solana_delegate'])
    expect(odd.findings[0]?.body[0]).toContain('up to 5 base units')
  })
})

describe('System and Stake', () => {
  it("Assign of the wallet's own account is critical; of another account nothing", () => {
    const keys = [WALLET, OTHER, SYSTEM]
    const a = assess(keys, [{ program: 2, accounts: [0], data: [...u32(1), ...OTHER] }])
    expect(codes(a)).toEqual(['solana_assign'])
    expect(a.findings[0]?.body[0]).toContain(`the program ${bs58.encode(OTHER)}`)
    expect(assess(keys, [{ program: 2, accounts: [1], data: [...u32(1), ...OTHER] }]).findings).toEqual([])
  })

  it('a stake authority handed over by the wallet is critical, in each form', () => {
    const keys = [WALLET, OTHER, TARGET, STAKE]
    expect(codes(assess(keys, [{ program: 3, accounts: [2, 1, 0], data: [...u32(1), ...OTHER, ...u32(1)] }]))).toEqual(['solana_stake_authority'])
    expect(codes(assess(keys, [{ program: 3, accounts: [2, 1, 0, 1], data: [...u32(10), ...u32(0)] }]))).toEqual(['solana_stake_authority'])
    expect(codes(assess(keys, [{ program: 3, accounts: [2, 0, 1], data: [...u32(8), ...OTHER, ...u32(1)] }]))).toEqual(['solana_stake_authority'])
    expect(assess(keys, [{ program: 3, accounts: [2, 1, 1], data: [...u32(1), ...OTHER, ...u32(1)] }]).findings).toEqual([])
  })
})

// The desktop confirm names no destination or amount — the engine does, for what the wallet sends.
describe('what the wallet sends', () => {
  it('a SOL transfer from the wallet is info, naming the destination and the amount', () => {
    const a = assess([WALLET, OTHER, SYSTEM], [{ program: 2, accounts: [0, 1], data: [...u32(2), ...u64(1_500_000_000n)] }])
    expect(a.level).toBe('info')
    expect(codes(a)).toEqual(['solana_transfer'])
    expect(a.findings[0]?.body[0]).toBe(`It sends 1.5 SOL from your wallet to ${bs58.encode(OTHER)}.`)
    expect(a.findings[0]?.dialogLine).toBeNull()
    // From another account, or of nothing: nothing to say.
    expect(assess([WALLET, OTHER, SYSTEM], [{ program: 2, accounts: [1, 0], data: [...u32(2), ...u64(5n)] }]).findings).toEqual([])
    expect(assess([WALLET, OTHER, SYSTEM], [{ program: 2, accounts: [0, 1], data: [...u32(2), ...u64(0n)] }]).findings).toEqual([])
  })

  it('a token transfer by the wallet is info: base units, or the mint units with TransferChecked', () => {
    const plain = assess(KEYS, [{ program: 3, accounts: [2, 1, 0], data: [3, ...u64(7n)] }])
    expect(codes(plain)).toEqual(['solana_transfer'])
    expect(plain.findings[0]?.body[0]).toBe(`It sends 7 base units of a token from your token account ${bs58.encode(TARGET)} to the token account ${bs58.encode(OTHER)}.`)
    const checked = assess(KEYS, [{ program: 3, accounts: [2, 5, 1, 0], data: [12, ...u64(2_500_000n), 6] }])
    expect(checked.findings[0]?.body[0]).toContain('It sends 2.5 USDC from your token account')
    // Another account's authority: nothing.
    expect(assess(KEYS, [{ program: 3, accounts: [2, 1, 4], data: [3, ...u64(7n)] }]).findings).toEqual([])
  })

  // A mint the registry does not ship is named as an unknown one, whatever symbol its creator gave it (an airdropped
  // "JUP" is not Jupiter): only RiskRegistry.solanaToken names a mint.
  it('a mint the registry does not ship is named as an unknown one', () => {
    const FAKE_MINT = key(9)
    const keys = [WALLET, OTHER, TARGET, TOKEN, MULTISIG, FAKE_MINT]
    const transfer = { program: 3, accounts: [2, 5, 1, 0], data: [12, ...u64(2_500_000n), 6] }
    expect(assess(keys, [transfer]).findings[0]?.body[0]).toContain('It sends 2.5 tokens from your token account')
  })

  it('many transfers merge into one finding naming each', () => {
    const a = assess(KEYS, [
      { program: 3, accounts: [2, 1, 0], data: [3, ...u64(1n)] },
      { program: 3, accounts: [2, 4, 0], data: [3, ...u64(2n)] },
    ])
    expect(codes(a)).toEqual(['solana_transfer'])
    expect(a.findings[0]?.body).toContain('This transaction does this 2 times.')
    expect(a.findings[0]?.body.some((line) => line.includes(bs58.encode(MULTISIG)))).toBe(true)
  })

  it('closing a token account into another account is a caution; into the wallet nothing', () => {
    const away = assess(KEYS, [{ program: 3, accounts: [2, 1, 0], data: [9] }])
    expect(away.level).toBe('caution')
    expect(codes(away)).toEqual(['solana_close_account'])
    expect(away.findings[0]?.body[0]).toContain(`to ${bs58.encode(OTHER)}, not to your wallet`)
    expect(away.findings[0]?.dialogLine).toBe('CAUTION: closes a token account to another address')
    expect(assess(KEYS, [{ program: 3, accounts: [2, 0, 0], data: [9] }]).findings).toEqual([])
    expect(assess(KEYS, [{ program: 3, accounts: [2, 1, 4], data: [9] }]).findings).toEqual([])
  })
})

// SOL leaving by other instructions, and decoys that pushed the big transfer out of sight.
describe('what the wallet sends — the other ways out', () => {
  it('CreateAccount, TransferWithSeed and a stake Withdraw from the wallet are named', () => {
    const create = assess([WALLET, OTHER, SYSTEM], [{ program: 2, accounts: [0, 1], data: [...u32(0), ...u64(1000n * 10n ** 9n), ...u64(0n), ...TARGET] }])
    expect(codes(create)).toEqual(['solana_transfer'])
    expect(create.findings[0]?.body[0]).toBe(`It moves 1,000 SOL from your wallet into a new account ${bs58.encode(OTHER)}, owned by the program ${bs58.encode(TARGET)}.`)
    const seeded = assess([OTHER, WALLET, TARGET, SYSTEM], [{ program: 3, accounts: [0, 1, 2], data: [...u32(11), ...u64(5n * 10n ** 9n), ...u64(1n), 97, ...WALLET] }])
    expect(seeded.findings[0]?.body[0]).toBe(`It sends 5 SOL from an account of your wallet (${bs58.encode(OTHER)}) to ${bs58.encode(TARGET)}.`)
    const keys = [WALLET, OTHER, TARGET, STAKE]
    const withdraw = assess(keys, [{ program: 3, accounts: [2, 1, 1, 1, 0], data: [...u32(4), ...u64(7n * 10n ** 9n)] }])
    expect(withdraw.findings[0]?.body[0]).toBe(`It withdraws 7 SOL from your stake account ${bs58.encode(TARGET)} to ${bs58.encode(OTHER)}.`)
    expect(assess(keys, [{ program: 3, accounts: [2, 0, 1, 1, 0], data: [...u32(4), ...u64(7n)] }]).findings).toEqual([])
  })

  // A spam token's huge base-unit counts outranked lamports.
  it('names SOL before any token, however many base units the token transfers carry', () => {
    const spam = [1, 2, 3, 4, 5].map((n): Ix => ({ program: 3, accounts: [2, 1, 0], data: [3, ...u64(BigInt(n) * 10n ** 18n)] }))
    const big: Ix = { program: 6, accounts: [0, 1], data: [...u32(2), ...u64(1000n * 10n ** 9n)] }
    const a = assess([WALLET, OTHER, TARGET, TOKEN, MULTISIG, USDC_MINT, SYSTEM], [...spam, big])
    expect(a.findings[0]?.body[0]).toBe(`It sends 1,000 SOL from your wallet to ${bs58.encode(OTHER)}.`)
  })

  it("a Token-2022 TransferCheckedWithFee by the wallet is named", () => {
    const a = assess([WALLET, OTHER, TARGET, TOKEN_2022, MULTISIG, USDC_MINT], [{ program: 3, accounts: [2, 5, 1, 0], data: [26, 1, ...u64(2_000_000n), 6, ...u64(0n)] }])
    expect(codes(a)).toEqual(['solana_transfer'])
    expect(a.findings[0]?.body[0]).toContain('It sends 2 USDC from your token account')
  })

  it('names the largest transfers first, whatever their order', () => {
    const decoys = [1n, 2n, 3n, 4n, 5n].map((n): Ix => ({ program: 2, accounts: [0, 1], data: [...u32(2), ...u64(n)] }))
    const big: Ix = { program: 2, accounts: [0, 2], data: [...u32(2), ...u64(1000n * 10n ** 9n)] }
    const a = assess([WALLET, OTHER, TARGET, SYSTEM].slice(0, 3).concat([SYSTEM]), [...decoys.map((d) => ({ ...d, program: 3 })), { ...big, program: 3 }])
    expect(a.findings[0]?.body[0]).toBe(`It sends 1,000 SOL from your wallet to ${bs58.encode(TARGET)}.`)
    expect(a.findings[0]?.body).toContain('This transaction does this 6 times.')
  })
})

describe('reading', () => {
  it('reads v0 messages; a lookup-table entry is never the wallet', () => {
    expect(codes(assess(KEYS, [setAuthority(2)], true))).toEqual(['solana_owner_change'])
    // Account index 6 is past the six static keys: an address-lookup-table entry.
    expect(assess(KEYS, [{ program: 3, accounts: [2, 6], data: [6, 2, 1, ...OTHER] }], true).findings).toEqual([])
    const instructions = solanaInstructionsOf(message({ v0: true, keys: KEYS, instructions: [{ program: 3, accounts: [6], data: [1] }] }))
    expect(instructions.ok && instructions.value[0]?.accounts).toEqual([null])
  })

  it('a program outside the static keys, or bytes that are no transaction, cannot be checked: critical', () => {
    expect(codes(assess(KEYS, [{ program: 9, accounts: [], data: [] }]))).toEqual(['unassessed'])
    expect(codes(assessSolanaTransaction(Uint8Array.from([1, 2, 3]), WALLET, REGISTRY))).toEqual(['unassessed'])
    expect(assessSolanaTransaction(Uint8Array.from([1, 2, 3]), WALLET, { ...REGISTRY, walletName: 'Acme Wallet' }).findings[0]?.headline).toBe('HIGH RISK — Acme Wallet could not check this request')
    expect(() => assessSolanaTransaction(new Uint8Array(0), WALLET, REGISTRY)).not.toThrow()
  })

  it('every dialog line fits one dialog line, the close-account one included', () => {
    const close: Ix = { program: 3, accounts: [2, 1, 0], data: [9] }
    for (const f of assess(KEYS, [close]).findings) expect((f.dialogLine ?? '').length).toBeLessThanOrEqual(DIALOG_LINE_MAX)
  })

  it('every dialog line fits one dialog line', () => {
    const all = [setAuthority(2), setAuthority(3), setAuthority(0), { program: 3, accounts: [2, 1, 0], data: [4, ...u64(5n)] }]
    for (const ix of all) {
      for (const f of assess(KEYS, [ix]).findings) expect((f.dialogLine ?? '').length).toBeLessThanOrEqual(DIALOG_LINE_MAX)
    }
  })
})
