/**
 * The calldata decoder behind the dApp approval screens: what a dApp's
 * `eth_sendTransaction` really asks for — an unlimited token approval, all
 * of your NFTs — before the user signs it.
 */

import { describe, it, expect } from 'vitest'
import { decodeTxCalldata } from '../src/tx-decoder.js'

const SPENDER = '1111111111111111111111111111111111111111'
const OTHER = '2222222222222222222222222222222222222222'
const word = (hex: string): string => hex.padStart(64, '0')
const MAX = 'f'.repeat(64)

describe('decodeTxCalldata', () => {
  it.each([undefined, '', '0x'])('is nothing for a plain transfer (%j)', (data) => {
    expect(decodeTxCalldata(data)).toBeNull()
  })

  // Short calldata was "nothing" — and was sent, with nothing shown.
  it.each([
    ['0x00', 'Calldata too short to name a function (1 bytes) — review carefully'],
    ['0x095ea7', 'Calldata too short to name a function (3 bytes) — review carefully'],
    ['0x12345', 'Calldata that is not valid hex — review carefully'],
    ['0xzzzzzzzz', 'Calldata that is not valid hex — review carefully'],
  ])('warns about calldata it cannot read (%s)', (data, summary) => {
    expect(decodeTxCalldata(data)).toEqual({ functionName: 'unreadable', summary, severity: 'warning', params: {} })
  })

  it('flags an unlimited approve as critical', () => {
    const d = decodeTxCalldata(`0x095ea7b3${word(SPENDER)}${MAX}`)
    expect(d).toMatchObject({ functionName: 'approve', severity: 'critical', params: { spender: `0x${SPENDER}`, amount: 'UNLIMITED' } })
    // The address whole — abbreviated, its hidden middle is where a lookalike differs.
    expect(d?.summary).toBe(`UNLIMITED APPROVAL to 0x${SPENDER}`)
  })

  it('names the recipient of a transfer, and the operator of an NFT grant, whole', () => {
    const OTHER = 'a77ac4e7a77ac4e7a77ac4e7a77ac4e7a77ac4e7'
    expect(decodeTxCalldata(`0xa9059cbb${word(OTHER)}${word('1')}`)?.summary).toBe(`Transfer 1 base units to 0x${OTHER}`)
    expect(decodeTxCalldata(`0x23b872dd${word(SPENDER)}${word(OTHER)}${word('2')}`)?.summary).toBe(`Transfer 2 base units from 0x${SPENDER} to 0x${OTHER}`)
    expect(decodeTxCalldata(`0xa22cb465${word(OTHER)}${word('1')}`)?.summary).toBe(`GRANT ACCESS to ALL your NFTs to 0x${OTHER}`)
    expect(decodeTxCalldata(`0xa22cb465${word(OTHER)}${word('0')}`)?.summary).toBe(`Revoke NFT access from 0x${OTHER}`)
  })

  // Only MaxUint256 itself was unlimited; MaxUint256 − 1 read as bounded.
  it.each([
    ['MaxUint256 − 1', `${'f'.repeat(63)}e`],
    ['2^255', `8${'0'.repeat(63)}`],
    ['2^128', word(`1${'0'.repeat(32)}`)],
  ])('flags an approve for %s as unlimited', (_label, amount) => {
    expect(decodeTxCalldata(`0x095ea7b3${word(SPENDER)}${amount}`)).toMatchObject({ severity: 'critical', params: { amount: 'UNLIMITED' } })
  })

  it('warns about a bounded approve, naming the amount', () => {
    expect(decodeTxCalldata(`0x095ea7b3${word(SPENDER)}${word('3e8')}`)).toEqual({
      functionName: 'approve',
      summary: `Approve 0x${SPENDER} to spend 1,000 base units`,
      severity: 'warning',
      params: { spender: `0x${SPENDER}`, amount: '1000' },
    })
  })

  it('warns about a call whose parameters stop short', () => {
    expect(decodeTxCalldata(`0x095ea7b3${word(SPENDER)}`)).toMatchObject({
      functionName: 'approve',
      summary: 'Malformed approve call (parameters missing) — review carefully',
      severity: 'warning',
    })
  })

  it('flags access to all NFTs as critical, and its revocation as info', () => {
    expect(decodeTxCalldata(`0xa22cb465${word(SPENDER)}${word('1')}`)).toMatchObject({
      functionName: 'setApprovalForAll',
      severity: 'critical',
    })
    expect(decodeTxCalldata(`0xa22cb465${word(SPENDER)}${word('0')}`)).toMatchObject({
      functionName: 'setApprovalForAll',
      severity: 'info',
    })
  })

  it('warns about transferFrom, naming both sides', () => {
    expect(decodeTxCalldata(`0x23b872dd${word(SPENDER)}${word(OTHER)}${word('5')}`)).toMatchObject({
      functionName: 'transferFrom',
      severity: 'warning',
      params: { from: `0x${SPENDER}`, to: `0x${OTHER}` },
    })
  })

  it('reads an ERC-20 transfer as info', () => {
    expect(decodeTxCalldata(`0xa9059cbb${word(OTHER)}${word('5')}`)).toMatchObject({
      functionName: 'transfer',
      severity: 'info',
      params: { to: `0x${OTHER}` },
    })
  })

  it('warns about increaseAllowance', () => {
    expect(decodeTxCalldata(`0x39509351${word(SPENDER)}${word('5')}`)).toMatchObject({
      functionName: 'increaseAllowance',
      severity: 'warning',
    })
  })

  it('warns about a call it cannot read, naming its selector', () => {
    expect(decodeTxCalldata('0xdeadbeef00')).toMatchObject({
      functionName: 'unknown (0xdeadbeef)',
      severity: 'warning',
    })
  })

  it('reads a selector in any case', () => {
    expect(decodeTxCalldata(`0xA9059CBB${word(OTHER)}${word('5')}`)?.functionName).toBe('transfer')
  })
})

