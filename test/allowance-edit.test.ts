import { describe, expect, it } from 'vitest'
import { ethers } from 'ethers'
import { readDappTransaction } from '../src/dapp-transaction.js'
import {
  applyAllowanceEdit,
  AS_REQUESTED,
  describeAllowanceEditError,
  editableAllowanceOf,
  editFromChoice,
  effectiveAllowanceParams,
  expirationPresetsFor,
  parseTokenAmount,
  typedAmountText,
} from '../src/allowance-edit.js'
import { assessEvmRequest } from '../src/assess-evm.js'
import { REGISTRY } from './fixtures/registry.js'

const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'
const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3'
const OWNER = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94'
const SPENDER = '0x000000000000000000000000000000000000dEaD'
const NOW = 1_800_000_000n
const word = (n: bigint): string => n.toString(16).padStart(64, '0')
const addr = (a: string): string => word(BigInt(a))
const req = (to: string, data: string, extra: Readonly<Record<string, unknown>> = {}) => ({
  method: 'eth_sendTransaction',
  params: [{ from: OWNER, to, value: '0x0', data, gas: '0x5208', ...extra }, 'second'],
  chainId: 1,
  registry: REGISTRY,
})
const dataOf = (params: readonly unknown[]): string => {
  const tx = readDappTransaction(params[0])
  return tx.ok && tx.value.data !== null ? tx.value.data : ''
}

describe('editableAllowanceOf', () => {
  it('reads approve, increaseAllowance and increaseApproval, with the token from the registry', () => {
    expect(editableAllowanceOf(req(USDC, `0x095ea7b3${addr(SPENDER)}${word(ethers.MaxUint256)}`))).toEqual({
      kind: 'erc20',
      selector: '0x095ea7b3',
      token: USDC,
      spender: SPENDER,
      requestedAmount: ethers.MaxUint256,
      requestedUnlimited: true,
      requestedExpiration: null,
      decimals: 6,
      symbol: 'USDC',
    })
    expect(editableAllowanceOf(req(USDC, `0x39509351${addr(SPENDER)}${word(5n)}`))?.selector).toBe('0x39509351')
    expect(editableAllowanceOf(req(USDC, `0xd73dd623${addr(SPENDER)}${word(5n)}`))?.selector).toBe('0xd73dd623')
  })

  it('reads a Permit2 approve on Permit2 only, and nothing for revocations or other calls', () => {
    const p2 = `0x87517c45${addr(USDC)}${addr(SPENDER)}${word(100n)}${word(NOW + 10_000_000n)}`
    expect(editableAllowanceOf(req(PERMIT2, p2))).toMatchObject({ kind: 'permit2', token: USDC, requestedExpiration: NOW + 10_000_000n })
    expect(editableAllowanceOf(req(SPENDER, p2))).toBeNull()
    expect(editableAllowanceOf(req(PERMIT2, `0x87517c45${addr(USDC)}${addr(SPENDER)}${word(1n << 160n)}${word(NOW)}`))).toBeNull()
    expect(editableAllowanceOf(req(USDC, `0x095ea7b3${addr(SPENDER)}${word(0n)}`))).toBeNull()
    expect(editableAllowanceOf(req(USDC, `0xa22cb465${addr(SPENDER)}${word(1n)}`))).toBeNull()
    expect(editableAllowanceOf({ method: 'personal_sign', params: [], chainId: 1, registry: REGISTRY })).toBeNull()
    expect(editableAllowanceOf({ method: 'eth_sendTransaction', params: [{ to: 'nope' }], chainId: 1, registry: REGISTRY })).toBeNull()
  })

  // On a contract the registry does not know, approve's amount may be an NFT id — "lowering" it
  // would approve another NFT. approveAndCall: re-encoding would drop its call.
  it('offers no edit for an approval on an unknown contract, nor for approveAndCall', () => {
    expect(editableAllowanceOf(req(SPENDER, `0x095ea7b3${addr(OWNER)}${word(1234n)}`))).toBeNull()
    expect(editableAllowanceOf(req(USDC, `0xcae9ca51${addr(SPENDER)}${word(5n)}${word(96n)}${word(0n)}`))).toBeNull()
  })
})

