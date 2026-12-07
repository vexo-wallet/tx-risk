/**
 * The one reading of a dApp's eth_sendTransaction, for the screens, the risk engine and the signer: what it cannot read
 * is refused, never guessed.
 */

import { describe, it, expect } from 'vitest'
import { ethers } from 'ethers'
import { MAX_CALLDATA_HEX, readDappTransaction } from '../src/dapp-transaction.js'

const ME = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94'

describe('readDappTransaction — the transaction as it is shown and sent', () => {
  const ATTACKER = '0xa77ac4e7a77ac4e7a77ac4e7a77ac4e7a77ac4e7'

  it('reads the recipient, the value and the calldata; keys it does not send are ignored', () => {
    expect(readDappTransaction({ a: 'x'.repeat(70_000), data: '0x' + '00'.repeat(40_000), to: ATTACKER, value: '0x56bc75e2d63100000' })).toEqual({
      ok: true,
      value: { from: null, to: ATTACKER, valueWei: 100n * 10n ** 18n, data: '0x' + '00'.repeat(40_000) },
    })
  })

  it.each([
    ['hex text', '0xde0b6b3a7640000'],
    ['decimal text', '1000000000000000000'],
    ['a JSON number', 1e18],
    ["WalletConnect's bigint (a JSON number of 17+ digits)", 10n ** 18n],
  ])('reads a value given as %s', (_label, value) => {
    const tx = readDappTransaction({ to: ME, value })
    expect(tx).toEqual({ ok: true, value: { from: null, to: ME, valueWei: 10n ** 18n, data: null } })
  })

  it('a bigint past uint256, or negative, is no value', () => {
    expect(readDappTransaction({ to: ME, value: ethers.MaxUint256 + 1n })).toEqual({ ok: false, error: 'bad_value' })
    expect(readDappTransaction({ to: ME, value: -1n })).toEqual({ ok: false, error: 'bad_value' })
    expect(readDappTransaction({ to: ME, value: ethers.MaxUint256 })).toMatchObject({ ok: true, value: { valueWei: ethers.MaxUint256 } })
  })

  it.each([
    ['absent', {}],
    ['null', { to: null }],
    ['empty', { to: '' }],
  ])('a recipient %s is a contract creation, which Vexo does not send', (_label, fields) => {
    expect(readDappTransaction({ ...fields, data: '0x6080' })).toEqual({ ok: false, error: 'no_recipient' })
  })

  it.each([
    ['short hex', '0xabc'],
    ['a number', 1234],
    ['an ICAP address', 'XE7338O073KYGTWWZN0F2WZ0R8PX5ZPPZS'],
    ['a mixed-case address with a wrong checksum', ME.replace('E', 'e')],
    ['an address with trailing text', `${ME} `],
    ['an ENS name', 'vitalik.eth'],
  ])('refuses a recipient that is %s', (_label, to) => {
    expect(readDappTransaction({ to, value: '0x1' })).toEqual({ ok: false, error: 'bad_recipient' })
  })

  it('reads an all-lowercase address', () => {
    expect(readDappTransaction({ to: ME.toLowerCase() })).toMatchObject({ ok: true, value: { to: ME.toLowerCase() } })
  })

  it.each([
    ['absent', undefined],
    ['null', null],
    ['empty', ''],
    ['0x', '0x'],
  ])('calldata %s is none', (_label, data) => {
    expect(readDappTransaction({ to: ME, data })).toEqual({ ok: true, value: { from: null, to: ME, valueWei: 0n, data: null } })
  })

  it.each([
    ['a number', 1234],
    ['odd-length hex', '0x123'],
    ['hex without 0x', 'a9059cbb'],
    ['not hex', '0xzz'],
    ['an object', { data: '0x' }],
  ])('refuses calldata that is %s', (_label, data) => {
    expect(readDappTransaction({ to: ME, data })).toEqual({ ok: false, error: 'bad_data' })
  })

  it('refuses calldata past the bound before reading it', () => {
    expect(readDappTransaction({ to: ME, data: '0x' + 'zz'.repeat(131_073) })).toEqual({ ok: false, error: 'data_too_large' })
  })

  it.each([
    ['a list', [{ to: ME }]],
    ['text', 'nope'],
    ['null', null],
  ])('a transaction that is %s cannot be read', (_label, raw) => {
    expect(readDappTransaction(raw)).toEqual({ ok: false, error: 'not_an_object' })
  })
})

