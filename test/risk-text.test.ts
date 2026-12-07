import { describe, expect, it } from 'vitest'
import { ethers } from 'ethers'
import {
  amountText,
  DIALOG_LINE_MAX,
  dialogLine,
  dialogSymbol,
  evmNetworkOf,
  grantAmountText,
  isEffectivelyUnlimited,
  knownTokenOf,
  lapseText,
  nativeAmountText,
  permit2Lapse,
  PERMIT2_NEVER,
  tokenLabel,
} from '../src/risk-text.js'
import { assessmentOf, maxLevel, raiseLevel, type RiskFinding } from '../src/risk-types.js'
import { argumentWords, selectorOf, wordAddress } from '../src/abi-words.js'
import { REGISTRY } from './fixtures/registry.js'

const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'
const UNKNOWN = '0x1111111111111111111111111111111111111111'

// 2^128 − 1 read as a bounded grant — calm to a verified spender, never flagged to revoke.
describe('unlimited in effect', () => {
  it('is 2^128 and up, a trillion whole tokens of a known token, or 10^30 base units of an unknown one', () => {
    expect(isEffectivelyUnlimited(REGISTRY, 1, USDC, 2n ** 128n - 1n)).toBe(true)
    expect(isEffectivelyUnlimited(REGISTRY, 1, USDC, 10n ** 18n)).toBe(true)
    expect(isEffectivelyUnlimited(REGISTRY, 1, USDC, 10n ** 18n - 1n)).toBe(false)
    expect(isEffectivelyUnlimited(REGISTRY, 1, UNKNOWN, 10n ** 30n)).toBe(true)
    expect(isEffectivelyUnlimited(REGISTRY, 1, UNKNOWN, 10n ** 30n - 1n)).toBe(false)
    expect(isEffectivelyUnlimited(REGISTRY, null, null, 2n ** 128n)).toBe(true)
  })
})

describe('risk levels', () => {
  it('orders and raises levels', () => {
    expect(maxLevel([])).toBe('info')
    expect(maxLevel(['info', 'critical', 'caution'])).toBe('critical')
    expect(raiseLevel('info')).toBe('caution')
    expect(raiseLevel('caution')).toBe('critical')
    expect(raiseLevel('critical')).toBe('critical')
  })

  it('sorts findings most severe first, stable within a level', () => {
    const f = (code: RiskFinding['code'], level: RiskFinding['level']): RiskFinding => ({ code, level, headline: code, body: [], confirm: null, dialogLine: null })
    const a = assessmentOf(
      [f('unknown_function', 'info'), f('order_unvalued', 'caution'), f('unverified_grant', 'critical'), f('value_to_unknown_contract', 'caution')],
      null,
    )
    expect(a.level).toBe('critical')
    expect(a.findings.map((x) => x.code)).toEqual(['unverified_grant', 'order_unvalued', 'value_to_unknown_contract', 'unknown_function'])
  })
})

describe('ABI words', () => {
  it('reads the selector, the words and an address', () => {
    const data = `0x095ea7b3${'00'.repeat(12)}${UNKNOWN.slice(2)}${'ff'.repeat(32)}`
    expect(selectorOf(data)).toBe('0x095ea7b3')
    expect(selectorOf('0x095e')).toBeNull()
    const words = argumentWords(data, 2)
    expect(words).not.toBeNull()
    expect(wordAddress(words?.[0] ?? 0n)).toBe(ethers.getAddress(UNKNOWN))
    expect(words?.[1]).toBe(ethers.MaxUint256)
    expect(argumentWords(data, 3)).toBeNull()
  })

  it('reads an address from the low 20 bytes even with dirty high bits', () => {
    expect(wordAddress((1n << 200n) | BigInt(UNKNOWN))).toBe(ethers.getAddress(UNKNOWN))
  })
})

describe('wording', () => {
  it('names a registry token on its side only', () => {
    expect(evmNetworkOf(REGISTRY, 1)).toEqual({ name: 'Ethereum', testnet: false, nativeSymbol: 'ETH', nativeCoingeckoId: 'ethereum' })
    expect(evmNetworkOf(REGISTRY, 11155111)?.testnet).toBe(true)
    expect(evmNetworkOf(REGISTRY, 999_999)).toBeNull()
    expect(evmNetworkOf(REGISTRY, null)).toBeNull()
    expect(knownTokenOf(REGISTRY, 1, USDC)).toEqual({ symbol: 'USDC', decimals: 6 })
    expect(knownTokenOf(REGISTRY, 1, UNKNOWN)).toBeNull()
    expect(knownTokenOf(REGISTRY, null, USDC)).toBeNull()
    expect(tokenLabel(REGISTRY, 1, USDC)).toBe('USDC')
    expect(tokenLabel(REGISTRY, 1, UNKNOWN)).toBe(`a token Vexo does not know (${UNKNOWN})`)
    expect(tokenLabel(REGISTRY, 1, null)).toBe('a token the request does not name')
  })

  it('words amounts in the token units when known, base units otherwise', () => {
    expect(amountText(REGISTRY, 1, USDC, 1_500_000n)).toBe('1.5 USDC')
    expect(amountText(REGISTRY, 1, UNKNOWN, 42n)).toBe(`42 base units of a token Vexo does not know (${UNKNOWN})`)
    expect(grantAmountText(REGISTRY, 1, USDC, 2n ** 128n)).toBe('ALL your USDC')
    // "ALL" only from 2^128; an amount unlimited only in effect is said as it is.
    expect(grantAmountText(REGISTRY, 1, USDC, 2n ** 128n - 1n)).toMatch(/^up to /)
    expect(nativeAmountText(REGISTRY, 1, 10n ** 18n / 2n)).toBe('0.5 ETH')
  })

  it('words lapses', () => {
    expect(lapseText({ kind: 'never' })).toBe('with no end date')
    expect(lapseText({ kind: 'same_block' })).toBe('only in the block it is submitted in')
    expect(lapseText({ kind: 'at', seconds: 1_893_456_000n })).toBe('until 2030-01-01 00:00 UTC')
    expect(permit2Lapse(0n)).toEqual({ kind: 'same_block' })
    expect(permit2Lapse(PERMIT2_NEVER)).toEqual({ kind: 'never' })
    expect(permit2Lapse(1_893_456_000n)).toEqual({ kind: 'at', seconds: 1_893_456_000n })
  })

  it('builds dialog lines within 53 printable ASCII characters, falling back in order', () => {
    expect(dialogLine('info', ['x'], 'y')).toBeNull()
    expect(dialogLine('caution', ['unlimited USDC for Uniswap Permit2'], 'unlimited token permission')).toBe('CAUTION: unlimited USDC for Uniswap Permit2')
    const long = dialogLine('caution', [`unlimited USDC for ${'X'.repeat(40)}`, null], 'unlimited token permission')
    expect(long).toBe('CAUTION: unlimited token permission')
    expect(dialogLine('critical', ['naïve'], 'fallback')).toBe('HIGH RISK: fallback')
    for (const line of [long, dialogLine('critical', [], 'x'.repeat(80))]) {
      expect(line?.length ?? 0).toBeLessThanOrEqual(DIALOG_LINE_MAX)
      expect(line).toMatch(/^[\x20-\x7e]+$/)
    }
    expect(dialogSymbol(REGISTRY, 1, USDC)).toBe('USDC')
    expect(dialogSymbol(REGISTRY, 1, UNKNOWN)).toBeNull()
  })
})