describe('applyAllowanceEdit', () => {
  it('rewrites only the amount, drops input and keeps every other key and param', () => {
    const call = `0x095ea7b3${addr(SPENDER)}${word(ethers.MaxUint256)}`
    const r = applyAllowanceEdit(req(USDC, call, { input: call }), { amount: 7_000_000n, expiration: null }, NOW)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const [tx, second] = r.value
    expect(second).toBe('second')
    expect(tx).toMatchObject({ from: OWNER, to: USDC, gas: '0x5208', value: '0x0', data: `0x095ea7b3${addr(SPENDER)}${word(7_000_000n)}` })
    expect(typeof tx === 'object' && tx !== null && Object.prototype.hasOwnProperty.call(tx, 'input')).toBe(false)
  })

  it('drops bytes trailing the arguments', () => {
    const r = applyAllowanceEdit(req(USDC, `0x095ea7b3${addr(SPENDER)}${word(100n)}deadbeef`), { amount: 1n, expiration: null }, NOW)
    expect(r.ok && dataOf(r.value)).toBe(`0x095ea7b3${addr(SPENDER)}${word(1n)}`)
  })

  it('refuses zero, more than requested, and a Permit2 expiration out of bounds', () => {
    const erc = req(USDC, `0x095ea7b3${addr(SPENDER)}${word(100n)}`)
    expect(applyAllowanceEdit(erc, { amount: 0n, expiration: null }, NOW)).toEqual({ ok: false, error: 'zero_amount' })
    expect(applyAllowanceEdit(erc, { amount: 101n, expiration: null }, NOW)).toEqual({ ok: false, error: 'above_requested' })
    expect(applyAllowanceEdit(erc, { amount: 50n, expiration: NOW + 5n }, NOW)).toEqual({ ok: false, error: 'no_expiration' })
    const p2 = req(PERMIT2, `0x87517c45${addr(USDC)}${addr(SPENDER)}${word(100n)}${word(NOW + 1_000n)}`)
    expect(applyAllowanceEdit(p2, { amount: 50n, expiration: NOW - 1n }, NOW)).toEqual({ ok: false, error: 'expiration_in_past' })
    expect(applyAllowanceEdit(p2, { amount: 50n, expiration: NOW + 2_000n }, NOW)).toEqual({ ok: false, error: 'expiration_after_requested' })
    const ok = applyAllowanceEdit(p2, { amount: 50n, expiration: NOW + 500n }, NOW)
    expect(ok.ok && dataOf(ok.value)).toBe(`0x87517c45${addr(USDC)}${addr(SPENDER)}${word(50n)}${word(NOW + 500n)}`)
    const keep = applyAllowanceEdit(p2, { amount: 50n, expiration: null }, NOW)
    expect(keep.ok && dataOf(keep.value)).toBe(`0x87517c45${addr(USDC)}${addr(SPENDER)}${word(50n)}${word(NOW + 1_000n)}`)
    const sameBlock = req(PERMIT2, `0x87517c45${addr(USDC)}${addr(SPENDER)}${word(100n)}${word(0n)}`)
    expect(applyAllowanceEdit(sameBlock, { amount: 50n, expiration: NOW + 5n }, NOW)).toEqual({ ok: false, error: 'expiration_not_editable' })
    expect(applyAllowanceEdit({ method: 'personal_sign', params: [], chainId: 1, registry: REGISTRY }, { amount: 1n, expiration: null }, NOW)).toEqual({ ok: false, error: 'not_editable' })
  })

  it('an edit lowers a verified unlimited grant to info, never an unverified one below critical', () => {
    const toPermit2 = req(USDC, `0x095ea7b3${addr(PERMIT2)}${word(ethers.MaxUint256)}`)
    const toDrainer = req(USDC, `0x095ea7b3${addr(SPENDER)}${word(ethers.MaxUint256)}`)
    const level = (r: ReturnType<typeof req>, params: readonly unknown[]) => assessEvmRequest({ method: r.method, params, chainId: 1, prices: {}, origin: [], walletAddress: null, attestedHost: null, registry: REGISTRY }).level
    const lowered = applyAllowanceEdit(toPermit2, { amount: 1_000_000n, expiration: null }, NOW)
    expect(level(toPermit2, toPermit2.params)).toBe('caution')
    expect(lowered.ok && level(toPermit2, lowered.value)).toBe('info')
    const stillCritical = applyAllowanceEdit(toDrainer, { amount: 1n, expiration: null }, NOW)
    expect(stillCritical.ok && level(toDrainer, stillCritical.value)).toBe('critical')
  })
})