describe('selectors the risk engine relies on', () => {
  const ADDR = '000000000000000000000000' + '1111111111111111111111111111111111111111'
  const ADDR2 = '000000000000000000000000' + '2222222222222222222222222222222222222222'
  const word = (n: bigint) => n.toString(16).padStart(64, '0')

  it('reads increaseApproval as an allowance, unlimited critical', () => {
    expect(decodeTxCalldata(`0xd73dd623${ADDR}${'f'.repeat(64)}`)).toMatchObject({ functionName: 'increaseApproval', severity: 'critical' })
    expect(decodeTxCalldata(`0xd73dd623${ADDR}${word(5n)}`)).toMatchObject({ functionName: 'increaseApproval', severity: 'warning' })
  })

  it('reads NFT transfers and an allowance decrease as info', () => {
    expect(decodeTxCalldata(`0x42842e0e${ADDR}${ADDR2}${word(7n)}`)).toMatchObject({
      functionName: 'safeTransferFrom',
      severity: 'info',
      summary: 'Transfer NFT #7 from 0x1111111111111111111111111111111111111111 to 0x2222222222222222222222222222222222222222',
    })
    expect(decodeTxCalldata(`0xb88d4fde${ADDR}${ADDR2}${word(7n)}${word(128n)}${word(0n)}`)).toMatchObject({ functionName: 'safeTransferFrom', severity: 'info' })
    expect(decodeTxCalldata(`0xf242432a${ADDR}${ADDR2}${word(3n)}${word(2n)}${word(160n)}${word(0n)}`)).toMatchObject({
      severity: 'info',
      summary: 'Transfer 2 of token #3 from 0x1111111111111111111111111111111111111111 to 0x2222222222222222222222222222222222222222',
    })
    expect(decodeTxCalldata(`0x2eb2c2d6${ADDR}${ADDR2}${word(160n)}${word(224n)}`)).toMatchObject({ functionName: 'safeBatchTransferFrom', severity: 'info' })
    expect(decodeTxCalldata(`0xa457c2d7${ADDR}${word(9n)}`)).toMatchObject({ functionName: 'decreaseAllowance', severity: 'info' })
    expect(decodeTxCalldata(`0x42842e0e${ADDR}`)).toMatchObject({ functionName: 'safeTransferFrom', severity: 'warning' })
  })
})