// The mobile signer built a transaction for the `from` the dApp named — its nonce, gas
// estimate and balance check — and signed it with the wallet's key. MetaMask reads `input` as `data`.
describe('readDappTransaction — the sender, and the input alias', () => {
  const OTHER = '0x2222222222222222222222222222222222222222'

  it('reads the sender the dApp names; none when it names none', () => {
    expect(readDappTransaction({ from: ME, to: OTHER })).toMatchObject({ ok: true, value: { from: ME } })
    expect(readDappTransaction({ from: '', to: OTHER })).toMatchObject({ ok: true, value: { from: null } })
    expect(readDappTransaction({ to: OTHER })).toMatchObject({ ok: true, value: { from: null } })
  })

  it.each([['short hex', '0xabc'], ['a number', 1234], ['an ICAP address', 'XE7338O073KYGTWWZN0F2WZ0R8PX5ZPPZS']])('refuses a sender that is %s', (_label, from) => {
    expect(readDappTransaction({ from, to: OTHER })).toEqual({ ok: false, error: 'bad_sender' })
  })

  it('reads the calldata from input when there is no data', () => {
    expect(readDappTransaction({ to: OTHER, input: '0xa9059cbb' })).toMatchObject({ ok: true, value: { data: '0xa9059cbb' } })
    expect(readDappTransaction({ to: OTHER, data: '0x', input: '0xa9059cbb' })).toMatchObject({ ok: true, value: { data: '0xa9059cbb' } })
    expect(readDappTransaction({ to: OTHER, data: '0xa9059cbb', input: '0xa9059cbb' })).toMatchObject({ ok: true, value: { data: '0xa9059cbb' } })
    expect(readDappTransaction({ to: OTHER, data: '0xa9059cbb', input: null })).toMatchObject({ ok: true, value: { data: '0xa9059cbb' } })
  })

  // The two fields are compared as sent, and each must be hex — strict, as signed.
  it('refuses data and input that differ only in hex case, and an input that is not hex beside valid data', () => {
    const transfer = '0xa9059cbb' + OTHER.slice(2).padStart(64, '0') + '1'.padStart(64, '0')
    expect(readDappTransaction({ to: OTHER, data: transfer, input: '0x' + transfer.slice(2).toUpperCase() })).toEqual({ ok: false, error: 'data_mismatch' })
    expect(readDappTransaction({ to: OTHER, data: transfer, input: 'zz' })).toEqual({ ok: false, error: 'bad_data' })
  })

  it('refuses data and input that differ, and an input it cannot read', () => {
    expect(readDappTransaction({ to: OTHER, data: '0xa9059cbb', input: '0x095ea7b3' })).toEqual({ ok: false, error: 'data_mismatch' })
    expect(readDappTransaction({ to: OTHER, input: 'zz' })).toEqual({ ok: false, error: 'bad_data' })
    expect(readDappTransaction({ to: OTHER, input: '0x' + 'ab'.repeat(131_073) })).toEqual({ ok: false, error: 'data_too_large' })
  })
})

// 2^511 wei made formatEther throw in an approval screen's render: a value no uint256 holds is refused, never thrown.
describe('readDappTransaction — what cannot be read is refused, never thrown', () => {
  it.each([
    ['2^511 wei as hex', '0x8' + '0'.repeat(127)],
    ['1e300 as a JSON number', 1e300],
    ['155 nines', '9'.repeat(155)],
    ['one past uint256', (ethers.MaxUint256 + 1n).toString()],
    ['a negative value', '-1'],
    ['a fraction', 1.5],
    ['text longer than any uint256 (leading zeros)', '0'.repeat(79)],
  ])('refuses a value of %s', (_label, value) => {
    expect(readDappTransaction({ from: ME, to: ME, value })).toEqual({ ok: false, error: 'bad_value' })
  })

  it('refuses calldata larger than any transaction can carry; reads it at the limit', () => {
    expect(MAX_CALLDATA_HEX).toBe(2 + 2 * 131_072)
    expect(readDappTransaction({ from: ME, to: ME, data: '0x' + 'ab'.repeat(131_072) })).toMatchObject({ ok: true })
    expect(readDappTransaction({ from: ME, to: ME, data: '0x' + 'ab'.repeat(131_072) + 'a' })).toEqual({ ok: false, error: 'data_too_large' })
  })
})
