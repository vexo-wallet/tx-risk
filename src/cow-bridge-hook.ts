/**
 * CoW's cross-chain bridge hook: the one delegatecall CoW's SDK signs in an
 * `ExecuteHooks` to bridge what a cross-chain order paid the user's CoW Shed account — Weiroll's VM running the plan
 * cow-sdk `createAcrossDepositCall` builds:
 *   1. STATICCALL inputToken.balanceOf(account)              → A
 *   2. CALL AcrossMath.multiplyAndSubtract(A, feePct)        → B   (A × (1 − feePct / 1e18))
 *   3. CALL inputToken.approve(SpokePool, A)
 *   4. CALL SpokePool.depositV3(account, recipient, inputToken, outputToken, A, B, destinationChainId, exclusiveRelayer,
 *        quoteTimestamp, fillDeadline, exclusivityParameter, message = empty)
 * Exactly that, and nothing else: any other command, flag, target, slot, value or encoding is null — unread, and the
 * delegatecall stays critical. The state is simulated in order: a slot read after a command wrote it holds that
 * command's result — the planner reuses freed slots (the fee's for B), and a crafted plan could make a literal read as
 * anything.
 *
 * Pinned, checked 2026-10-27: Weiroll's DeployableVM (enso-weiroll; Sourcify exact match; one code on the 7 mainnets;
 * it refuses to run but by delegatecall), Across's MathContract on the three chains CoW's SDK bridges from with Across
 * (Sourcify exact match; `A − A × b / 1e18`, `b ≤ 1e18`; called on-chain), the Across SpokePools of the verified list.
 * Bungee's hook (BungeeApproveAndBridgeV1) is not read: the SDK builds it from Bungee's API, retired (HTTP 410).
 */

import { ethers } from 'ethers'
import { verifiedServiceOf } from './verified-contracts.js'

/**
 * What CoW's Across hook bridges: from the account, to `recipient` on `destinationChainId`, less `feePct` (1e18 =
 * 100%); `exclusiveRelayer` alone may deliver it at first when `exclusivity` is not 0. `via`: the router the deposit
 * goes through (Bungee), null when the plan deposits itself; `decimals`: the input's and the output's decimals the
 * route converts the amount with, when it takes them from the signed data (Bungee) — null when it does not convert.
 */
export type AcrossBridge = Readonly<{
  spokePool: string
  depositor: string
  recipient: string
  inputToken: string
  outputToken: string
  destinationChainId: bigint
  feePct: bigint
  exclusiveRelayer: string
  exclusivity: bigint
  via: 'Bungee' | null
  decimals: Readonly<{ input: number; output: number }> | null
}>

const WEIROLL_VM = '0x9585c3062Df1C247d5E373Cfca9167F7dC2b5963'

/** Across's MathContract on the chains cow-sdk bridges from with Across (`ACROSS_MATH_CONTRACT_ADDRESSES`). */
const ACROSS_MATH: ReadonlyMap<number, string> = new Map([
  [1, '0xf2ae6728b6f146556977Af0A68bFbf5bADA22863'],
  [42161, '0x5771A4b4029832e79a75De7B485E5fBbec28848f'],
  [8453, '0xd4e943dc6ddc885f6229ce33c2e3dfe402a12c81'],
])

const BALANCE_OF = '0x70a08231'
const MULTIPLY_AND_SUBTRACT = '0x029beb8e'
const APPROVE = '0x095ea7b3'
/** depositV3(address,address,address,address,uint256,uint256,uint256,address,uint32,uint32,uint32,bytes) */
const DEPOSIT_V3 = '0x7b939232'

/** Weiroll flags (enso-weiroll VM.sol): the call types the plan uses, and the extended-command bit. */
const FLAG_CALL = 0x01
const FLAG_STATICCALL = 0x02
const FLAG_EXTENDED_CALL = 0x41
/** An index byte: 0xff ends the arguments (or discards a result); the high bit marks a variable-length value. */
const END = 0xff
const VARIABLE = 0x80
/** The highest plain variable-length index: 0xfb–0xfe are Weiroll's own (dynamic end, tuple, array, the whole state). */
const LAST_VARIABLE_SLOT = 0xfa