describe('choices and amounts', () => {
  it('parses token amounts', () => {
    expect(parseTokenAmount('1.5', 6)).toEqual({ ok: true, value: 1_500_000n })
    expect(parseTokenAmount(' 2 ', 0)).toEqual({ ok: true, value: 2n })
    expect(parseTokenAmount('', 6)).toEqual({ ok: false, error: 'empty' })
    expect(parseTokenAmount('1e3', 6)).toEqual({ ok: false, error: 'not_a_number' })
    expect(parseTokenAmount('-1', 6)).toEqual({ ok: false, error: 'not_a_number' })
    expect(parseTokenAmount('1.1234567', 6)).toEqual({ ok: false, error: 'too_many_decimals' })
    expect(parseTokenAmount('9'.repeat(90), 0)).toEqual({ ok: false, error: 'too_large' })
    // A pasted number past what parseUnits holds threw in the screen's render.
    expect(parseTokenAmount('9'.repeat(160), 6)).toEqual({ ok: false, error: 'too_large' })
    // Amounts are shown grouped ("5,000"); typed back grouped they read as shown, not as 5.
    expect(parseTokenAmount('1,000', 6)).toEqual({ ok: true, value: 1_000_000_000n })
    expect(parseTokenAmount('2,000,000.5', 6)).toEqual({ ok: true, value: 2_000_000_500_000n })
    expect(parseTokenAmount('1,5', 6)).toEqual({ ok: true, value: 1_500_000n })
    expect(parseTokenAmount('9'.repeat(400), 6)).toEqual({ ok: false, error: 'too_large' })
    expect(parseTokenAmount('1.0', 0)).toEqual({ ok: true, value: 1n })
    expect(parseTokenAmount('0,5', 6)).toEqual({ ok: true, value: 500_000n })
    // A group never starts with 0 — "0,500" is half a token, as a decimal-comma keypad types it.
    expect(parseTokenAmount('0,500', 6)).toEqual({ ok: true, value: 500_000n })
    expect(parseTokenAmount('0,001', 6)).toEqual({ ok: true, value: 1_000n })
    expect(parseTokenAmount('00,500', 6)).toEqual({ ok: true, value: 500_000n })
    expect(parseTokenAmount('0,038,788', 6)).toEqual({ ok: false, error: 'not_a_number' })
    expect(parseTokenAmount('12,345.678', 6)).toEqual({ ok: true, value: 12_345_678_000n })
  })

  it('says what a typed amount reads as, before it is approved', () => {
    const e = editableAllowanceOf(req(USDC, `0x095ea7b3${addr(SPENDER)}${word(ethers.MaxUint256)}`))
    expect(e).not.toBeNull()
    if (e === null) return
    expect(typedAmountText(e, '1,500')).toBe('1,500 USDC')
    expect(typedAmountText(e, '1,5')).toBe('1.5 USDC')
    expect(typedAmountText(e, '0,500')).toBe('0.5 USDC')
    expect(typedAmountText(e, 'abc')).toBeNull()
    expect(typedAmountText({ ...e, decimals: null, symbol: null }, '1000000')).toBe('1,000,000 base units')
  })

  it('offers presets shorter than the request only', () => {
    const e = editableAllowanceOf(req(PERMIT2, `0x87517c45${addr(USDC)}${addr(SPENDER)}${word(100n)}${word(NOW + 3n * 86_400n)}`))
    expect(e === null ? [] : expirationPresetsFor(e, NOW).map((p) => p.label)).toEqual(['1 day'])
    const erc = editableAllowanceOf(req(USDC, `0x095ea7b3${addr(SPENDER)}${word(100n)}`))
    expect(erc === null ? null : expirationPresetsFor(erc, NOW)).toEqual([])
  })

  it('turns the screen choice into an edit, or none for "as requested"', () => {
    const e = editableAllowanceOf(req(USDC, `0x095ea7b3${addr(SPENDER)}${word(ethers.MaxUint256)}`))
    if (e === null) throw new Error('not editable')
    expect(editFromChoice(e, AS_REQUESTED, NOW)).toEqual({ ok: true, value: null })
    expect(editFromChoice(e, { amount: { kind: 'custom', text: '25' }, expiration: { kind: 'requested' } }, NOW)).toEqual({ ok: true, value: { amount: 25_000_000n, expiration: null } })
    expect(editFromChoice(e, { amount: { kind: 'custom', text: 'abc' }, expiration: { kind: 'requested' } }, NOW)).toEqual({ ok: false, error: 'not_a_number' })
    expect(editFromChoice(e, { amount: { kind: 'custom', text: '0' }, expiration: { kind: 'requested' } }, NOW)).toEqual({ ok: false, error: 'zero_amount' })
  })

  it('gives the params a choice makes, or none for the request as it came', () => {
    const r = req(USDC, `0x095ea7b3${addr(SPENDER)}${word(ethers.MaxUint256)}`)
    expect(effectiveAllowanceParams(r, AS_REQUESTED, NOW)).toEqual({ ok: true, value: null })
    const edited = effectiveAllowanceParams(r, { amount: { kind: 'custom', text: '2.5' }, expiration: { kind: 'requested' } }, NOW)
    expect(edited.ok && edited.value !== null && dataOf(edited.value)).toBe(`0x095ea7b3${addr(SPENDER)}${word(2_500_000n)}`)
    expect(effectiveAllowanceParams({ method: 'personal_sign', params: [], chainId: 1, registry: REGISTRY }, AS_REQUESTED, NOW)).toEqual({ ok: true, value: null })
  })

  it('has a sentence for every error', () => {
    for (const error of ['not_editable', 'zero_amount', 'above_requested', 'amount_too_large', 'expiration_not_editable', 'no_expiration', 'expiration_in_past', 'expiration_after_requested', 'empty', 'not_a_number', 'too_many_decimals', 'too_large'] as const) {
      expect(describeAllowanceEditError(error).length).toBeGreaterThan(10)
    }
  })
})