const EXECUTE = new ethers.Interface(['function execute(bytes32[] commands, bytes[] state)'])
const EMPTY_BYTES = `0x${'00'.repeat(32)}`
const WORD_BELOW = 1n << 256n
const ADDRESS_BELOW = 1n << 160n
const UINT32_BELOW = 1n << 32n

type Command = Readonly<{ selector: string; flags: number; args: readonly number[]; ret: number; target: string }>

/** What a state slot holds when a command reads it: a literal of the plan, or the result of command #`step`. */
type Slot = Readonly<{ kind: 'literal'; value: string }> | Readonly<{ kind: 'result'; step: number }>

/** The Across bridge `data` delegatecalled at `target` runs from the CoW Shed `account`; null for anything else. */
export function readCowBridgeHook(p: Readonly<{ chainId: number; account: string; target: string; data: string; valueWei: bigint }>): AcrossBridge | null {
  if (p.valueWei !== 0n || p.target.toLowerCase() !== WEIROLL_VM.toLowerCase()) return null
  const math = ACROSS_MATH.get(p.chainId)
  if (math === undefined) return null
  const plan = decodeExecute(p.data)
  if (plan === null) return null
  const commands = commandsOf(plan.commands)
  if (commands === null || commands.length !== 4) return null
  const [balance, fee, approve, deposit] = commands
  if (balance === undefined || fee === undefined || approve === undefined || deposit === undefined) return null
  const slots: Slot[] = plan.state.map((value) => ({ kind: 'literal', value }))
  // A static argument: a 32-byte literal, or a result already written.
  const read = (index: number | undefined): Slot | null => (index === undefined || (index & VARIABLE) !== 0 ? null : slots[index] ?? null)
  const write = (command: Command, step: number): boolean => {
    if (command.ret === END) return true
    if ((command.ret & VARIABLE) !== 0 || command.ret >= slots.length) return false
    slots[command.ret] = { kind: 'result', step }
    return true
  }
  const inputToken = ethers.getAddress(balance.target)

  // 1. balanceOf(account) → A
  if (!shapeIs(balance, BALANCE_OF, FLAG_STATICCALL, 1) || !sameAddress(addressIn(read(balance.args[0])), p.account) || balance.ret === END || !write(balance, 1)) return null
  // 2. multiplyAndSubtract(A, feePct) → B
  const feePct = uintIn(read(fee.args[1]))
  if (!shapeIs(fee, MULTIPLY_AND_SUBTRACT, FLAG_CALL, 2) || !sameAddress(fee.target, math) || !isResult(read(fee.args[0]), 1) || feePct === null) return null
  if (feePct > 10n ** 18n || fee.ret === END || !write(fee, 2)) return null
  // 3. approve(SpokePool, A)
  const spokePool = addressIn(read(approve.args[0]))
  if (!shapeIs(approve, APPROVE, FLAG_CALL, 2) || !sameAddress(approve.target, inputToken) || spokePool === null || !isResult(read(approve.args[1]), 1) || approve.ret !== END) return null
  // 4. depositV3(account, recipient, inputToken, outputToken, A, B, destinationChainId, relayer, three uint32s, "")
  if (!shapeIs(deposit, DEPOSIT_V3, FLAG_EXTENDED_CALL, 12) || !sameAddress(deposit.target, spokePool) || deposit.ret !== END) return null
  if (verifiedServiceOf(p.chainId, spokePool)?.service !== 'Across SpokePool') return null
  const at = (i: number): Slot | null => read(deposit.args[i])
  const depositor = addressIn(at(0))
  const recipient = addressIn(at(1))
  const outputToken = addressIn(at(3))
  const destinationChainId = uintIn(at(6))
  const exclusiveRelayer = addressIn(at(7))
  const exclusivity = uintIn(at(10))
  const message = deposit.args[11]
  if (depositor === null || recipient === null || outputToken === null || destinationChainId === null || exclusiveRelayer === null || exclusivity === null) return null
  if (!sameAddress(addressIn(at(2)), inputToken) || !isResult(at(4), 1) || !isResult(at(5), 2)) return null
  if (![8, 9, 10].every((i) => (uintIn(at(i)) ?? UINT32_BELOW) < UINT32_BELOW)) return null
  // Across to the chain it is on is no bridge CoW builds.
  if (destinationChainId === BigInt(p.chainId)) return null
  // The message, a plain variable-length slot holding nothing — a message makes the recipient run code with what
  // arrives; Weiroll's own index bytes (0xfb–0xfe) are no slot: 0xfe sent the whole state as one.
  if (message === undefined || message < VARIABLE || message > LAST_VARIABLE_SLOT) return null
  const body = slots[message & ~VARIABLE]
  if (body === undefined || body.kind !== 'literal' || body.value !== EMPTY_BYTES) return null
  return { spokePool: ethers.getAddress(spokePool), depositor, recipient, inputToken, outputToken, destinationChainId, feePct, exclusiveRelayer, exclusivity, via: null, decimals: null }
}

function decodeExecute(data: string): Readonly<{ commands: readonly string[]; state: readonly string[] }> | null {
  try {
    const [commands, state] = EXECUTE.decodeFunctionData('execute', data)
    if (!Array.isArray(commands) || !Array.isArray(state)) return null
    const words = commands.filter((c: unknown): c is string => typeof c === 'string').map((c) => c.toLowerCase())
    const values = state.filter((s: unknown): s is string => typeof s === 'string').map((s) => s.toLowerCase())
    if (words.length !== commands.length || values.length !== state.length) return null
    // Only the canonical encoding: what is read is all that is signed.
    if (EXECUTE.encodeFunctionData('execute', [words, values]).toLowerCase() !== data.toLowerCase()) return null
    return { commands: words, state: values }
  } catch {
    return null
  }
}

/** The plan's commands as the VM reads them (an extended command takes the next word for its 32 indices). */
function commandsOf(words: readonly string[]): readonly Command[] | null {
  const commands: Command[] = []
  for (let i = 0; i < words.length; i++) {
    const word = words[i] ?? ''
    const flags = Number.parseInt(word.slice(10, 12), 16)
    const extended = (flags & 0x40) !== 0
    const indices = extended ? words[++i] : `0x${word.slice(12, 24)}`
    if (indices === undefined) return null
    const bytes = indices.slice(2).match(/../g) ?? []
    const all = bytes.map((b) => Number.parseInt(b, 16))
    const end = all.indexOf(END)
    commands.push({
      selector: word.slice(0, 10),
      flags,
      args: end === -1 ? all : all.slice(0, end),
      ret: Number.parseInt(word.slice(24, 26), 16),
      target: ethers.getAddress(`0x${word.slice(26, 66)}`),
    })
  }
  return commands
}

function shapeIs(c: Command, selector: string, flags: number, arity: number): boolean {
  return c.selector === selector && c.flags === flags && c.args.length === arity
}

const sameAddress = (a: string | null, b: string): boolean => a !== null && a.toLowerCase() === b.toLowerCase()

const isResult = (slot: Slot | null, step: number): boolean => slot !== null && slot.kind === 'result' && slot.step === step

/** A 32-byte literal as a uint256; null for a result or anything else. */
function uintIn(slot: Slot | null): bigint | null {
  if (slot === null || slot.kind !== 'literal' || !/^0x[0-9a-f]{64}$/.test(slot.value)) return null
  const value = BigInt(slot.value)
  return value < WORD_BELOW ? value : null
}

/** A 32-byte literal holding an address (its 12 high bytes zero), checksummed; null otherwise. */
function addressIn(slot: Slot | null): string | null {
  const value = uintIn(slot)
  return value === null || value >= ADDRESS_BELOW ? null : ethers.getAddress(`0x${value.toString(16).padStart(40, '0')}`)
}
