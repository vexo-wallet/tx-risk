/**
 * The risk engine's rules: one test per rule, with requests read the way the signer reads them
 * (valid EIP-712, real addresses).
 */

import { describe, expect, it } from 'vitest'
import { ethers } from 'ethers'
import { assessEvmRequest, riskDialogLines, type EvmRiskInput } from '../src/assess-evm.js'
import { DIALOG_LINE_MAX } from '../src/risk-text.js'
import { REAL_PAYLOADS, type CapturedRequest } from './fixtures/real-payloads.js'
import { INTERNAL_CONTRACT, REGISTRY } from './fixtures/registry.js'

/** One of the wallet's own contracts (its gas-less forwarder, say): internal on every chain. */
const STABLECOIN_FORWARDER = INTERNAL_CONTRACT

const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'
const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3'
const OPENSEA_CONDUIT = '0x1E0049783F008A0085193E00003D00cd54003c71'
const SEAPORT_16 = '0x0000000000000068F116a894984e2DB1123eB395'
const OWNER = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94'
const DRAINER = '0x000000000000000000000000000000000000dEaD'
const COLLECTION = '0xBC4CA0EdA7647A8aB7C2061c2E118A18a936f13D'

const word = (n: bigint): string => n.toString(16).padStart(64, '0')
const addr = (a: string): string => word(BigInt(a))
const tx = (to: string, data: string | null, value = '0x0') => ({ from: OWNER, to, value, ...(data === null ? {} : { data }) })
const run = (p: Partial<EvmRiskInput> & Pick<EvmRiskInput, 'method' | 'params'>) => assessEvmRequest({ chainId: 1, prices: {}, origin: [], walletAddress: OWNER, attestedHost: null, registry: REGISTRY, ...p })
const send = (to: string, data: string | null, value?: string) => run({ method: 'eth_sendTransaction', params: [tx(to, data, value)] })
const approve = (spender: string, amount: bigint): string => `0x095ea7b3${addr(spender)}${word(amount)}`
const codes = (a: ReturnType<typeof run>): readonly string[] => a.findings.map((f) => f.code)

describe('transactions', () => {
  it('approve to an unverified spender is critical, bounded or not', () => {
    for (const amount of [ethers.MaxUint256, 2n ** 128n, 2n ** 128n - 1n, 1n]) {
      const a = send(USDC, approve(DRAINER, amount))
      expect(a.level).toBe('critical')
      expect(codes(a)).toEqual(['unverified_grant'])
    }
    const unlimited = send(USDC, approve(DRAINER, ethers.MaxUint256)).findings[0]
    expect(unlimited?.headline).toBe('HIGH RISK — Vexo does not recognise this contract')
    expect(unlimited?.body[0]).toBe(`Lets ${DRAINER} move ALL your USDC from your wallet, with no end date.`)
    expect(unlimited?.confirm).toBe('I understand this contract can take all my USDC')
    expect(unlimited?.dialogLine).toBe('HIGH RISK: unknown spender, unlimited USDC')
    const bounded = send(USDC, approve(DRAINER, 1_000_000n)).findings[0]
    expect(bounded?.confirm).toBe('I understand this contract can take up to 1 USDC')
    expect(bounded?.dialogLine).toBe('HIGH RISK: unknown spender for USDC')
  })

  it("names the wallet as the registry does, in every finding", () => {
    const registry = { ...REGISTRY, walletName: 'Acme Wallet' }
    const unknown = run({ method: 'eth_sendTransaction', params: [tx(USDC, approve(DRAINER, ethers.MaxUint256))], registry }).findings[0]
    expect(unknown?.headline).toBe('HIGH RISK — Acme Wallet does not recognise this contract')
    const internal = run({ method: 'eth_sendTransaction', params: [tx(STABLECOIN_FORWARDER, '0xdeadbeef')], registry }).findings[0]
    expect(internal?.headline).toBe('HIGH RISK — only Acme Wallet itself uses this contract')
    expect(internal?.body[0]).toBe(`${ethers.getAddress(STABLECOIN_FORWARDER)} is one of Acme Wallet's own contracts. Acme Wallet uses it by itself: a site never needs you to approve it, call it or sign for it.`)
    // The captured dApp requests, from their own site and from any other, never say another wallet's name.
    let named = 0
    for (const c of Object.values(REAL_PAYLOADS)) {
      for (const attestedHost of [new URL(c.origin).hostname, null]) {
        const text = JSON.stringify(run({ chainId: c.chainId, method: 'eth_signTypedData_v4', params: [OWNER, JSON.stringify(c.typedData)], attestedHost, registry }).findings)
        expect(text).not.toContain('Vexo')
        if (text.includes('Acme Wallet')) named++
      }
    }
    expect(named).toBeGreaterThan(0)
  })

  it('approve to Permit2 is caution when unlimited, info when bounded', () => {
    const unlimited = send(USDC, approve(PERMIT2, ethers.MaxUint256))
    expect(unlimited.level).toBe('caution')
    expect(codes(unlimited)).toEqual(['verified_unlimited_grant'])
    expect(unlimited.findings[0]?.headline).toBe('CAUTION — Uniswap Permit2 (verified service)')
    expect(unlimited.findings[0]?.body.at(-1)).toBe('It is a real service, but if you will not use it again, revoke it afterwards.')
    expect(unlimited.findings[0]?.dialogLine).toBe('CAUTION: unlimited USDC for Uniswap Permit2')
    expect(unlimited.findings[0]?.confirm).toBeNull()
    const bounded = send(USDC, approve(PERMIT2, 5_000_000n))
    expect(bounded.level).toBe('info')
    expect(codes(bounded)).toEqual(['verified_bounded_grant'])
    expect(bounded.findings[0]?.dialogLine).toBeNull()
  })

  // ERC-721's approve(address,uint256) shares ERC-20's selector — approve(x, 0) on a collection gives NFT #0.
  it('approve on a contract the registry does not know may be an NFT: 0 is not a revocation', () => {
    const nft0 = send(COLLECTION, approve(DRAINER, 0n))
    expect(nft0.level).toBe('critical')
    expect(codes(nft0)).toEqual(['unverified_grant'])
    expect(nft0.findings[0]?.body[0]).toContain('NFT #0')
    expect(nft0.findings[0]?.confirm).toBe('I understand this contract can take this token or NFT from my wallet')
    expect(send(COLLECTION, approve(DRAINER, 1234n)).findings[0]?.body[0]).toContain('NFT #1234')
    expect(codes(send(USDC, approve(DRAINER, 0n)))).toEqual(['revocation'])
  })

  it('approveAndCall is a grant', () => {
    expect(codes(send(USDC, `0xcae9ca51${addr(DRAINER)}${word(ethers.MaxUint256)}${word(96n)}${word(0n)}`))).toEqual(['unverified_grant'])
  })

  it('approve 0 is a revocation; increaseAllowance 0 says nothing; increase* is a grant of more', () => {
    expect(codes(send(USDC, approve(DRAINER, 0n)))).toEqual(['revocation'])
    expect(send(USDC, approve(DRAINER, 0n)).level).toBe('info')
    expect(send(USDC, `0x39509351${addr(DRAINER)}${word(0n)}`).findings).toEqual([])
    const more = send(USDC, `0xd73dd623${addr(DRAINER)}${word(1_000_000n)}`)
    expect(codes(more)).toEqual(['unverified_grant'])
    expect(more.findings[0]?.body[0]).toContain('up to 1 USDC more')
  })

  it("an approval to, a call of, or coins sent to the wallet's gas-less forwarder are critical", () => {
    expect(codes(send(USDC, approve(STABLECOIN_FORWARDER, 1n)))).toEqual(['internal_contract'])
    expect(codes(send(STABLECOIN_FORWARDER, '0xdeadbeef'))).toEqual(['internal_contract'])
    expect(codes(send(STABLECOIN_FORWARDER, null, '0x1'))).toEqual(['internal_contract'])
    expect(codes(send(STABLECOIN_FORWARDER, `0xa9059cbb${addr(DRAINER)}${word(1n)}`))).toEqual(['internal_contract'])
    expect(codes(send(USDC, approve(STABLECOIN_FORWARDER, ethers.MaxUint256)))).toEqual(['internal_contract'])
  })

  it('reads a Permit2 approve only on the Permit2 contract', () => {
    const p2 = (spender: string, amount: bigint, expiration: bigint): string => `0x87517c45${addr(USDC)}${addr(spender)}${word(amount)}${word(expiration)}`
    const granted = send(PERMIT2, p2(DRAINER, 1_000_000n, 1_893_456_000n))
    expect(codes(granted)).toEqual(['unverified_grant'])
    expect(granted.findings[0]?.body[0]).toBe(`Lets ${DRAINER} move up to 1 USDC from your wallet, until 2030-01-01 00:00 UTC.`)
    expect(send(PERMIT2, p2(DRAINER, 1n, 0n)).findings[0]?.body[0]).toContain('only in the block it is submitted in')
    expect(codes(send(PERMIT2, p2(DRAINER, 0n, 0n)))).toEqual(['revocation'])
    expect(codes(send(PERMIT2, p2(PERMIT2, (1n << 160n) - 1n, 1_893_456_000n)))).toEqual(['verified_unlimited_grant'])
    // The same selector on another contract is an unknown function.
    expect(codes(send(DRAINER, p2(DRAINER, 1n, 1n)))).toEqual(['unknown_function'])
  })

  it('setApprovalForAll: unverified critical, a marketplace conduit caution, revoke info', () => {
    const sa = (operator: string, on: boolean): string => `0xa22cb465${addr(operator)}${word(on ? 1n : 0n)}`
    const granted = send(COLLECTION, sa(DRAINER, true))
    expect(codes(granted)).toEqual(['unverified_nft_operator'])
    expect(granted.findings[0]?.dialogLine).toBe('HIGH RISK: unknown operator for all your NFTs')
    expect(granted.findings[0]?.confirm).toBe('I understand this contract can transfer every NFT of this collection')
    const conduit = send(COLLECTION, sa(OPENSEA_CONDUIT, true))
    expect(codes(conduit)).toEqual(['verified_nft_operator'])
    expect(conduit.level).toBe('caution')
    // A verified router is not a verified NFT operator.
    expect(codes(send(COLLECTION, sa(PERMIT2, true)))).toEqual(['unverified_nft_operator'])
    expect(codes(send(COLLECTION, sa(DRAINER, false)))).toEqual(['revocation'])
  })

  it('unknown calls: value > 0 is caution, value 0 info, a verified target nothing', () => {
    const paid = send(DRAINER, '0x12345678', '0xde0b6b3a7640000')
    expect(codes(paid)).toEqual(['value_to_unknown_contract'])
    expect(paid.findings[0]?.headline).toBe('CAUTION — you send 1 ETH to a contract Vexo does not recognise')
    expect(paid.findings[0]?.dialogLine).toBe('CAUTION: sends ETH to an unknown contract')
    expect(codes(send(DRAINER, '0x12345678'))).toEqual(['unknown_function'])
    expect(codes(send(DRAINER, '0x12'))).toEqual(['unknown_function'])
    expect(send(PERMIT2, '0x12345678').findings).toEqual([])
    expect(send(PERMIT2, '0x12345678').counterparty).toEqual({ address: PERMIT2, service: 'Uniswap Permit2' })
  })

  it('a malformed approve is read as an unknown call', () => {
    expect(codes(send(DRAINER, `0x095ea7b3${addr(DRAINER)}`, '0x1'))).toEqual(['value_to_unknown_contract'])
  })

  it('transfers and plain sends say nothing', () => {
    expect(send(USDC, `0xa9059cbb${addr(DRAINER)}${word(1n)}`).findings).toEqual([])
    expect(send(DRAINER, null, '0x1').findings).toEqual([])
    expect(send(DRAINER, null, '0x1').counterparty).toBeNull()
  })

  it('with no chain nothing is verified', () => {
    expect(run({ method: 'eth_sendTransaction', params: [tx(USDC, approve(PERMIT2, 1n))], chainId: null }).level).toBe('critical')
  })

  it('a transaction core refuses has no findings (the screens refuse it)', () => {
    expect(run({ method: 'eth_sendTransaction', params: [{ from: OWNER, to: 'nope' }] }).findings).toEqual([])
  })
})

const permitDomain = { name: 'USD Coin', version: '2', chainId: 1, verifyingContract: USDC }
const permit = (spender: string, value: bigint, domain: Readonly<Record<string, unknown>> = permitDomain) => ({
  types: {
    Permit: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' },
      { name: 'value', type: 'uint256' },
      { name: 'nonce', type: 'uint256' },
      { name: 'deadline', type: 'uint256' },
    ],
  },
  primaryType: 'Permit',
  domain,
  message: { owner: OWNER, spender, value: value.toString(), nonce: 0, deadline: '1893456000' },
})
const permitSingle = (spender: string, amount: bigint, verifyingContract = PERMIT2) => ({
  types: {
    PermitSingle: [
      { name: 'details', type: 'PermitDetails' },
      { name: 'spender', type: 'address' },
      { name: 'sigDeadline', type: 'uint256' },
    ],
    PermitDetails: [
      { name: 'token', type: 'address' },
      { name: 'amount', type: 'uint160' },
      { name: 'expiration', type: 'uint48' },
      { name: 'nonce', type: 'uint48' },
    ],
  },
  primaryType: 'PermitSingle',
  domain: { name: 'Permit2', chainId: 1, verifyingContract },
  message: { details: { token: USDC, amount: amount.toString(), expiration: '1893456000', nonce: 0 }, spender, sigDeadline: '1893456000' },
})
const permitTransferFrom = (spender: string, amount: bigint) => ({
  types: {
    PermitTransferFrom: [
      { name: 'permitted', type: 'TokenPermissions' },
      { name: 'spender', type: 'address' },
      { name: 'nonce', type: 'uint256' },
      { name: 'deadline', type: 'uint256' },
    ],
    TokenPermissions: [
      { name: 'token', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
  },
  primaryType: 'PermitTransferFrom',
  domain: { name: 'Permit2', chainId: 1, verifyingContract: PERMIT2 },
  message: { permitted: { token: USDC, amount: amount.toString() }, spender, nonce: 0, deadline: '1893456000' },
})
const sign = (typed: unknown, p: Partial<EvmRiskInput> = {}) => run({ method: 'eth_signTypedData_v4', params: [OWNER, typed], ...p })

describe('typed data', () => {
  it('a Permit to an unverified spender is critical and says it cannot be edited', () => {
    const a = sign(permit(DRAINER, ethers.MaxUint256))
    expect(codes(a)).toEqual(['unverified_grant'])
    expect(a.findings[0]?.body).toContain('This is a signature: its amount and expiry cannot be changed here. Reject it if you do not want this.')
    expect(a.findings[0]?.body).toContain('The signature can be submitted until 2030-01-01 00:00 UTC.')
  })

  it('a Permit2 PermitSingle to Permit2 as spender is caution when unlimited', () => {
    const a = sign(permitSingle(PERMIT2, (1n << 160n) - 1n))
    expect(codes(a)).toEqual(['verified_unlimited_grant'])
    expect(a.findings[0]?.body[0]).toContain('until 2030-01-01 00:00 UTC')
  })

  it('a one-time Permit2 transfer reads "once"; one of nothing says nothing', () => {
    const a = sign(permitTransferFrom(DRAINER, 1_000_000n))
    expect(codes(a)).toEqual(['unverified_grant'])
    expect(a.findings[0]?.body[0]).toBe(`Lets ${DRAINER} take up to 1 USDC from your wallet, once.`)
    expect(sign(permitTransferFrom(DRAINER, 0n)).findings).toEqual([])
  })

  it('a Permit2-shaped signature for another verifier is critical', () => {
    expect(codes(sign(permitSingle(PERMIT2, 1n, DRAINER)))).toEqual(['permit2_not_official'])
  })

  it('a permission bound to no chain is critical, even to a verified spender', () => {
    expect(codes(sign(permit(PERMIT2, 1n, { name: 'USD Coin', version: '2', verifyingContract: USDC })))).toEqual(['unbound_grant'])
  })

  it('a permit type core cannot read is critical', () => {
    const odd = { types: { Permit: [{ name: 'holder', type: 'address' }] }, primaryType: 'Permit', domain: { name: 'X', chainId: 1 }, message: { holder: OWNER } }
    expect(codes(sign(odd))).toEqual(['unreadable_permit'])
  })

  it('a Permit with value 0 is a revocation', () => {
    expect(codes(sign(permit(DRAINER, 0n)))).toEqual(['revocation'])
  })

  it("a TransferPermit for the wallet's gas-less forwarder is critical", () => {
    const tp = { types: { TransferPermit: [{ name: 'to', type: 'address' }] }, primaryType: 'TransferPermit', domain: { name: 'F', chainId: 1, verifyingContract: STABLECOIN_FORWARDER }, message: { to: DRAINER } }
    expect(codes(sign(tp))).toEqual(['internal_contract'])
  })

  it('EIP-3009 to an unverified address is critical, and unreadable EIP-3009 too', () => {
    const auth = {
      types: {
        TransferWithAuthorization: [
          { name: 'from', type: 'address' },
          { name: 'to', type: 'address' },
          { name: 'value', type: 'uint256' },
          { name: 'validAfter', type: 'uint256' },
          { name: 'validBefore', type: 'uint256' },
          { name: 'nonce', type: 'bytes32' },
        ],
      },
      primaryType: 'TransferWithAuthorization',
      domain: permitDomain,
      message: { from: OWNER, to: DRAINER, value: '5000000000', validAfter: '0', validBefore: '1893456000', nonce: `0x${'00'.repeat(32)}` },
    }
    const a = sign(auth)
    expect(codes(a)).toEqual(['unverified_authorization_transfer'])
    expect(a.findings[0]?.confirm).toBe('I understand this signature sends 5,000 USDC')
    expect(a.findings[0]?.dialogLine).toBe('HIGH RISK: signature sends USDC to another address')
    const odd = { ...auth, types: { TransferWithAuthorization: [{ name: 'from', type: 'address' }] }, message: { from: OWNER } }
    expect(codes(sign(odd))).toEqual(['unreadable_permit'])
    const noNonce = { ...auth, types: { TransferWithAuthorization: auth.types.TransferWithAuthorization.filter((f) => f.name !== 'nonce') } }
    expect(codes(sign(noNonce))).toEqual(['unreadable_permit'])
    const { chainId: _chainId, ...unboundDomain } = permitDomain
    expect(codes(sign({ ...auth, domain: unboundDomain }))).toEqual(['unbound_grant'])
  })

  it('with no chain, typed data is not assessed (the screens refuse it)', () => {
    expect(sign(permit(DRAINER, 1n), { chainId: null }).findings).toEqual([])
  })

  it('anything else signs with no finding', () => {
    const mail = { types: { Mail: [{ name: 'contents', type: 'string' }] }, primaryType: 'Mail', domain: { name: 'Ether Mail', chainId: 1 }, message: { contents: 'hi' } }
    expect(sign(mail).findings).toEqual([])
  })
})

describe('marketplace orders', () => {
  const ZERO = ethers.ZeroAddress
  const ZERO32 = ethers.ZeroHash
  const ITEM = [
    { name: 'itemType', type: 'uint8' },
    { name: 'token', type: 'address' },
    { name: 'identifierOrCriteria', type: 'uint256' },
    { name: 'startAmount', type: 'uint256' },
    { name: 'endAmount', type: 'uint256' },
  ]
  const TYPES = {
    OrderComponents: [
      { name: 'offerer', type: 'address' },
      { name: 'zone', type: 'address' },
      { name: 'offer', type: 'OfferItem[]' },
      { name: 'consideration', type: 'ConsiderationItem[]' },
      { name: 'orderType', type: 'uint8' },
      { name: 'startTime', type: 'uint256' },
      { name: 'endTime', type: 'uint256' },
      { name: 'zoneHash', type: 'bytes32' },
      { name: 'salt', type: 'uint256' },
      { name: 'conduitKey', type: 'bytes32' },
      { name: 'counter', type: 'uint256' },
    ],
    OfferItem: ITEM,
    ConsiderationItem: [...ITEM, { name: 'recipient', type: 'address' }],
  }
  const item = (itemType: number, token: string, id: string, amount: string) => ({ itemType, token, identifierOrCriteria: id, startAmount: amount, endAmount: amount })
  const pay = (recipient: string, itemType: number, token: string, id: string, amount: string) => ({ ...item(itemType, token, id, amount), recipient })
  const order = (consideration: readonly unknown[]) => ({
    types: TYPES,
    primaryType: 'OrderComponents',
    domain: { name: 'Seaport', version: '1.6', chainId: 1, verifyingContract: SEAPORT_16 },
    message: {
      offerer: OWNER,
      zone: ZERO,
      offer: [item(2, COLLECTION, '1234', '1')],
      consideration,
      orderType: 0,
      startTime: '1700000000',
      endTime: '1893456000',
      zoneHash: ZERO32,
      salt: '7',
      conduitKey: ZERO32,
      counter: '0',
    },
  })

  it('an order paying the offerer nothing is critical', () => {
    const a = sign(order([pay(DRAINER, 0, ZERO, '0', '1000000000000000000')]), { prices: { ethereum: { price: 3000 } } })
    expect(codes(a)).toEqual(['order_gives_for_nothing'])
    expect(a.level).toBe('critical')
  })

  it('an order paying dust is critical; one paying what cannot be valued is caution; a fair one nothing', () => {
    expect(codes(sign(order([pay(OWNER, 0, ZERO, '0', '1000')]), { prices: { ethereum: { price: 3000 } } }))).toEqual(['order_gives_for_dust'])
    expect(codes(sign(order([pay(OWNER, 2, COLLECTION, '9', '1')])))).toEqual(['order_unvalued'])
    // A worthless token of the attacker's own, added to a giveaway, read only as "cannot value".
    const giveaway = sign(order([pay(OWNER, 1, '0x1111111111111111111111111111111111111111', '0', '1')]), { prices: { ethereum: { price: 3000 } } })
    expect(codes(giveaway)).toEqual(['order_pays_unknown_tokens'])
    expect(giveaway.level).toBe('critical')
    expect(sign(order([pay(OWNER, 0, ZERO, '0', '1000000000000000000')]), { prices: { ethereum: { price: 3000 } } }).findings).toEqual([])
  })
})

describe('origin, totality, dialog lines', () => {
  it('raises the level once for any number of flags', () => {
    const plain = run({ method: 'personal_sign', params: ['0x68656c6c6f', OWNER], origin: [{ kind: 'looks_like', matched: 'uniswap.org' }, { kind: 'verify_invalid' }] })
    expect(plain.level).toBe('caution')
    expect(codes(plain)).toEqual(['suspicious_origin'])
    expect(plain.findings[0]?.body).toEqual(['Its address looks like uniswap.org, but it is not that site.', 'WalletConnect could not confirm that this dApp is served from the domain it claims.'])
    const critical = run({ method: 'eth_sendTransaction', params: [tx(USDC, approve(PERMIT2, ethers.MaxUint256))], origin: [{ kind: 'verify_invalid' }] })
    expect(critical.level).toBe('critical')
    expect(codes(critical)).toEqual(['suspicious_origin', 'verified_unlimited_grant'])
    expect(critical.findings[0]?.confirm).toBe('I understand this site may not be who it claims')
    expect(critical.findings[0]?.dialogLine).toBe('HIGH RISK: site may not be who it claims')
    const stays = run({ method: 'eth_sendTransaction', params: [tx(USDC, approve(DRAINER, 1n))], origin: [{ kind: 'verify_invalid' }] })
    expect(stays.level).toBe('critical')
  })

  // The origin finding led and the dialog said only "site may not be who it claims".
  it('a critical request keeps its own finding first — panel title, confirm and dialog line — and the site second', () => {
    const a = run({ method: 'eth_sendTransaction', params: [tx(USDC, approve(DRAINER, ethers.MaxUint256))], origin: [{ kind: 'looks_like', matched: 'uniswap.org' }] })
    expect(codes(a)).toEqual(['unverified_grant', 'suspicious_origin'])
    expect(a.findings[0]?.dialogLine).toBe('HIGH RISK: unknown spender, unlimited USDC')
    expect(a.findings[0]?.confirm).toBe('I understand this contract can take all my USDC')
  })

  it('never throws, whatever the params', () => {
    const hostile = {
      get to(): string {
        throw new Error('boom')
      },
    }
    for (const params of [null, undefined, 42, 'x', [hostile], [{ to: 'nope' }], [OWNER, { types: 'x' }]]) {
      for (const method of ['eth_sendTransaction', 'eth_signTypedData_v4', 'personal_sign']) {
        expect(() => run({ method, params })).not.toThrow()
      }
    }
  })

  it('keeps every dialog line within 53 printable ASCII characters', () => {
    const all = [
      send(USDC, approve(DRAINER, ethers.MaxUint256)),
      send(USDC, approve(PERMIT2, ethers.MaxUint256)),
      send(COLLECTION, `0xa22cb465${addr(OPENSEA_CONDUIT)}${word(1n)}`),
      send(DRAINER, '0x12345678', '0x1'),
      send(USDC, approve(STABLECOIN_FORWARDER, 1n)),
      sign(permit(PERMIT2, 1n, { name: 'U', verifyingContract: USDC })),
      sign(permitSingle(PERMIT2, 1n, DRAINER)),
      run({ method: 'personal_sign', params: ['0x00', OWNER], origin: [{ kind: 'verify_invalid' }] }),
    ]
    for (const a of all) {
      for (const f of a.findings) {
        if (f.level === 'info') expect(f.dialogLine).toBeNull()
        else {
          expect(f.dialogLine).toMatch(/^(HIGH RISK|CAUTION): [\x20-\x7e]+$/)
          expect(f.dialogLine?.length ?? 0).toBeLessThanOrEqual(DIALOG_LINE_MAX)
        }
        if (f.level === 'critical') expect(f.confirm).not.toBeNull()
        else expect(f.confirm).toBeNull()
      }
    }
  })
})

const SWAP_ROUTER = '0xE592427A0AEce92De3Edee1F18E0157C05861564'
const UNIVERSAL_ROUTER = '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af'
const AAVE_POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2'
const AAVE_GATEWAY = '0xd01607c3C5eCABa394D8be377a08590149325722'
const COMET = '0xc3d688B66703497DAA19211EEdff47f25384cdc3'
const BULKER = '0xa397a8C2086C554B531c02E29f3291c9704B00c7'
const USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7'
const POLYGON_USDT = '0xc2132D05D31c914a87C6611C10748AEb04B58e8F'
const UNISWAPX = '0x00000011F84B9aa48e5f8aA8B9897600006289Be'
const COW_SETTLEMENT = '0x9008D19f58AAbD9eD0D60971565AA8510560ab41'
const ONEINCH_V6 = '0x111111125421cA6dc452d289314280a0f8842A65'
const MULTISEND_CALL_ONLY = '0x40A2aCCbd92BCA938b02010E17A5b8929b49130D'
const SAFE = '0x2222222222222222222222222222222222222222'
const transfer = (to: string, amount: bigint): string => `0xa9059cbb${addr(to)}${word(amount)}`
const coder = ethers.AbiCoder.defaultAbiCoder()
const multicall = (calls: readonly string[]): string => `0xac9650d8${coder.encode(['bytes[]'], [calls]).slice(2)}`
const salt = (chainId: number): string => `0x${word(BigInt(chainId))}`

const authorization = (to: string) => ({
  types: {
    TransferWithAuthorization: [
      { name: 'from', type: 'address' },
      { name: 'to', type: 'address' },
      { name: 'value', type: 'uint256' },
      { name: 'validAfter', type: 'uint256' },
      { name: 'validBefore', type: 'uint256' },
      { name: 'nonce', type: 'bytes32' },
    ],
  },
  primaryType: 'TransferWithAuthorization',
  domain: permitDomain,
  message: { from: OWNER, to, value: '10000000000', validAfter: '0', validBefore: '1893456000', nonce: `0x${'22'.repeat(32)}` },
})

const LIFI_DIAMOND = '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE'

describe('a signature that sends money to a verified contract', () => {
  it('a TransferWithAuthorization to any verified contract is critical: no contract credits a bare transfer', () => {
    for (const to of [SWAP_ROUTER, AAVE_POOL, LIFI_DIAMOND]) {
      const a = sign(authorization(to))
      expect(codes(a)).toEqual(['authorization_to_pass_through'])
      expect(a.level).toBe('critical')
    }
    const a = sign(authorization(SWAP_ROUTER))
    expect(a.findings[0]?.confirm).toBe('I understand this signature sends 10,000 USDC to a contract that will not credit it to me')
    expect(a.findings[0]?.dialogLine).toBe('HIGH RISK: signature sends USDC, not credited to you')
    expect(a.findings[0]?.body[1]).toContain('it does not hold tokens for you')
  })

  it('a ReceiveWithAuthorization to a verified contract — only it can submit it — is a caution', () => {
    const receive = authorization(AAVE_POOL)
    const a = sign({ ...receive, types: { ReceiveWithAuthorization: receive.types.TransferWithAuthorization }, primaryType: 'ReceiveWithAuthorization' })
    expect(codes(a)).toEqual(['verified_authorization_transfer'])
    expect(a.level).toBe('caution')
    expect(a.findings[0]?.dialogLine).toBe('CAUTION: signature sends USDC to Aave V3 Pool')
  })
})

describe('coin sent to an unknown contract, whatever the calldata', () => {
  it('a known selector no longer hides the value', () => {
    const a = send('0x1111111111111111111111111111111111111111', transfer(DRAINER, 0n), '0x8ac7230489e80000')
    expect(codes(a)).toEqual(['value_to_unknown_contract'])
    expect(a.findings[0]?.headline).toBe('CAUTION — you send 10 ETH to a contract Vexo does not recognise')
  })

  it('sits next to a grant', () => {
    expect(codes(send(COLLECTION, approve(DRAINER, 1n), '0x1'))).toEqual(['unverified_grant', 'value_to_unknown_contract'])
  })

  it('a verified service or a token Vexo knows (a wrap) says nothing of the value', () => {
    expect(send(UNIVERSAL_ROUTER, '0x24856bc3', '0x1').findings).toEqual([])
    expect(send('0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', '0xd0e30db0', '0x1').level).toBe('info')
  })
})

describe('grants that are not approve', () => {
  it('an operator over a whole token or position is critical unless it is a verified position manager', () => {
    const erc777 = send(COLLECTION, `0x959b8c3f${addr(DRAINER)}`)
    expect(codes(erc777)).toEqual(['unverified_operator'])
    expect(erc777.findings[0]?.dialogLine).toBe('HIGH RISK: unknown operator over your funds')
    const comet = send(COMET, `0x110496e5${addr(DRAINER)}${word(1n)}`)
    expect(codes(comet)).toEqual(['unverified_operator'])
    expect(comet.findings[0]?.body[0]).toContain('withdraw what you supplied to Compound III USDC')
    const bulker = send(COMET, `0x110496e5${addr(BULKER)}${word(1n)}`)
    expect(codes(bulker)).toEqual(['verified_operator'])
    expect(bulker.level).toBe('caution')
    expect(codes(send(COMET, `0x110496e5${addr(DRAINER)}${word(0n)}`))).toEqual(['revocation'])
    expect(codes(send(COLLECTION, `0xeecea000${addr(DRAINER)}${word(1n)}`))).toEqual(['unverified_operator'])
    expect(codes(send(COLLECTION, `0xfa6e671d${addr(OWNER)}${addr(DRAINER)}${word(1n)}`))).toEqual(['unverified_operator'])
    expect(codes(send(COLLECTION, `0xfad8b32a${addr(DRAINER)}`))).toEqual(['revocation'])
  })

  it('credit delegation is a grant: critical to anyone, calm to a verified lending contract', () => {
    expect(codes(send(COLLECTION, `0xc04a8a10${addr(DRAINER)}${word(ethers.MaxUint256)}`))).toEqual(['unverified_grant'])
    expect(codes(send(COLLECTION, `0xc04a8a10${addr(AAVE_GATEWAY)}${word(10n ** 18n)}`))).toEqual(['verified_bounded_grant'])
    expect(codes(send(COLLECTION, `0xc04a8a10${addr(AAVE_GATEWAY)}${word(ethers.MaxUint256)}`))).toEqual(['verified_unlimited_grant'])
  })

  it('reads inside a self-call batch, saying the same thing once', () => {
    const a = send(USDC, multicall([approve(DRAINER, ethers.MaxUint256), approve(DRAINER, ethers.MaxUint256)]))
    expect(codes(a)).toEqual(['unverified_grant'])
    expect(codes(send(USDC, multicall(['0x12345678', '0x87654321'])))).toEqual(['unknown_function'])
  })

  it('an unknown function is a caution on an unknown contract, info on a known token, nothing on a verified one', () => {
    expect(send(DRAINER, '0x12345678').level).toBe('caution')
    expect(send(DRAINER, '0x12345678').findings[0]?.dialogLine).toBe('CAUTION: unknown function on an unknown contract')
    expect(send(USDC, '0x12345678').level).toBe('info')
    expect(codes(send(USDC, '0x12345678'))).toEqual(['unknown_function'])
    expect(send(PERMIT2, '0x12345678').findings).toEqual([])
  })
})

describe('typed data that grants without being a permit', () => {
  const cometAuth = (manager: string) => ({
    types: {
      Authorization: [
        { name: 'owner', type: 'address' },
        { name: 'manager', type: 'address' },
        { name: 'isAllowed', type: 'bool' },
        { name: 'nonce', type: 'uint256' },
        { name: 'expiry', type: 'uint256' },
      ],
    },
    primaryType: 'Authorization',
    domain: { name: 'Compound USDC', version: '0', chainId: 1, verifyingContract: COMET },
    message: { owner: OWNER, manager, isAllowed: true, nonce: '0', expiry: '99999999999' },
  })

  it('Compound III allowBySig: critical to anyone, a caution to its Bulker', () => {
    expect(codes(sign(cometAuth(DRAINER)))).toEqual(['unverified_operator'])
    expect(sign(cometAuth(DRAINER)).findings[0]?.body).toContain(SIGNATURE_LINE)
    expect(codes(sign(cometAuth(BULKER)))).toEqual(['verified_operator'])
  })

  it('Aave DelegationWithSig is a grant', () => {
    const delegation = {
      types: {
        DelegationWithSig: [
          { name: 'delegatee', type: 'address' },
          { name: 'value', type: 'uint256' },
          { name: 'nonce', type: 'uint256' },
          { name: 'deadline', type: 'uint256' },
        ],
      },
      primaryType: 'DelegationWithSig',
      domain: { name: 'Aave Ethereum Variable Debt USDC', version: '1', chainId: 1, verifyingContract: COLLECTION },
      message: { delegatee: DRAINER, value: ethers.MaxUint256.toString(), nonce: '0', deadline: '1893456000' },
    }
    // An Aave debt token Vexo does not list: the grant, and the caution an unknown contract's signature gets.
    expect(codes(sign(delegation))).toEqual(['unverified_grant', 'unknown_signature'])
  })

  const metaTx = (functionSignature: string, domainSalt: string) => ({
    types: {
      MetaTransaction: [
        { name: 'nonce', type: 'uint256' },
        { name: 'from', type: 'address' },
        { name: 'functionSignature', type: 'bytes' },
      ],
    },
    primaryType: 'MetaTransaction',
    domain: { name: '(PoS) Tether USD', version: '1', verifyingContract: POLYGON_USDT, salt: domainSalt },
    message: { nonce: '0', from: OWNER, functionSignature },
  })

  it("Polygon's MetaTransaction reads its call: an approve is a grant, a transfer a signature that sends money", () => {
    expect(codes(sign(metaTx(approve(DRAINER, ethers.MaxUint256), salt(137)), { chainId: 137 }))).toEqual(['unverified_grant'])
    const sent = sign(metaTx(transfer(DRAINER, 5_000_000n), salt(137)), { chainId: 137 })
    expect(codes(sent)).toEqual(['unverified_authorization_transfer'])
    expect(sent.findings[0]?.body[0]).toContain('5 USDT')
    // A salt that is not the request's chain binds none Vexo can tell.
    expect(codes(sign(metaTx(approve(DRAINER, 1n), salt(1)), { chainId: 137 }))).toEqual(['unbound_grant'])
  })

  const safeTx = (to: string, data: string, operation: number, value = '0') => ({
    types: {
      SafeTx: [
        { name: 'to', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'data', type: 'bytes' },
        { name: 'operation', type: 'uint8' },
        { name: 'safeTxGas', type: 'uint256' },
        { name: 'baseGas', type: 'uint256' },
        { name: 'gasPrice', type: 'uint256' },
        { name: 'gasToken', type: 'address' },
        { name: 'refundReceiver', type: 'address' },
        { name: 'nonce', type: 'uint256' },
      ],
    },
    primaryType: 'SafeTx',
    domain: { chainId: 1, verifyingContract: SAFE },
    message: { to, value, data, operation, safeTxGas: '0', baseGas: '0', gasPrice: '0', gasToken: ethers.ZeroAddress, refundReceiver: ethers.ZeroAddress, nonce: '0' },
  })
  const packed = (to: string, data: string): string => {
    const body = data.slice(2)
    return `00${to.slice(2).toLowerCase()}${word(0n)}${word(BigInt(body.length / 2))}${body}`
  }

  it('a Safe transaction: a delegatecall is critical, a MultiSend batch reads call by call, a payment says nothing', () => {
    const delegate = sign(safeTx(DRAINER, '0x12345678', 1))
    expect(codes(delegate)).toEqual(['safe_delegatecall'])
    expect(delegate.findings[0]?.dialogLine).toBe("HIGH RISK: Safe runs another contract's code")
    const batch = `0x8d80ff0a${coder.encode(['bytes'], [`0x${packed(USDC, approve(DRAINER, ethers.MaxUint256))}${packed(USDC, transfer(OWNER, 1n))}`]).slice(2)}`
    expect(codes(sign(safeTx(MULTISEND_CALL_ONLY, batch, 1)))).toEqual(['unverified_grant', 'call_transfer'])
  })

  it('an unknown signature for an unknown contract is a caution; for a known token or no contract nothing', () => {
    const odd = (verifyingContract?: string) => ({
      types: { Claim: [{ name: 'reward', type: 'uint256' }] },
      primaryType: 'Claim',
      domain: { name: 'Rewards', chainId: 1, ...(verifyingContract === undefined ? {} : { verifyingContract }) },
      message: { reward: '1' },
    })
    expect(codes(sign(odd(DRAINER)))).toEqual(['unknown_signature'])
    expect(sign(odd(DRAINER)).findings[0]?.dialogLine).toBe('CAUTION: signature for an unknown contract')
    expect(sign(odd(USDC)).findings).toEqual([])
    expect(sign(odd()).findings).toEqual([])
  })

  it('a Permit whose salt is the chain is bound; another salt is not', () => {
    expect(codes(sign(permit(PERMIT2, 1n, { name: 'USD Coin', version: '2', verifyingContract: USDC, salt: salt(1) })))).toEqual(['verified_bounded_grant'])
    expect(codes(sign(permit(PERMIT2, 1n, { name: 'USD Coin', version: '2', verifyingContract: USDC, salt: salt(5) })))).toEqual(['unbound_grant'])
  })
})

const SIGNATURE_LINE = 'This is a signature: its amount and expiry cannot be changed here. Reject it if you do not want this.'

describe('orders whose other leg Vexo cannot read, or that pay someone else', () => {
  it('a Permit2 witness transfer to a verified reactor adds "cannot tell what you receive"', () => {
    const witness = {
      types: {
        PermitWitnessTransferFrom: [
          { name: 'permitted', type: 'TokenPermissions' },
          { name: 'spender', type: 'address' },
          { name: 'nonce', type: 'uint256' },
          { name: 'deadline', type: 'uint256' },
          { name: 'witness', type: 'Order' },
        ],
        TokenPermissions: [
          { name: 'token', type: 'address' },
          { name: 'amount', type: 'uint256' },
        ],
        Order: [{ name: 'minOut', type: 'uint256' }],
      },
      primaryType: 'PermitWitnessTransferFrom',
      domain: { name: 'Permit2', chainId: 1, verifyingContract: PERMIT2 },
      message: { permitted: { token: USDC, amount: '10000000000' }, spender: UNISWAPX, nonce: '0', deadline: '1893456000', witness: { minOut: '1' } },
    }
    const a = sign(witness)
    expect(a.level).toBe('caution')
    expect(codes(a)).toEqual(['order_terms_unread', 'verified_bounded_grant'])
  })

  const cow = (receiver: string, buyAmount: bigint) => ({
    types: {
      Order: [
        { name: 'sellToken', type: 'address' },
        { name: 'buyToken', type: 'address' },
        { name: 'receiver', type: 'address' },
        { name: 'sellAmount', type: 'uint256' },
        { name: 'buyAmount', type: 'uint256' },
        { name: 'validTo', type: 'uint32' },
        { name: 'appData', type: 'bytes32' },
        { name: 'feeAmount', type: 'uint256' },
        { name: 'kind', type: 'string' },
        { name: 'partiallyFillable', type: 'bool' },
        { name: 'sellTokenBalance', type: 'string' },
        { name: 'buyTokenBalance', type: 'string' },
      ],
    },
    primaryType: 'Order',
    domain: { name: 'Gnosis Protocol', version: 'v2', chainId: 1, verifyingContract: COW_SETTLEMENT },
    message: {
      sellToken: USDC, buyToken: USDT, receiver, sellAmount: '10000000000', buyAmount: buyAmount.toString(), validTo: 2000000000,
      appData: ethers.ZeroHash, feeAmount: '0', kind: 'sell', partiallyFillable: false, sellTokenBalance: 'erc20', buyTokenBalance: 'erc20',
    },
  })

  it('a CoW order paying another address is critical; to the signer or zero, fair, nothing', () => {
    const a = sign(cow(DRAINER, 9_990_000_000n))
    expect(codes(a)).toEqual(['order_pays_someone_else'])
    expect(a.findings[0]?.dialogLine).toBe('HIGH RISK: order pays another address')
    expect(sign(cow(OWNER, 9_990_000_000n)).findings).toEqual([])
    expect(sign(cow(ethers.ZeroAddress, 9_990_000_000n)).findings).toEqual([])
  })

  it('a 1inch order paying another address is critical', () => {
    const lop = {
      types: {
        Order: [
          { name: 'salt', type: 'uint256' },
          { name: 'maker', type: 'address' },
          { name: 'receiver', type: 'address' },
          { name: 'makerAsset', type: 'address' },
          { name: 'takerAsset', type: 'address' },
          { name: 'makingAmount', type: 'uint256' },
          { name: 'takingAmount', type: 'uint256' },
          { name: 'makerTraits', type: 'uint256' },
        ],
      },
      primaryType: 'Order',
      domain: { name: '1inch Aggregation Router', version: '6', chainId: 1, verifyingContract: ONEINCH_V6 },
      message: { salt: '1', maker: OWNER, receiver: DRAINER, makerAsset: USDC, takerAsset: USDT, makingAmount: '1000000', takingAmount: '1000000', makerTraits: '0' },
    }
    expect(codes(sign(lop))).toEqual(['order_pays_someone_else'])
  })
})

describe('one-unit cliffs', () => {
  it('an order paying back under half of what it takes is critical (CoW)', () => {
    const a = sign({
      types: {
        Order: [
          { name: 'sellToken', type: 'address' },
          { name: 'buyToken', type: 'address' },
          { name: 'receiver', type: 'address' },
          { name: 'sellAmount', type: 'uint256' },
          { name: 'buyAmount', type: 'uint256' },
          { name: 'feeAmount', type: 'uint256' },
        ],
      },
      primaryType: 'Order',
      domain: { name: 'Gnosis Protocol', version: 'v2', chainId: 1, verifyingContract: COW_SETTLEMENT },
      message: { sellToken: USDC, buyToken: USDT, receiver: ethers.ZeroAddress, sellAmount: '10000000000', buyAmount: '100000000', feeAmount: '0' },
    })
    expect(codes(a)).toEqual(['order_underpaid'])
    expect(a.findings[0]?.body[0]).toBe('You give about $10,000.00 and receive about $100.00.')
    expect(a.findings[0]?.dialogLine).toBe('HIGH RISK: order pays under half of what you give')
  })

  it('an approval of more than any balance to a verified spender is a caution, as an unlimited one', () => {
    const a = send(USDC, approve(UNIVERSAL_ROUTER, 2n ** 128n - 1n))
    expect(codes(a)).toEqual(['verified_unlimited_grant'])
    // The level is the effect's; the words say the amount as it is, and the dialog says "huge", not "unlimited".
    expect(a.findings[0]?.body[0]).toContain('up to 340,282,366,920,938,463,463,374,607,431,768.211455 USDC')
    expect(a.findings[0]?.dialogLine).toBe('CAUTION: huge USDC for Uniswap Universal Router')
  })
})

describe('every new finding keeps the dialog-line and confirm rules', () => {
  it('holds for each', () => {
    const all = [
      sign(authorization(SWAP_ROUTER)),
      sign(authorization(AAVE_POOL)),
      send(COMET, `0x110496e5${addr(DRAINER)}${word(1n)}`),
      send(COMET, `0x110496e5${addr(BULKER)}${word(1n)}`),
      send(COLLECTION, `0xc04a8a10${addr(DRAINER)}${word(1n)}`),
      send(COLLECTION, `0xc04a8a10${addr(AAVE_GATEWAY)}${word(ethers.MaxUint256)}`),
      send(DRAINER, '0x12345678'),
    ]
    for (const a of all) {
      for (const f of a.findings) {
        if (f.level === 'info') expect(f.dialogLine).toBeNull()
        else expect(f.dialogLine?.length ?? 99).toBeLessThanOrEqual(DIALOG_LINE_MAX)
        expect(f.level === 'critical').toBe(f.confirm !== null)
      }
    }
  })
})

describe('a Safe transaction reads what it does with the Safe', () => {
  const safeTx = (to: string, data: string, operation: number, extra: Readonly<Record<string, string>> = {}, value = '0') => ({
    types: {
      SafeTx: [
        { name: 'to', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'data', type: 'bytes' },
        { name: 'operation', type: 'uint8' },
        { name: 'safeTxGas', type: 'uint256' },
        { name: 'baseGas', type: 'uint256' },
        { name: 'gasPrice', type: 'uint256' },
        { name: 'gasToken', type: 'address' },
        { name: 'refundReceiver', type: 'address' },
        { name: 'nonce', type: 'uint256' },
      ],
    },
    primaryType: 'SafeTx',
    domain: { chainId: 1, verifyingContract: SAFE },
    message: { to, value, data, operation, safeTxGas: '0', baseGas: '0', gasPrice: '0', gasToken: ethers.ZeroAddress, refundReceiver: ethers.ZeroAddress, nonce: '0', ...extra },
  })

  it("names what the Safe sends — tokens, an NFT, its coin — as a caution", () => {
    const usdc = sign(safeTx(USDC, transfer(DRAINER, 10n ** 12n), 0))
    expect(codes(usdc)).toEqual(['call_transfer'])
    expect(usdc.level).toBe('caution')
    expect(usdc.findings[0]?.body[0]).toBe(`It sends 1,000,000 USDC from your Safe to ${DRAINER}.`)
    expect(codes(sign(safeTx(COLLECTION, `0x42842e0e${addr(SAFE)}${addr(DRAINER)}${word(1n)}`, 0)))).toEqual(['call_transfer'])
    const coin = sign(safeTx(DRAINER, '0x', 0, {}, (100n * 10n ** 18n).toString()))
    expect(coin.findings[0]?.body[0]).toBe(`It sends 100 ETH from your Safe to ${DRAINER}.`)
  })

  // In the coin the submitter picks the gas price — baseGas × gasPrice is theirs either way.
  it('a refund is critical when its worst case is large, in a token or in the coin; a small one is a caution', () => {
    const token = sign(safeTx(SAFE, '0x', 0, { baseGas: '1000000000000', gasPrice: '1', gasToken: USDC, refundReceiver: DRAINER }))
    expect(codes(token)).toEqual(['safe_refund'])
    expect(token.level).toBe('critical')
    expect(token.findings[0]?.dialogLine).toBe('HIGH RISK: Safe may pay a large gas refund')
    const coin = sign(safeTx(SAFE, '0x', 0, { baseGas: '10000000000', gasPrice: '1000000000000', refundReceiver: DRAINER }))
    expect(coin.level).toBe('critical')
    expect(coin.findings[0]?.body[0]).toContain('up to 10,000.5 ETH')
    const small = sign(safeTx(SAFE, '0x', 0, { baseGas: '50000', gasPrice: '1', gasToken: USDC, refundReceiver: DRAINER }))
    expect(small.level).toBe('caution')
  })

  it('changing owners, threshold, modules or guard is critical; a MultiSend that does not read whole too', () => {
    for (const data of [`0x0d582f13${addr(DRAINER)}${word(1n)}`, `0x610b5925${addr(DRAINER)}`, `0xe19a9dd9${addr(DRAINER)}`, `0x694e80c3${word(1n)}`]) {
      expect(codes(sign(safeTx(SAFE, data, 0)))).toEqual(['safe_owner_change'])
    }
    expect(codes(sign(safeTx(MULTISEND_CALL_ONLY, '0x8d80ff0a1234', 1)))).toEqual(['unreadable_batch'])
  })
})

describe('"pays someone else" is checked against the wallet, not the dApp\'s params[0]', () => {
  const cowTo = (receiver: string) => ({
    types: {
      Order: [
        { name: 'sellToken', type: 'address' },
        { name: 'buyToken', type: 'address' },
        { name: 'receiver', type: 'address' },
        { name: 'sellAmount', type: 'uint256' },
        { name: 'buyAmount', type: 'uint256' },
      ],
    },
    primaryType: 'Order',
    domain: { name: 'Gnosis Protocol', version: 'v2', chainId: 1, verifyingContract: COW_SETTLEMENT },
    message: { sellToken: USDC, buyToken: USDT, receiver, sellAmount: '10000000000', buyAmount: '9990000000' },
  })
  it('params[0] set to the receiver does not clear it', () => {
    expect(codes(run({ method: 'eth_signTypedData_v4', params: [DRAINER, cowTo(DRAINER)] }))).toEqual(['order_pays_someone_else'])
    expect(run({ method: 'eth_signTypedData_v4', params: [DRAINER, cowTo(OWNER)] }).findings).toEqual([])
  })
})

describe('orders Vexo cannot value or read', () => {
  const cow = (buyToken: string, buyAmount: bigint, verifyingContract = COW_SETTLEMENT) => ({
    types: {
      Order: [
        { name: 'sellToken', type: 'address' },
        { name: 'buyToken', type: 'address' },
        { name: 'receiver', type: 'address' },
        { name: 'sellAmount', type: 'uint256' },
        { name: 'buyAmount', type: 'uint256' },
      ],
    },
    primaryType: 'Order',
    domain: { name: 'Gnosis Protocol', version: 'v2', chainId: 1, verifyingContract },
    message: { sellToken: USDC, buyToken, receiver: ethers.ZeroAddress, sellAmount: '10000000000', buyAmount: buyAmount.toString() },
  })
  const LINK = '0x514910771AF9Ca656af840dff83E8264EcF986CA'

  // Where solvers compete (CoW), a long-tail buy is an ordinary trade — a caution; filled by anyone
  // at the signed price (a 1inch limit order, 0x), a worthless token of the attacker's own is the drain — critical.
  it('paid in a token Vexo does not know: a caution where solvers compete, critical at the signed price', () => {
    const LONG_TAIL = '0x7777777777777777777777777777777777777777'
    expect(codes(sign(cow(LONG_TAIL, 1n)))).toEqual(['order_unvalued'])
    expect(codes(sign(cow(LINK, 1n)))).toEqual(['order_unvalued'])
    const limit = {
      types: {
        LimitOrder: [
          { name: 'makerToken', type: 'address' },
          { name: 'takerToken', type: 'address' },
          { name: 'makerAmount', type: 'uint128' },
          { name: 'takerAmount', type: 'uint128' },
          { name: 'maker', type: 'address' },
        ],
      },
      primaryType: 'LimitOrder',
      domain: { name: 'ZeroEx', version: '1.0.0', chainId: 1, verifyingContract: '0xDef1C0ded9bec7F1a1670819833240f027b25EfF' },
      message: { makerToken: USDC, takerToken: LONG_TAIL, makerAmount: '10000000000', takerAmount: '1', maker: OWNER },
    }
    expect(codes(sign(limit))).toEqual(['order_pays_unknown_tokens'])
  })

  // A verified contract as receiver is anyone's to sweep — still someone else.
  it('a receiver that is a verified contract is still critical', () => {
    const toRouter = { ...cow(USDT, 9_990_000_000n), message: { ...cow(USDT, 9_990_000_000n).message, receiver: UNIVERSAL_ROUTER } }
    expect(codes(sign(toRouter))).toEqual(['order_pays_someone_else'])
  })

  // The screen may not know the wallet yet; the signers refuse any params[0] but the wallet's.
  it('with no wallet known, an order paying its params[0] signer is not someone else', () => {
    const own = { ...cow(USDT, 9_990_000_000n), message: { ...cow(USDT, 9_990_000_000n).message, receiver: OWNER } }
    expect(run({ method: 'eth_signTypedData_v4', params: [OWNER, own], walletAddress: null }).findings).toEqual([])
  })

  it('a 1inch order with an extension says Vexo cannot read what comes back', () => {
    const lop = {
      types: {
        Order: [
          { name: 'salt', type: 'uint256' },
          { name: 'maker', type: 'address' },
          { name: 'receiver', type: 'address' },
          { name: 'makerAsset', type: 'address' },
          { name: 'takerAsset', type: 'address' },
          { name: 'makingAmount', type: 'uint256' },
          { name: 'takingAmount', type: 'uint256' },
          { name: 'makerTraits', type: 'uint256' },
        ],
      },
      primaryType: 'Order',
      domain: { name: '1inch Aggregation Router', version: '6', chainId: 1, verifyingContract: ONEINCH_V6 },
      message: { salt: '1', maker: OWNER, receiver: ethers.ZeroAddress, makerAsset: USDC, takerAsset: USDT, makingAmount: '10000000000', takingAmount: '10000000000', makerTraits: (1n << 249n).toString() },
    }
    expect(codes(sign(lop))).toEqual(['order_terms_unread'])
  })

  it('reads 0x limit orders, and a verified contract\'s signature it cannot read is a caution', () => {
    const limit = {
      types: {
        LimitOrder: [
          { name: 'makerToken', type: 'address' },
          { name: 'takerToken', type: 'address' },
          { name: 'makerAmount', type: 'uint128' },
          { name: 'takerAmount', type: 'uint128' },
          { name: 'maker', type: 'address' },
        ],
      },
      primaryType: 'LimitOrder',
      domain: { name: 'ZeroEx', version: '1.0.0', chainId: 1, verifyingContract: '0xDef1C0ded9bec7F1a1670819833240f027b25EfF' },
      message: { makerToken: USDC, takerToken: USDT, makerAmount: '10000000000', takerAmount: '1', maker: OWNER },
    }
    expect(codes(sign(limit))).toEqual(['order_underpaid'])
    const fees = { types: { MetaTransactionDataV2: [{ name: 'feeToken', type: 'address' }] }, primaryType: 'MetaTransactionDataV2', domain: limit.domain, message: { feeToken: USDC } }
    const a = sign(fees)
    expect(codes(a)).toEqual(['unknown_signature'])
    expect(a.findings[0]?.headline).toBe('CAUTION — Vexo cannot read this 0x Exchange Proxy signature')
  })

  it('an order shape for a contract Vexo does not know keeps the unknown-signature caution', () => {
    expect(codes(sign(cow(USDT, 9_990_000_000n, '0x7777777777777777777777777777777777777777')))).toEqual(['unknown_signature'])
  })

  it('a zero verifying contract is no contract', () => {
    const z = { types: { Action: [{ name: 'x', type: 'uint256' }] }, primaryType: 'Action', domain: { name: 'X', chainId: 1, verifyingContract: ethers.ZeroAddress }, message: { x: '1' } }
    expect(sign(z).findings).toEqual([])
  })
})

describe('a Seaport offer is valued at its largest', () => {
  it('an offer that grows to 10,000 USDC for 2 USDC back is critical', () => {
    const ITEM = [
      { name: 'itemType', type: 'uint8' },
      { name: 'token', type: 'address' },
      { name: 'identifierOrCriteria', type: 'uint256' },
      { name: 'startAmount', type: 'uint256' },
      { name: 'endAmount', type: 'uint256' },
    ]
    const order = {
      types: {
        OrderComponents: [
          { name: 'offerer', type: 'address' },
          { name: 'offer', type: 'OfferItem[]' },
          { name: 'consideration', type: 'ConsiderationItem[]' },
          { name: 'endTime', type: 'uint256' },
        ],
        OfferItem: ITEM,
        ConsiderationItem: [...ITEM, { name: 'recipient', type: 'address' }],
      },
      primaryType: 'OrderComponents',
      domain: { name: 'Seaport', version: '1.6', chainId: 1, verifyingContract: SEAPORT_16 },
      message: {
        offerer: OWNER,
        offer: [{ itemType: 1, token: USDC, identifierOrCriteria: '0', startAmount: '1', endAmount: '10000000000' }],
        consideration: [{ itemType: 1, token: USDC, identifierOrCriteria: '0', startAmount: '2000000', endAmount: '2000000', recipient: OWNER }],
        endTime: '1893456000',
      },
    }
    expect(codes(sign(order))).toEqual(['order_underpaid'])
  })
})

describe('registry tokens moved by other names', () => {
  const STETH = '0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84'
  const LINK = '0x514910771AF9Ca656af840dff83E8264EcF986CA'
  const DAI = '0x6B175474E89094C44Da98b954EedeAC495271d0F'
  it('names the recipient of transferShares, push, transferAndCall', () => {
    for (const [to, data] of [
      [STETH, `0x8fcb4e5b${addr(DRAINER)}${word(10n ** 21n)}`],
      [DAI, `0xb753a98c${addr(DRAINER)}${word(10n ** 24n)}`],
      [LINK, `0x4000aea0${addr(DRAINER)}${word(10n ** 22n)}${word(96n)}${word(0n)}`],
    ] as const) {
      const a = send(to, data)
      expect(codes(a)).toEqual(['call_transfer'])
      expect(a.findings[0]?.body[0]).toContain(`to ${DRAINER}`)
    }
  })

  // Lido's stake and governance delegation on a registry token say nothing.
  it("Lido's stake and governance delegation are a token's own calls", () => {
    expect(send(STETH, `0xa1903eab${word(0n)}`, '0xde0b6b3a7640000').findings).toEqual([])
    expect(send('0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984', `0x5c19a95c${addr(DRAINER)}`).findings).toEqual([])
  })

  it('an unknown function on a known token that names another address is a caution; coin sent to it too', () => {
    const named = send(USDC, `0x12345678${addr('0x1111111111111111111111111111111111111111')}${word(5n)}`)
    expect(codes(named)).toEqual(['unknown_function'])
    expect(named.level).toBe('caution')
    expect(send(USDC, `0x12345678${word(5n)}`).level).toBe('info')
    const coin = send(USDC, '0x12345678', '0x8ac7230489e80000')
    expect(codes(coin)).toEqual(['value_to_unknown_contract'])
    expect(coin.findings[0]?.headline).toBe('CAUTION — you send 10 ETH to USDC with a function Vexo cannot read')
    expect(send('0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', '0xd0e30db0', '0x1').findings).toEqual([])
  })
})

describe('batches', () => {
  const NPM = '0xC36442b4a4522E871399CD717aBDD847Ab11FE88'
  const operator = `0xa22cb465${addr(DRAINER)}${word(1n)}`
  it('reads nested batches, names a transfer inside, and never reads an unreadable one as one call', () => {
    expect(codes(send(NPM, multicall([multicall([operator])])))).toEqual(['unverified_nft_operator'])
    const transferInside = send(NPM, multicall([`0x42842e0e${addr(OWNER)}${addr(DRAINER)}${word(123n)}`]))
    expect(codes(transferInside)).toEqual(['call_transfer'])
    expect(transferInside.findings[0]?.body[0]).toBe(`It sends NFT #123 of ${NPM} to ${DRAINER}.`)
    expect(codes(send(NPM, multicall([...Array.from({ length: 33 }, () => '0x12345678'), operator])))).toEqual(['unreadable_batch'])
    expect(send(NPM, multicall([...Array.from({ length: 33 }, () => '0x12345678')])).level).toBe('critical')
  })
})

describe('meta-transactions', () => {
  const metaTx = (contract: string, functionSignature: string) => ({
    types: {
      MetaTransaction: [
        { name: 'nonce', type: 'uint256' },
        { name: 'from', type: 'address' },
        { name: 'functionSignature', type: 'bytes' },
      ],
    },
    primaryType: 'MetaTransaction',
    domain: { name: 'X', version: '1', verifyingContract: contract, salt: salt(137) },
    message: { nonce: '0', from: OWNER, functionSignature },
  })
  it('an NFT sent by a meta-transaction is a signature that sends it: critical', () => {
    const a = sign(metaTx(COLLECTION, `0x42842e0e${addr(OWNER)}${addr(DRAINER)}${word(1n)}`), { chainId: 137 })
    // The collection is no token Vexo knows on Polygon: the signature for it also gets the unknown-contract caution (R8).
    expect(codes(a)).toEqual(['unverified_authorization_transfer', 'unknown_signature'])
    expect(a.findings[0]?.body[0]).toContain(`NFT #1 of ${COLLECTION}`)
  })
})

describe('the OS dialog carries two risk lines', () => {
  it('a caution request on a flagged site keeps its own line second', () => {
    const a = run({ method: 'eth_sendTransaction', params: [tx(USDC, approve(UNIVERSAL_ROUTER, ethers.MaxUint256))], origin: [{ kind: 'looks_like', matched: 'uniswap.org' }] })
    expect(riskDialogLines(a)).toEqual(['HIGH RISK: site may not be who it claims', 'CAUTION: unlimited USDC for Uniswap Universal Router'])
  })
})

describe('a token the registry does not ship is unknown, whatever it calls itself', () => {
  it('registering an airdropped "ONDO" changes no finding for its address', () => {
    const FAKE = '0x9999999999999999999999999999999999999999'
    const order = (buyToken: string) => ({
      types: {
        LimitOrder: [
          { name: 'makerToken', type: 'address' },
          { name: 'takerToken', type: 'address' },
          { name: 'makerAmount', type: 'uint128' },
          { name: 'takerAmount', type: 'uint128' },
          { name: 'maker', type: 'address' },
        ],
      },
      primaryType: 'LimitOrder',
      domain: { name: 'ZeroEx', version: '1.0.0', chainId: 1, verifyingContract: '0xDef1C0ded9bec7F1a1670819833240f027b25EfF' },
      message: { makerToken: USDC, takerToken: buyToken, makerAmount: '10000000000', takerAmount: '1000000000000000000000', maker: OWNER },
    })
    // An airdropped contract can call itself "ONDO", and a banner give it ONDO's price id: it is no token the registry
    // ships (RiskRegistry.evmToken), so it reads as unknown.
    const findings = [sign(order(FAKE)), send(FAKE, '0xd0e30db0', '0x4563918244f40000'), send(FAKE, `0xa1903eab${word(0n)}`, '0x4563918244f40000')]
    expect(codes(findings[0] ?? NO_FINDINGS)).toEqual(['order_pays_unknown_tokens'])
    expect(findings.slice(1).map(codes)).toEqual([['value_to_unknown_contract'], ['value_to_unknown_contract']])
  })
})

const NO_FINDINGS = { level: 'info' as const, findings: [], counterparty: null }

describe('a delegation shape on another type is not Aave\'s', () => {
  it('borrowed delegatee/value fields keep the unknown-signature caution', () => {
    const drain = {
      types: { Drain: [{ name: 'to', type: 'address' }, { name: 'delegatee', type: 'address' }, { name: 'value', type: 'uint256' }] },
      primaryType: 'Drain',
      domain: { name: 'X', chainId: 1, verifyingContract: '0x7777777777777777777777777777777777777777' },
      message: { to: DRAINER, delegatee: AAVE_GATEWAY, value: '1' },
    }
    expect(codes(sign(drain))).toContain('unknown_signature')
  })
})

describe('a swap order that gives what Vexo cannot value', () => {
  const LONG_TAIL = '0x7777777777777777777777777777777777777777'
  const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'
  const lop = (makerAsset: string, makingAmount: bigint, takingAmount: bigint, takerAsset = USDC, makerTraits = 0n) => ({
    types: {
      Order: [
        { name: 'salt', type: 'uint256' },
        { name: 'maker', type: 'address' },
        { name: 'receiver', type: 'address' },
        { name: 'makerAsset', type: 'address' },
        { name: 'takerAsset', type: 'address' },
        { name: 'makingAmount', type: 'uint256' },
        { name: 'takingAmount', type: 'uint256' },
        { name: 'makerTraits', type: 'uint256' },
      ],
    },
    primaryType: 'Order',
    domain: { name: '1inch Aggregation Router', version: '6', chainId: 1, verifyingContract: ONEINCH_V6 },
    message: {
      salt: '1', maker: OWNER, receiver: ethers.ZeroAddress, makerAsset, takerAsset,
      makingAmount: makingAmount.toString(), takingAmount: takingAmount.toString(), makerTraits: makerTraits.toString(),
    },
  })
  const cowSell = (sellToken: string, sellAmount: bigint, buyAmount: bigint) => ({
    types: {
      Order: [
        { name: 'sellToken', type: 'address' },
        { name: 'buyToken', type: 'address' },
        { name: 'receiver', type: 'address' },
        { name: 'sellAmount', type: 'uint256' },
        { name: 'buyAmount', type: 'uint256' },
      ],
    },
    primaryType: 'Order',
    domain: { name: 'Gnosis Protocol', version: 'v2', chainId: 1, verifyingContract: COW_SETTLEMENT },
    message: { sellToken, buyToken: USDC, receiver: ethers.ZeroAddress, sellAmount: sellAmount.toString(), buyAmount: buyAmount.toString() },
  })

  it('paying back nothing, or under $1, is critical whatever it gives', () => {
    expect(codes(sign(lop(LONG_TAIL, 10n ** 24n, 1n)))).toEqual(['order_gives_for_dust'])
    expect(codes(sign(lop(LONG_TAIL, 10n ** 24n, 0n)))).toEqual(['order_gives_for_nothing'])
    expect(codes(sign(lop(LONG_TAIL, 10n ** 24n, 0n, LONG_TAIL)))).toEqual(['order_gives_for_nothing'])
    expect(codes(sign(cowSell(LONG_TAIL, 10n ** 24n, 1n)))).toEqual(['order_gives_for_dust'])
    // Before the prices load, WETH cannot be valued either.
    expect(codes(sign(lop(WETH, 100n * 10n ** 18n, 0n)))).toEqual(['order_gives_for_nothing'])
    expect(codes(sign(lop(WETH, 100n * 10n ** 18n, 1n)))).toEqual(['order_gives_for_dust'])
    const dust = sign(lop(LONG_TAIL, 10n ** 24n, 1n))
    expect(dust.level).toBe('critical')
    expect(dust.findings[0]?.dialogLine).toBe('HIGH RISK: order gives your assets for under $1')
  })

  it('at the signed price, an order selling what Vexo cannot value is a caution; where solvers compete, calm', () => {
    const taker = sign(lop(LONG_TAIL, 10n ** 24n, 100_000_000n))
    expect(codes(taker)).toEqual(['order_unvalued'])
    expect(taker.findings[0]?.headline).toBe('CAUTION — Vexo cannot value what you give')
    expect(taker.findings[0]?.body[0]).toBe(`You give 1,000,000,000,000,000,000,000,000 base units of a token Vexo does not know (${LONG_TAIL}) and receive 100 USDC (about $100.00).`)
    expect(sign(cowSell(LONG_TAIL, 10n ** 24n, 100_000_000n)).findings).toEqual([])
    // 1inch with an extension is solver-priced (Fusion): its own caution only.
    expect(codes(sign(lop(LONG_TAIL, 10n ** 24n, 100_000_000n, USDC, 1n << 249n)))).toEqual(['order_terms_unread'])
    // A fair, valued order stays calm.
    expect(sign(lop(WETH, 10n ** 18n, 3_000_000_000n), { prices: { weth: { price: 3000 } } }).findings).toEqual([])
  })

  it('a token the registry does not ship, given for dust, is critical — whatever price its id has', () => {
    const FAKE = '0x9999999999999999999999999999999999999999'
    expect(codes(sign(lop(FAKE, 10n ** 22n, 1n), { prices: { 'ondo-finance': { price: 1 } } }))).toEqual(['order_gives_for_dust'])
  })
})

describe('Safe refunds: Safe 1.0.0, past any balance, valued with the prices', () => {
  const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'
  const LINK = '0x514910771AF9Ca656af840dff83E8264EcF986CA'
  const safeTx = (gasField: 'baseGas' | 'dataGas', extra: Readonly<Record<string, string>>) => ({
    types: {
      SafeTx: [
        { name: 'to', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'data', type: 'bytes' },
        { name: 'operation', type: 'uint8' },
        { name: 'safeTxGas', type: 'uint256' },
        { name: gasField, type: 'uint256' },
        { name: 'gasPrice', type: 'uint256' },
        { name: 'gasToken', type: 'address' },
        { name: 'refundReceiver', type: 'address' },
        { name: 'nonce', type: 'uint256' },
      ],
    },
    primaryType: 'SafeTx',
    domain: { chainId: 1, verifyingContract: SAFE },
    message: { to: SAFE, value: '0', data: '0x', operation: 0, safeTxGas: '0', [gasField]: '0', gasPrice: '0', gasToken: ethers.ZeroAddress, refundReceiver: ethers.ZeroAddress, nonce: '0', ...extra },
  })

  it("reads Safe 1.0.0's dataGas as baseGas", () => {
    const a = sign(safeTx('dataGas', { dataGas: '10000000000', gasPrice: '1000000000' }))
    expect(codes(a)).toEqual(['safe_refund'])
    expect(a.level).toBe('critical')
    expect(a.findings[0]?.body[0]).toBe('The Safe pays back up to 10.0005 ETH for gas — (gas used + 10,000,000,000) × 1,000,000,000 — to whoever submits it.')
  })

  it('a refund past any balance is said so, critical, never unassessed', () => {
    const max = ethers.MaxUint256.toString()
    for (const gasToken of [ethers.ZeroAddress, WETH]) {
      const a = sign(safeTx('baseGas', { baseGas: max, gasPrice: max, gasToken }))
      expect(codes(a)).toEqual(['safe_refund'])
      expect(a.level).toBe('critical')
      expect(a.findings[0]?.body[0]).toBe('The Safe pays back more than any balance holds for gas, to whoever submits it.')
    }
  })

  it('values a token refund with the app\'s prices: under $5 a caution, over it or unpriced critical', () => {
    const prices = { weth: { price: 3000 } }
    expect(sign(safeTx('baseGas', { gasPrice: '1000', gasToken: WETH }), { prices }).level).toBe('caution')
    expect(sign(safeTx('baseGas', { baseGas: '4500000', gasPrice: '1000000000', gasToken: WETH }), { prices }).level).toBe('critical')
    expect(sign(safeTx('baseGas', { gasPrice: '1000', gasToken: LINK }), { prices }).level).toBe('critical')
  })
})

describe('wording and canonical types', () => {
  it("coin sent with a token's own function says the function takes no coin", () => {
    const UNI = '0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984'
    const a = send(UNI, `0x5c19a95c${addr(DRAINER)}`, '0xde0b6b3a7640000')
    expect(codes(a)).toEqual(['value_to_unknown_contract'])
    expect(a.findings[0]?.headline).toBe('CAUTION — you send 1 ETH to UNI with a function that takes no coin')
    expect(a.findings[0]?.dialogLine).toBe('CAUTION: sends ETH to UNI, which takes no coin')
    expect(send(USDC, '0x12345678', '0xde0b6b3a7640000').findings[0]?.headline).toBe('CAUTION — you send 1 ETH to USDC with a function Vexo cannot read')
  })

  it("Comet's Authorization is canonical by field types too (S3)", () => {
    const UNKNOWN = '0x7777777777777777777777777777777777777777'
    const authorizationOf = (nonceType: string) => ({
      types: {
        Authorization: [
          { name: 'owner', type: 'address' },
          { name: 'manager', type: 'address' },
          { name: 'isAllowed', type: 'bool' },
          { name: 'nonce', type: nonceType },
          { name: 'expiry', type: 'uint256' },
        ],
      },
      primaryType: 'Authorization',
      domain: { name: 'Compound USDC', version: '0', chainId: 1, verifyingContract: UNKNOWN },
      message: { owner: OWNER, manager: BULKER, isAllowed: true, nonce: '0', expiry: '1893456000' },
    })
    expect(codes(sign(authorizationOf('uint256')))).toEqual(['verified_operator'])
    expect(codes(sign(authorizationOf('uint8')))).toEqual(['verified_operator', 'unknown_signature'])
  })

  it('groups the base units of a token Vexo does not know', () => {
    const UNKNOWN = '0x7777777777777777777777777777777777777777'
    expect(send(UNKNOWN, approve(DRAINER, 5n * 10n ** 24n)).findings[0]?.body[0]).toContain('up to 5,000,000,000,000,000,000,000,000 base units')
  })
})

describe('more edge cases: refunds, wording, prices and long symbols', () => {
  const LONG_TAIL = '0x7777777777777777777777777777777777777777'
  const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'
  const ZEROEX = '0xDef1C0ded9bec7F1a1670819833240f027b25EfF'
  const VELORA_DELTA = '0x0000000000bbF5c5Fd284e657F01Bd000933C96D'
  const zeroEx = (makerToken: string, makerAmount: bigint, takerAmount: bigint) => ({
    types: {
      LimitOrder: [
        { name: 'makerToken', type: 'address' },
        { name: 'takerToken', type: 'address' },
        { name: 'makerAmount', type: 'uint128' },
        { name: 'takerAmount', type: 'uint128' },
        { name: 'maker', type: 'address' },
      ],
    },
    primaryType: 'LimitOrder',
    domain: { name: 'ZeroEx', version: '1.0.0', chainId: 1, verifyingContract: ZEROEX },
    message: { makerToken, takerToken: USDC, makerAmount: makerAmount.toString(), takerAmount: takerAmount.toString(), maker: OWNER },
  })
  const delta = (srcToken: string, srcAmount: bigint, destAmount: bigint) => ({
    types: {
      Order: [
        { name: 'owner', type: 'address' },
        { name: 'beneficiary', type: 'address' },
        { name: 'srcToken', type: 'address' },
        { name: 'destToken', type: 'address' },
        { name: 'srcAmount', type: 'uint256' },
        { name: 'destAmount', type: 'uint256' },
      ],
    },
    primaryType: 'Order',
    domain: { name: 'Portikus', version: '2.0.0', chainId: 1, verifyingContract: VELORA_DELTA },
    message: { owner: OWNER, beneficiary: OWNER, srcToken, destToken: USDC, srcAmount: srcAmount.toString(), destAmount: destAmount.toString() },
  })
  const cow = (message: Readonly<Record<string, string>>) => ({
    types: {
      Order: [
        { name: 'sellToken', type: 'address' },
        { name: 'buyToken', type: 'address' },
        { name: 'receiver', type: 'address' },
        { name: 'sellAmount', type: 'uint256' },
        { name: 'buyAmount', type: 'uint256' },
        { name: 'feeAmount', type: 'uint256' },
      ],
    },
    primaryType: 'Order',
    domain: { name: 'Gnosis Protocol', version: 'v2', chainId: 1, verifyingContract: COW_SETTLEMENT },
    message: { sellToken: LONG_TAIL, buyToken: USDC, receiver: ethers.ZeroAddress, sellAmount: '0', buyAmount: '0', feeAmount: '0', ...message },
  })

  it('0x is taker-priced and Velora Delta solver-priced, as 1inch and CoW', () => {
    expect(codes(sign(zeroEx(LONG_TAIL, 10n ** 24n, 100_000_000n)))).toEqual(['order_unvalued'])
    expect(codes(sign(zeroEx(LONG_TAIL, 10n ** 24n, 1n)))).toEqual(['order_gives_for_dust'])
    expect(sign(delta(LONG_TAIL, 10n ** 24n, 100_000_000n)).findings).toEqual([])
    expect(codes(sign(delta(LONG_TAIL, 10n ** 24n, 0n)))).toEqual(['order_gives_for_nothing'])
  })

  it('a CoW fee counts as given; a receiver that is someone else adds to paying nothing', () => {
    expect(codes(sign(cow({ feeAmount: '1000000000000000000000' })))).toEqual(['order_gives_for_nothing'])
    expect(codes(sign(cow({ sellAmount: '1000000000000000000000', receiver: DRAINER })))).toEqual(['order_pays_someone_else', 'order_gives_for_nothing'])
  })

  it('with the prices loaded, a tiny fair swap stays calm; a price of 0 or below is no price (T3)', () => {
    const prices = { weth: { price: 3000 } }
    expect(sign(zeroEx(WETH, 10n ** 14n, 290_000n), { prices }).findings).toEqual([])
    for (const price of [0, -1]) expect(codes(sign(zeroEx(WETH, 100n * 10n ** 18n, 1n), { prices: { weth: { price } } }))).toEqual(['order_gives_for_dust'])
  })

  it('a token the user added reads as an unregistered one in CoW, Seaport and its own signatures', () => {
    const FAKE = '0x9999999999999999999999999999999999999999'
    const ITEM = [
      { name: 'itemType', type: 'uint8' },
      { name: 'token', type: 'address' },
      { name: 'identifierOrCriteria', type: 'uint256' },
      { name: 'startAmount', type: 'uint256' },
      { name: 'endAmount', type: 'uint256' },
    ]
    const listing = {
      types: {
        OrderComponents: [
          { name: 'offerer', type: 'address' },
          { name: 'offer', type: 'OfferItem[]' },
          { name: 'consideration', type: 'ConsiderationItem[]' },
          { name: 'endTime', type: 'uint256' },
        ],
        OfferItem: ITEM,
        ConsiderationItem: [...ITEM, { name: 'recipient', type: 'address' }],
      },
      primaryType: 'OrderComponents',
      domain: { name: 'Seaport', version: '1.6', chainId: 1, verifyingContract: SEAPORT_16 },
      message: {
        offerer: OWNER,
        offer: [{ itemType: 2, token: COLLECTION, identifierOrCriteria: '1', startAmount: '1', endAmount: '1' }],
        consideration: [{ itemType: 1, token: FAKE, identifierOrCriteria: '0', startAmount: '10000000000000000000000', endAmount: '10000000000000000000000', recipient: OWNER }],
        endTime: '1893456000',
      },
    }
    const buy = { ...cow({ sellToken: USDC, buyToken: FAKE, sellAmount: '10000000000', buyAmount: '10000000000000000000000' }) }
    const claim = { types: { Claim: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }] }, primaryType: 'Claim', domain: { name: 'X', chainId: 1, verifyingContract: FAKE }, message: { to: DRAINER, amount: '1' } }
    const requests = [sign(buy), sign(listing), sign(claim)]
    expect(requests.map(codes)).toEqual([['order_unvalued'], ['order_pays_unknown_tokens'], ['unknown_signature']])
  })

  it('the "takes no coin" dialog line keeps both symbols for long ones (T2)', () => {
    const STETH = '0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84'
    expect(send(STETH, transfer(DRAINER, 1n), '0xde0b6b3a7640000').findings.find((f) => f.code === 'value_to_unknown_contract')?.dialogLine).toBe('CAUTION: sends ETH to stETH, which takes no coin')
  })
})

// ── 1inch Fusion's settlement receiver and CoW Shed ─────

describe('CoW Shed: the user\'s own account', () => {
  const ACROSS = '0x5c7BCd6E7De5423a257D81B442095A1a6ced35C5'
  // From each factory's own proxyOf(OWNER) on Ethereum and Base (2026-10-26): 1.0.0, 1.0.1, 2.1.0, 2.1.0's second factory.
  const ON_CHAIN = ['0xf82Db4aE7Aa5541Dd52144AD119C390AAE897a22', '0x0Fbc89d40A611Aad9A1B27f2205Cb5645878BB13', '0xc41803799fe6bd66FF9f2E586Ce464E8f2b7bDF5', '0x27666fb3058f52cc89ad2871684c7f7928bb2ea6']
  const OWN = ethers.getAddress(ON_CHAIN[2] ?? '')
  const cowTo = (receiver: string) => ({
    types: {
      Order: [
        { name: 'sellToken', type: 'address' },
        { name: 'buyToken', type: 'address' },
        { name: 'receiver', type: 'address' },
        { name: 'sellAmount', type: 'uint256' },
        { name: 'buyAmount', type: 'uint256' },
      ],
    },
    primaryType: 'Order',
    domain: { name: 'Gnosis Protocol', version: 'v2', chainId: 1, verifyingContract: COW_SETTLEMENT },
    message: { sellToken: USDC, buyToken: USDT, receiver, sellAmount: '10000000000', buyAmount: '9990000000' },
  })
  type HookCall = Readonly<{ target: string; value: string; callData: string; allowFailure: boolean; isDelegateCall: boolean }>
  const call = (target: string, callData: string, isDelegateCall = false): HookCall => ({ target, value: '0', callData, allowFailure: false, isDelegateCall })
  const CALL = [
    { name: 'target', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'callData', type: 'bytes' },
    { name: 'allowFailure', type: 'bool' },
    { name: 'isDelegateCall', type: 'bool' },
  ]
  const hooks = (account: string, calls: readonly HookCall[], callStruct: readonly Readonly<{ name: string; type: string }>[] = CALL) => ({
    types: {
      ExecuteHooks: [
        { name: 'calls', type: 'Call[]' },
        { name: 'nonce', type: 'bytes32' },
        { name: 'deadline', type: 'uint256' },
      ],
      Call: callStruct,
    },
    primaryType: 'ExecuteHooks',
    domain: { name: 'COWShed', version: '2.1.0', chainId: 1, verifyingContract: account },
    message: { calls, nonce: `0x${'11'.repeat(32)}`, deadline: '1893456000' },
  })

  it('derives the account each factory does', async () => {
    const { cowShedAccountsOf } = await import('../src/cow-shed.js')
    expect(cowShedAccountsOf(OWNER).map((a) => a.toLowerCase())).toEqual(ON_CHAIN.map((a) => a.toLowerCase()))
  })

  it('an order paying the user\'s own CoW Shed account pays the user; another user\'s is someone else', () => {
    for (const account of ON_CHAIN) {
      const a = sign(cowTo(account))
      expect(codes(a)).toEqual(['order_pays_own_account'])
      expect(a.level).toBe('info')
    }
    expect(sign(cowTo(OWN)).findings[0]?.body[0]).toContain(`${OWN}, your own CoW Shed account`)
    // Another user's account (DRAINER's 2.1.0 account) is someone else's.
    const OTHERS = '0x' + ethers.keccak256(ethers.toUtf8Bytes('x')).slice(26)
    expect(codes(sign(cowTo(OTHERS)))).toEqual(['order_pays_someone_else'])
    // With no wallet known, the signer the signers accept stands in.
    expect(codes(run({ method: 'eth_signTypedData_v4', params: [OWNER, cowTo(OWN)], walletAddress: null }))).toEqual(['order_pays_own_account'])
  })

  // CoW's SDK signs a bridge as ONE delegatecall. Bungee's (BungeeApproveAndBridgeV1, built from Bungee's
  // retired API) and any Weiroll plan but CoW's own Across one stay critical, as a Safe's delegatecall.
  it('a bridge hook it does not read whole is critical', () => {
    const WEIROLL = '0x9585c3062Df1C247d5E373Cfca9167F7dC2b5963'
    const BUNGEE_APPROVE_AND_BRIDGE = '0xD06a673fe1fa27B1b9E5BA0be980AB15Dbce85cc'
    const execute = new ethers.Interface(['function execute(bytes32[] commands, bytes[] state) payable returns (bytes[])']).encodeFunctionData('execute', [[ethers.ZeroHash], ['0x']])
    const approveAndBridge = new ethers.Interface(['function approveAndBridge(address token, uint256 minAmount, uint256 nativeTokenExtraFee, bytes data)']).encodeFunctionData('approveAndBridge', [USDC, 1n, 0n, '0x12'])
    for (const hook of [call(WEIROLL, execute, true), call(BUNGEE_APPROVE_AND_BRIDGE, approveAndBridge, true)]) {
      const a = sign(hooks(OWN, [hook]))
      expect(codes(a)).toEqual(['safe_delegatecall'])
      expect(a.level).toBe('critical')
    }
  })

  describe("CoW's Across bridge hook, read whole", () => {
    const WEIROLL = '0x9585c3062Df1C247d5E373Cfca9167F7dC2b5963'
    const EXECUTE = new ethers.Interface(['function execute(bytes32[] commands, bytes[] state)'])
    // cow-sdk's own planner (@cowprotocol/sdk-weiroll 0.2.13, the createAcrossDepositCall plan): Arbitrum USDC to Base
    // USDC for OWNER, from OWNER's 2.1.0 CoW Shed account, 0.12% fee.
    const SDK_DATA = (
      '0xde792d5f00000000000000000000000000000000000000000000000000000000000000400000000000000000000000000000000000000000000000' +
      '000000000000000100000000000000000000000000000000000000000000000000000000000000000570a082310200ffffffffff0aaf88d065e77c8c' +
      'c2239327c5edb3a432268e5831029beb8e010a01ffffffff015771a4b4029832e79a75de7b485e5fbbec28848f095ea7b301020affffffffffaf88d0' +
      '65e77c8cc2239327c5edb3a432268e58317b93923241000000000000ffe35e9842fceaca96570b734083f4a58e8f7c5f2a000304050a010607080907' +
      '87ffffffffffffffffffffffffffffffffffffffff000000000000000000000000000000000000000000000000000000000000000b00000000000000' +
      '0000000000000000000000000000000000000000000000016000000000000000000000000000000000000000000000000000000000000001a0000000' +
      '00000000000000000000000000000000000000000000000000000001e000000000000000000000000000000000000000000000000000000000000002' +
      '200000000000000000000000000000000000000000000000000000000000000260000000000000000000000000000000000000000000000000000000' +
      '00000002a000000000000000000000000000000000000000000000000000000000000002e00000000000000000000000000000000000000000000000' +
      '000000000000000320000000000000000000000000000000000000000000000000000000000000036000000000000000000000000000000000000000' +
      '000000000000000000000003a000000000000000000000000000000000000000000000000000000000000003e0000000000000000000000000000000' +
      '0000000000000000000000000000000020000000000000000000000000c41803799fe6bd66ff9f2e586ce464e8f2b7bdf50000000000000000000000' +
      '000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000462d53c8abac000000000000000' +
      '00000000000000000000000000000000000000000000000020000000000000000000000000e35e9842fceaca96570b734083f4a58e8f7c5f2a000000' +
      '00000000000000000000000000000000000000000000000000000000200000000000000000000000009858effd232b4033e47d90003d41ec34ecaeda' +
      '940000000000000000000000000000000000000000000000000000000000000020000000000000000000000000af88d065e77c8cc2239327c5edb3a4' +
      '32268e58310000000000000000000000000000000000000000000000000000000000000020000000000000000000000000833589fcd6edb6e08f4c7c' +
      '32d4f71b54bda02913000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000' +
      '000000000000000000000021050000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000' +
      '000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000200000000000000000000000' +
      '00000000000000000000000000000000006adf0240000000000000000000000000000000000000000000000000000000000000002000000000000000' +
      '0000000000000000000000000000000000000000006adf29500000000000000000000000000000000000000000000000000000000000000000'
    )
    const [SDK_COMMANDS, SDK_STATE] = EXECUTE.decodeFunctionData('execute', SDK_DATA) as unknown as [readonly string[], readonly string[]]
    const plan = (commands: readonly string[] = SDK_COMMANDS, state: readonly string[] = SDK_STATE): string => EXECUTE.encodeFunctionData('execute', [commands, state])
    const slot = (index: number, value: string): readonly string[] => SDK_STATE.map((s, i) => (i === index ? value : s))
    const word32 = (n: bigint): string => `0x${word(n)}`
    const EMPTY_WORD = word32(0n)
    const bridged = (data: string, extra: Partial<EvmRiskInput> = {}) => {
      const typed = hooks(OWN, [call(WEIROLL, data, true)])
      return sign({ ...typed, domain: { ...typed.domain, chainId: 42161 } }, { chainId: 42161, ...extra })
    }

    it("reads the SDK's own plan, encoded as the SDK encodes it, as an info naming where it goes", () => {
      expect(plan()).toBe(SDK_DATA)
      const a = bridged(SDK_DATA)
      expect(codes(a)).toEqual(['call_transfer'])
      expect(a.level).toBe('info')
      expect(a.findings[0]?.headline).toBe("This bridges your CoW Shed account's USDC to Base with Across")
      expect(a.findings[0]?.body[0]).toBe(
        `Your CoW Shed account sends all the USDC it holds to Across (0xe35e9842fceaCA96570B734083f4a58e8F7C5f2A), which delivers it to your wallet (${OWNER}) on Base in USDC, less 0.12% for its fee.`,
      )
    })

    it('another recipient, another token, an unknown network or a fee over 10% is critical', () => {
      expect(codes(bridged(plan(SDK_COMMANDS, slot(3, word32(BigInt(DRAINER))))))).toEqual(['order_pays_someone_else'])
      expect(codes(bridged(plan(SDK_COMMANDS, slot(5, word32(BigInt(DRAINER))))))).toEqual(['order_pays_unknown_tokens'])
      expect(codes(bridged(plan(SDK_COMMANDS, slot(6, word32(999_999n)))))).toEqual(['order_pays_unknown_tokens'])
      expect(codes(bridged(plan(SDK_COMMANDS, slot(1, word32(5n * 10n ** 17n)))))).toEqual(['order_underpaid'])
      // The depositor is the CoW Shed account, as CoW writes it — in its own slot, as a crafted plan puts it. Not even the
      // wallet: a wallet depositor could sign Across's speed-up, which sends the bridge anywhere.
      const refundTo = (who: string) => plan(SDK_COMMANDS.map((c, j) => (j === 4 ? c.replace(/^0x00/, '0x0b') : c)), [...SDK_STATE, word32(BigInt(who))])
      for (const who of [DRAINER, OWNER]) {
        const refunds = bridged(refundTo(who))
        expect(codes(refunds)).toEqual(['order_pays_someone_else'])
        expect(refunds.findings[0]?.headline).toBe("HIGH RISK — this bridge is not your CoW Shed account's")
      }
      expect(codes(bridged(refundTo(OWN)))).toEqual(['call_transfer'])
      // Sharing slot 0 with balanceOf's account, another depositor is another account: not CoW's plan.
      expect(codes(bridged(plan(SDK_COMMANDS, slot(0, word32(BigInt(DRAINER))))))).toEqual(['safe_delegatecall'])
    })

    // Real Across fees are ~0.01% from $100 and reach 1% only near its $0.50 minimum.
    it('a fee over 1% is a caution, over 10% critical; no fee says so', () => {
      const twoPercent = bridged(plan(SDK_COMMANDS, slot(1, word32(2n * 10n ** 16n))))
      expect(codes(twoPercent)).toEqual(['order_underpaid'])
      expect(twoPercent.level).toBe('caution')
      expect(twoPercent.findings[0]?.dialogLine).toBe('CAUTION: bridge fee of 2.00%')
      expect(bridged(plan(SDK_COMMANDS, slot(1, word32(0n)))).findings[0]?.body[0]).toContain('in USDC, with no fee.')
    })

    // In the message's place, Weiroll's own index bytes are no slot — 0xfe sends the whole state.
    it("Weiroll's own index bytes as the message, or a bridge to the chain it is on, are not read", async () => {
      const { readCowBridgeHook } = await import('../src/cow-bridge-hook.js')
      const read = (data: string) => readCowBridgeHook({ chainId: 42161, account: OWN, target: WEIROLL, data, valueWei: 0n })
      expect(read(SDK_DATA)).not.toBeNull()
      // Slots 123–126 zero words, as a crafted plan would make them, so only the index byte decides.
      const filler = Array.from({ length: 127 - SDK_STATE.length }, () => EMPTY_WORD)
      expect(read(plan(SDK_COMMANDS, [...SDK_STATE, ...filler]))).not.toBeNull()
      for (const index of ['fb', 'fc', 'fd', 'fe']) {
        expect(read(plan(SDK_COMMANDS.map((c, j) => (j === 4 ? c.replace('0787ffff', `07${index}ffff`) : c)), [...SDK_STATE, ...filler]))).toBeNull()
      }
      expect(codes(bridged(plan(SDK_COMMANDS, slot(6, word32(42161n)))))).toEqual(['safe_delegatecall'])
    })

    // What the wallet receives, said as it arrives; a relayer that alone may deliver it, named.
    it('says WETH arrives as ETH in a wallet, and names an exclusive relayer', () => {
      const ARB_USDC = 'af88d065e77c8cc2239327c5edb3a432268e5831'
      const ARB_WETH = '82af49447d8a07e3bd95bd0d56f35241523fbab1'
      const weth = plan(
        SDK_COMMANDS.map((c) => c.replace(ARB_USDC, ARB_WETH)),
        SDK_STATE.map((v, i) => (i === 4 ? v.replace(ARB_USDC, ARB_WETH) : i === 5 ? word32(BigInt('0x4200000000000000000000000000000000000006')) : v)),
      )
      expect(bridged(weth).findings[0]?.body[0]).toContain(`to your wallet (${OWNER}) on Base in ETH (Across unwraps WETH)`)
      const RELAYER = '0x1111111111111111111111111111111111111111'
      const indices = (SDK_COMMANDS[4] ?? '').slice(2).match(/../g) ?? []
      const exclusiveIndices = `0x${indices.map((b, i) => (i === 7 ? '0b' : i === 10 ? '0c' : b)).join('')}`
      const exclusive = bridged(plan(SDK_COMMANDS.map((c, j) => (j === 4 ? exclusiveIndices : c)), [...SDK_STATE, word32(BigInt(RELAYER)), word32(300n)]))
      expect(exclusive.findings[0]?.body[1]).toBe(`At first, only the relayer ${RELAYER} may deliver it.`)
    })

    it("delivered to the user's own CoW Shed account on the other chain, it is the user's", () => {
      const a = bridged(plan(SDK_COMMANDS, slot(3, word32(BigInt(OWN)))))
      expect(codes(a)).toEqual(['call_transfer'])
      expect(a.findings[0]?.body[0]).toContain(`to your CoW Shed account (${OWN}) on Base`)
    })

    it('a plan the SDK would not write is not read: the delegatecall stays critical', () => {
      const unread = (commands: readonly string[], state: readonly string[] = SDK_STATE): void => {
        expect(codes(bridged(plan(commands, state)))).toEqual(['safe_delegatecall'])
      }
      const swap = (i: number, from: string, to: string): readonly string[] => SDK_COMMANDS.map((c, j) => (j === i ? c.replace(from, to) : c))
      // The math command's result written over the recipient's slot: the recipient would be whatever it returns.
      unread(swap(1, '010a01ffffffff01', '010a01ffffffff03'))
      // Another math contract, a delegatecall command, a sixth command, a message for the recipient to run.
      unread(swap(1, '5771a4b4029832e79a75de7b485e5fbbec28848f', DRAINER.slice(2).toLowerCase()))
      unread(swap(0, '70a0823102', '70a0823100'))
      unread([...SDK_COMMANDS, SDK_COMMANDS[2] ?? ''])
      unread(swap(4, '0787ffff', '078bffff'), [...SDK_STATE, `0x${word(32n)}${'ab'.repeat(32)}`])
      // A deposit to a contract that is not a verified Across SpokePool.
      unread(swap(3, 'e35e9842fceaca96570b734083f4a58e8f7c5f2a', DRAINER.slice(2).toLowerCase()), slot(2, word32(BigInt(DRAINER))))
      // On a chain where CoW's SDK has no Across math contract (Polygon), nothing is read.
      const typed = hooks(OWN, [call(WEIROLL, SDK_DATA, true)])
      expect(codes(sign({ ...typed, domain: { ...typed.domain, chainId: 137 } }, { chainId: 137 }))).toEqual(['safe_delegatecall'])
    })
  })

  it('reads other calls of the account as its own: a call it cannot read on a verified service is a caution', () => {
    const deposit = call(ACROSS, `0x7b939232${addr(OWNER)}${word(1n)}`)
    const a = sign(hooks(OWN, [call(USDC, approve(ACROSS, 9_990_000_000n)), deposit]))
    expect(codes(a)).toEqual(['unknown_function', 'verified_bounded_grant'])
    expect(a.level).toBe('caution')
    expect(a.findings[0]?.headline).toBe('CAUTION — Vexo cannot read where Across SpokePool sends your funds')
    expect(a.findings[0]?.dialogLine).toBe('CAUTION: unreadable call to Across SpokePool')
    // The account's own tokens, said so.
    expect(a.findings[1]?.body[0]).toBe(`Lets Across SpokePool (${ACROSS}) move up to 9,990 USDC from your CoW Shed account, with no end date.`)
  })

  it('names what the account sends elsewhere, says nothing of what it sends home, and a delegatecall is critical', () => {
    const away = sign(hooks(OWN, [call(USDC, transfer(DRAINER, 9_990_000_000n))]))
    expect(codes(away)).toEqual(['call_transfer'])
    expect(away.findings[0]?.body[0]).toBe(`It sends 9,990 USDC from your CoW Shed account to ${DRAINER}.`)
    expect(sign(hooks(OWN, [call(USDC, transfer(OWNER, 9_990_000_000n))])).findings).toEqual([])
    // Coin home is home too; coin elsewhere is named.
    const coin = (to: string): HookCall => ({ target: to, value: (10n ** 18n).toString(), callData: '0x', allowFailure: false, isDelegateCall: false })
    expect(sign(hooks(OWN, [coin(OWNER)])).findings).toEqual([])
    expect(codes(sign(hooks(OWN, [coin(DRAINER)])))).toEqual(['call_transfer'])
    // A transferFrom through the wallet's allowance sends the wallet's tokens.
    const pulled = sign(hooks(OWN, [call(USDC, `0x23b872dd${addr(OWNER)}${addr(DRAINER)}${word(1_000_000n)}`)]))
    expect(pulled.findings[0]?.body[0]).toBe(`It sends 1 USDC from your wallet to ${DRAINER}.`)
    expect(codes(sign(hooks(OWN, [call(DRAINER, '0x12345678', true)])))).toEqual(['safe_delegatecall'])
    expect(sign(hooks(OWN, [call(DRAINER, '0x12345678', true)])).level).toBe('critical')
  })

  // UpdateTrustedExecutor(x), callable only by the account itself, lets x run any call with no signature.
  it('a call of the account itself is critical: it can hand the account to someone else', () => {
    const updateTrustedExecutor = new ethers.Interface(['function updateTrustedExecutor(address who)']).encodeFunctionData('updateTrustedExecutor', [DRAINER])
    const a = sign(hooks(OWN, [call(OWN, updateTrustedExecutor)]))
    expect(codes(a)).toEqual(['safe_owner_change'])
    expect(a.findings[0]?.headline).toBe('HIGH RISK — this changes who controls your CoW Shed account')
  })

  // 1.0.0's factory has no code on Optimism or BSC — its address there is no account of the user's.
  it("knows the account on the chains each factory is on", () => {
    const onBsc = (receiver: string) => {
      const order = cowTo(receiver)
      return sign({ ...order, domain: { ...order.domain, chainId: 56 }, message: { ...order.message, sellToken: '0x55d398326f99059fF775485246999027B3197955', buyToken: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d' } }, { chainId: 56 })
    }
    expect(codes(onBsc(ON_CHAIN[0] ?? ''))).toEqual(['order_pays_someone_else'])
    expect(codes(onBsc(OWN))).toEqual(['order_pays_own_account'])
  })

  it('a list it cannot read whole is critical; hooks for an account not the wallet\'s keep the unknown-signature caution', () => {
    // Another struct (its fields in another order) is not CoW Shed's: its calls are not the ones the account runs.
    expect(codes(sign(hooks(OWN, [call(USDC, '0x')], [...CALL.slice(1), ...CALL.slice(0, 1)])))).toEqual(['unreadable_batch'])
    expect(codes(sign(hooks(OWN, Array.from({ length: 33 }, () => call(USDC, '0x')))))).toEqual(['unreadable_batch'])
    const OTHERS = '0x' + ethers.keccak256(ethers.toUtf8Bytes('x')).slice(26)
    expect(codes(sign(hooks(ethers.getAddress(OTHERS), [call(USDC, transfer(DRAINER, 1n))])))).toEqual(['unknown_signature'])
  })
})

describe('1inch Fusion\'s settlement receiver, on 1inch\'s own site only', () => {
  const SETTLEMENT = '0x2Ad5004c60e16E54d5007C80CE329Adde5B51Ef5'
  const fusion = (receiver: string, makerTraits = 1n << 249n, verifyingContract = ONEINCH_V6) => ({
    types: {
      Order: [
        { name: 'salt', type: 'uint256' },
        { name: 'maker', type: 'address' },
        { name: 'receiver', type: 'address' },
        { name: 'makerAsset', type: 'address' },
        { name: 'takerAsset', type: 'address' },
        { name: 'makingAmount', type: 'uint256' },
        { name: 'takingAmount', type: 'uint256' },
        { name: 'makerTraits', type: 'uint256' },
      ],
    },
    primaryType: 'Order',
    domain: { name: '1inch Aggregation Router', version: '6', chainId: 1, verifyingContract },
    message: { salt: '1', maker: OWNER, receiver, makerAsset: USDC, takerAsset: USDT, makingAmount: '10000000000', takingAmount: '9990000000', makerTraits: makerTraits.toString() },
  })

  it('on 1inch.com, the app itself, a caution that says why', () => {
    const a = sign(fusion(SETTLEMENT), { attestedHost: '1inch.com' })
    expect(codes(a)).toEqual(['order_terms_unread'])
    expect(a.findings[0]?.headline).toBe('CAUTION — 1inch Fusion forwards what you receive')
    expect(a.findings[0]?.body[1]).toBe("It reads as a caution only because 1inch.com, 1inch Fusion's own site, asks for it; from any other site this order would be a high risk.")
  })

  it('anywhere else — a 1inch subdomain too, or not a Fusion order, or another receiver — it pays someone else', () => {
    // 1inch's other hosts redirect to 1inch.com or are run by third parties (feedback board, newsletters…).
    const subdomains = ['app.1inch.io', '1inch.io', 'www.1inch.com', 'submit.1inch.com', 'events.1inch.com', 'wallet.1inch.com']
    for (const attestedHost of [null, 'evil.com', '1inch.com.evil.com', 'fake1inch.com', 'xn--1inch-xyz.com', ...subdomains]) {
      expect(codes(sign(fusion(SETTLEMENT), { attestedHost }))).toEqual(['order_pays_someone_else', 'order_terms_unread'])
    }
    // No extension: no forwarder pays this order's fees — a plain limit order paying the settlement contract.
    expect(codes(sign(fusion(SETTLEMENT, 0n), { attestedHost: '1inch.com' }))).toEqual(['order_pays_someone_else'])
    expect(codes(sign(fusion(DRAINER), { attestedHost: '1inch.com' }))).toEqual(['order_pays_someone_else', 'order_terms_unread'])
    // Another verifying contract (1inch v5) is not the one the settlement extension serves.
    expect(codes(sign(fusion(SETTLEMENT, 1n << 249n, '0x1111111254EEB25477B68fb85Ed929f73A960582'), { attestedHost: '1inch.com' }))).toContain('order_pays_someone_else')
  })

  it('reads the host the app vouches for from an https origin only', async () => {
    const { attestedHostOf } = await import('../src/verified-contracts.js')
    expect(attestedHostOf('https://1inch.com')).toBe('1inch.com')
    expect(attestedHostOf('https://APP.1inch.io:443/swap')).toBe('app.1inch.io')
    expect(attestedHostOf('https://1inch.com.')).toBe('1inch.com')
    expect(attestedHostOf('http://1inch.com')).toBeNull()
    expect(attestedHostOf('1inch.com')).toBeNull()
    expect(attestedHostOf(null)).toBeNull()
  })
})

// ── what real dApps ask for (captured 2026-10-29) ─────

describe('real payloads from CoW Swap, 1inch and Velora', () => {
  const prices = { 'usd-coin': { price: 1 }, tether: { price: 1 }, usdt0: { price: 1 }, ethereum: { price: 3000 }, weth: { price: 3000 } }
  const real = (c: CapturedRequest, attestedHost: string | null = null) =>
    run({ chainId: c.chainId, method: 'eth_signTypedData_v4', params: [OWNER, JSON.stringify(c.typedData)], attestedHost, prices })
  const P = REAL_PAYLOADS

  it('a CoW cross-chain order through NEAR Intents pays a deposit address: a caution on swap.cow.fi only', () => {
    const onCow = real(P.cowNearIntentsOrder, 'swap.cow.fi')
    expect(codes(onCow)).toEqual(['order_pays_someone_else'])
    expect(onCow.level).toBe('caution')
    expect(onCow.findings[0]?.body.join(' ')).toContain('swap.cow.fi')
    for (const host of [null, 'cow.fi', 'barn.cow.fi', 'swap.cow.fi.evil.com', 'evil.com', '1inch.com']) {
      const a = real(P.cowNearIntentsOrder, host)
      expect(codes(a)).toEqual(['order_pays_someone_else'])
      expect(a.level).toBe('critical')
    }
  })

  it('a CoW cross-chain swap through Bungee: the order pays the own CoW Shed account, its hook bridges to the wallet', () => {
    expect(real(P.cowBungeeOrder, 'swap.cow.fi')).toMatchObject({ level: 'info', findings: [{ code: 'order_pays_own_account' }] })
    const hook = real(P.cowBungeeHooks, 'swap.cow.fi')
    expect(hook.level).toBe('info')
    expect(codes(hook)).toEqual(['call_transfer'])
    expect(hook.findings[0]?.headline).toMatch(/^This bridges your CoW Shed account's USDC to .+ with Across$/)
    expect(hook.findings[0]?.body[0]).toMatch(
      new RegExp(`^Your CoW Shed account sends all the USDC it holds through Bungee to Across \\(0xe35e9842fceaCA96570B734083f4a58e8F7C5f2A\\), which delivers it to your wallet \\(${OWNER}\\) on .+ in USDC, less at most 0\\.010% for its fee\\.$`),
    )
  })

  it("1inch.com's Fusion orders pay the wallet, with an extension: a caution, the same off the site", () => {
    for (const c of [P.oneinchFusionUsdt0, P.oneinchFusionWeth]) {
      for (const host of ['1inch.com', null]) {
        const a = real(c, host)
        expect(codes(a)).toEqual(['order_terms_unread'])
        expect(a.level).toBe('caution')
      }
    }
  })

  it("1inch Fusion+ says the order is cross-chain on 1inch.com; its placeholder pays nothing anywhere else", () => {
    const a = real(P.oneinchFusionPlus, '1inch.com')
    expect(codes(a)).toEqual(['order_terms_unread'])
    expect(a.findings[0]?.body[0]).toContain('cross-chain order (1inch Fusion+)')
    expect(JSON.stringify(a)).not.toContain('does not know')
    // Executed on a fork, the placeholder's transferFrom always succeeds — a giveaway off 1inch's app.
    for (const host of [null, 'app.1inch.io', 'evil.com']) {
      const off = real(P.oneinchFusionPlus, host)
      expect(codes(off)).toEqual(['order_pays_unknown_tokens'])
      expect(off.level).toBe('critical')
    }
  })

  it("Velora's own Delta orders and their permits read calm, the bridge to Base named", () => {
    expect(codes(real(P.veloraPermit, 'app.velora.xyz'))).toEqual(['verified_bounded_grant'])
    expect(real(P.veloraDeltaOrder, 'app.velora.xyz')).toMatchObject({ level: 'info', findings: [] })
    const bridge = real(P.veloraDeltaBridgeOrder, 'app.velora.xyz')
    expect(bridge.level).toBe('info')
    expect(codes(bridge)).toEqual(['call_transfer'])
    expect(bridge.findings[0]?.headline).toBe('This order bridges what you receive to Base with Across')
    expect(bridge.findings[0]?.body[0]).toBe('Velora Delta sends the USDC this order receives to Across, which delivers it to you on Base as USDC, less at most 0.022% for the relayer.')
  })
})

describe('Velora Delta: the partner fee and the bridge', () => {
  const delta = (P_: CapturedRequest = REAL_PAYLOADS.veloraDeltaBridgeOrder) => P_.typedData as { domain: object; types: object; primaryType: string; message: Record<string, unknown> }
  const withMessage = (patch: Record<string, unknown>, base: CapturedRequest = REAL_PAYLOADS.veloraDeltaBridgeOrder) => {
    const t = delta(base)
    return { ...t, message: { ...t.message, ...patch } }
  }
  const bridgeOf = (patch: Record<string, unknown>) => ({ ...(delta().message['bridge'] as Record<string, unknown>), ...patch })
  const signDelta = (typed: unknown, attestedHost: string | null = 'app.velora.xyz') =>
    run({ chainId: 42161, method: 'eth_signTypedData_v4', params: [OWNER, JSON.stringify(typed)], attestedHost })
  const PARTNER = '0x000000000000000000000000000000000000BEEF'
  const partnerAndFee = (partner: string, low: bigint) => ((BigInt(partner) << 96n) | low).toString()
  const across = (handler: string, maxRelayerFee: bigint) => ethers.AbiCoder.defaultAbiCoder().encode(['address', 'uint256'], [handler, maxRelayerFee])
  const ARB_USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'

  it("a partner's fee from 1% is a caution naming it, capped at the contract's 2%", () => {
    const fee = signDelta(withMessage({ partnerAndFee: partnerAndFee(PARTNER, 150n), bridge: bridgeOf({ destinationChainId: 0 }) }))
    expect(codes(fee)).toEqual(['order_partner_fee'])
    expect(fee.findings[0]?.headline).toBe('CAUTION — a partner of the site takes 1.50% of what you receive')
    const capped = signDelta(withMessage({ partnerAndFee: partnerAndFee(PARTNER, 255n), bridge: bridgeOf({ destinationChainId: 0 }) }))
    expect(capped.findings[0]?.headline).toContain('takes 2.00%')
    // Under 1%, or with no partner at all (the contract takes no fee then): calm.
    expect(codes(signDelta(withMessage({ partnerAndFee: partnerAndFee(PARTNER, 99n), bridge: bridgeOf({ destinationChainId: 0 }) })))).toEqual([])
    expect(codes(signDelta(withMessage({ partnerAndFee: partnerAndFee(ethers.ZeroAddress, 200n), bridge: bridgeOf({ destinationChainId: 0 }) })))).toEqual([])
  })

  it('a partner that keeps what solvers add makes the order taker-priced: selling what Vexo cannot value is a caution', () => {
    const LONG_TAIL = '0x1111111111111111111111111111111111111111'
    const sale = (low: bigint) => withMessage({ srcToken: LONG_TAIL, srcAmount: '1000000000000000000000', partnerAndFee: partnerAndFee(PARTNER, low), bridge: bridgeOf({ destinationChainId: 0 }) })
    const prices = { 'usd-coin': { price: 1 } }
    expect(codes(run({ chainId: 42161, method: 'eth_signTypedData_v4', params: [OWNER, JSON.stringify(sale(0x100n))], prices, attestedHost: null }))).toEqual(['order_unvalued'])
    // Without the flag (or with a fee, which the contract takes instead): solvers compete, calm.
    expect(codes(run({ chainId: 42161, method: 'eth_signTypedData_v4', params: [OWNER, JSON.stringify(sale(0x200n))], prices, attestedHost: null }))).toEqual([])
  })

  it('a bridge into another token, a network Vexo does not know, or the other side is critical', () => {
    for (const bridge of [
      bridgeOf({ outputToken: '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2' }), // USDT on Base
      bridgeOf({ outputToken: DRAINER }),
      bridgeOf({ destinationChainId: 999999 }),
      bridgeOf({ destinationChainId: 84532 }), // Base Sepolia
    ]) {
      const a = signDelta(withMessage({ bridge }))
      expect(codes(a)).toEqual(['order_pays_unknown_tokens'])
      expect(a.level).toBe('critical')
    }
  })

  it('a wrong decimal conversion delivers a fraction: critical', () => {
    for (const scalingFactor of [-6, 1, 12]) {
      expect(codes(signDelta(withMessage({ bridge: bridgeOf({ scalingFactor }) })))).toEqual(['order_underpaid'])
    }
  })

  it("Across's handler must be Across's own on the network it delivers on", () => {
    const unknown = signDelta(withMessage({ bridge: bridgeOf({ protocolData: across(DRAINER, 0n) }) }))
    expect(codes(unknown)).toEqual(['order_pays_someone_else'])
    expect(unknown.level).toBe('critical')
    for (const handler of ['0x924a9f036260DdD5808007E1AA95f08eD08aA569', '0x0F7Ae28dE1C8532170AD4ee566B5801485c13a0E']) {
      expect(codes(signDelta(withMessage({ bridge: bridgeOf({ protocolData: across(handler, 0n) }) })))).toEqual(['call_transfer'])
    }
    // Not deployed on Avalanche: a handler with no code there is not Across's.
    expect(codes(signDelta(withMessage({ bridge: bridgeOf({ destinationChainId: 43114, outputToken: '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E', protocolData: across('0x924a9f036260DdD5808007E1AA95f08eD08aA569', 0n) }) })))).toEqual([
      'order_pays_someone_else',
    ])
  })

  it("the relayer's cap: calm to 1%, a caution to 10%, critical beyond", () => {
    const at = (maxRelayerFee: bigint) => signDelta(withMessage({ bridge: bridgeOf({ protocolData: across(ethers.ZeroAddress, maxRelayerFee) }) }))
    const amount = BigInt(String(delta().message['destAmount']))
    expect(at((amount * 99n) / 10_000n).level).toBe('info')
    const caution = at((amount * 5n) / 100n)
    expect(codes(caution)).toEqual(['order_underpaid'])
    expect(caution.level).toBe('caution')
    expect(at((amount * 11n) / 100n).level).toBe('critical')
    expect(at(amount * 1000n).findings[0]?.headline).toBe('HIGH RISK — this bridge may keep 100.00% of what you receive')
  })

  it('a bridge Vexo cannot read is a caution: Velora choosing it at settlement, another bridge module, other terms, another struct', () => {
    for (const typed of [
      withMessage({ bridge: bridgeOf({ protocolSelector: '0x00000000', protocolData: '0x' }) }),
      ...['0x00d8512c', '0x01d4f1d4', '0x8b64fd5e', '0x66ad5736', '0xb8829306'].map((protocolSelector) => withMessage({ bridge: bridgeOf({ protocolSelector }) })), // Stargate, CCTP, Celer, Mayan, Relay
      withMessage({ bridge: bridgeOf({ protocolData: `${across(ethers.ZeroAddress, 1n)}00` }) }),
    ]) {
      const a = signDelta(typed)
      expect(codes(a)).toEqual(['order_terms_unread'])
      expect(a.level).toBe('caution')
    }
    const t = delta()
    const reordered = { ...t, types: { ...(t.types as Record<string, unknown>), Bridge: [...((t.types as Record<string, readonly unknown[]>)['Bridge'] ?? [])].reverse() } }
    expect(codes(signDelta(reordered))).toEqual(['order_terms_unread'])
  })

  // The selector is delegatecalled on Velora's contract — any function of its modules, not only a bridge.
  it("a selector that is none of Delta's bridges is critical: an older module's, a fee claim, anything", () => {
    for (const protocolSelector of ['0x7ae1d4cb', '0x21eaa4cd', '0x9ba372c2', '0x91afd3bc', '0xdeadbeef']) {
      const a = signDelta(withMessage({ bridge: bridgeOf({ protocolSelector }) }))
      expect(codes(a)).toEqual(['order_terms_unread'])
      expect(a.level).toBe('critical')
    }
  })

  // Across delivers no native placeholder.
  it('a bridge that would deliver the native placeholder is critical', () => {
    expect(codes(signDelta(withMessage({ bridge: bridgeOf({ outputToken: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE' }) })))).toEqual(['order_pays_unknown_tokens'])
  })

  // Surplus is measured from expectedAmount, which the site writes — below destAmount too. Executed on an
  // Arbitrum fork: expectedAmount 0 with partnerTakesSurplus paid the user 0 and the partner half of what arrived.
  it("values a Delta order at what Velora's settlement leaves the user: expectedAmount below the least is no longer calm", () => {
    const prices = { 'usd-coin': { price: 1 } }
    const at = (patch: Record<string, unknown>) =>
      run({ chainId: 42161, method: 'eth_signTypedData_v4', params: [OWNER, JSON.stringify(withMessage({ bridge: bridgeOf({ destinationChainId: 0 }), ...patch }))], prices, attestedHost: 'app.velora.xyz' })
    const least = BigInt(String(delta().message['destAmount']))
    const takes = (e: bigint) => ({ expectedAmount: e.toString(), partnerAndFee: partnerAndFee(PARTNER, 0x100n) })
    // The partner keeps all the surplus above 0 or 1 unit: the user gets nothing.
    for (const e of [0n, 1n]) {
      const a = at(takes(e))
      expect(a.level).toBe('critical')
      expect(codes(a)).toContain(e === 0n ? 'order_gives_for_nothing' : 'order_underpaid')
    }
    // Above half the least: no longer underpaid, but said.
    const sixty = at(takes((least * 6n) / 10n))
    expect(sixty.level).toBe('caution')
    expect(codes(sixty)).toEqual(['order_underpaid'])
    expect(sixty.findings[0]?.body[0]).toContain(`Velora and ${ethers.getAddress(PARTNER)}, a partner the site chose, keep all`)
    // With no partner Velora keeps half of it: (least + 20%) / 2 = 60% of the least.
    const half = at({ expectedAmount: ((least * 2n) / 10n).toString(), partnerAndFee: '0' })
    expect(half.level).toBe('caution')
    expect(half.findings[0]?.body[0]).toContain('keep half')
    // capSurplus bounds it at 1% of expectedAmount: calm.
    expect(codes(at({ expectedAmount: ((least * 6n) / 10n).toString(), partnerAndFee: partnerAndFee(PARTNER, 0x300n) }))).toEqual([])
    // At or above the least (Velora's own app): calm.
    expect(codes(at(takes(least)))).toEqual([])
    // The bridge's relayer cap is read against the same floor.
    const bridged = run({ chainId: 42161, method: 'eth_signTypedData_v4', params: [OWNER, JSON.stringify(withMessage({ ...takes(1n) }))], prices, attestedHost: 'app.velora.xyz' })
    expect(bridged.level).toBe('critical')
  })

  it('a destination of this network, or none, pays here: no bridge', () => {
    expect(codes(signDelta(withMessage({ bridge: bridgeOf({ destinationChainId: 42161 }) })))).toEqual([])
    expect(codes(signDelta(withMessage({ bridge: bridgeOf({ destinationChainId: 0, outputToken: DRAINER }) })))).toEqual([])
  })

  it('a bridge to someone else is the beneficiary rule: critical', () => {
    expect(codes(signDelta(withMessage({ beneficiary: DRAINER })))).toEqual(['order_pays_someone_else', 'call_transfer'])
    expect(signDelta(withMessage({ beneficiary: DRAINER })).level).toBe('critical')
    expect(codes(signDelta(withMessage({ beneficiary: ARB_USDC })))[0]).toBe('order_pays_someone_else')
  })
})

describe("Across's speed-up (UpdateDepositDetails)", () => {
  const update = (recipient: Readonly<{ type: 'bytes32' | 'address'; value: string }>, message = '0x', outputAmount = '99000000') => ({
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
      ],
      UpdateDepositDetails: [
        { name: 'depositId', type: 'uint256' },
        { name: 'originChainId', type: 'uint256' },
        { name: 'updatedOutputAmount', type: 'uint256' },
        { name: 'updatedRecipient', type: recipient.type },
        { name: 'updatedMessage', type: 'bytes' },
      ],
    },
    primaryType: 'UpdateDepositDetails',
    domain: { name: 'ACROSS-V2', version: '1.0.0', chainId: 1 },
    message: { depositId: '42', originChainId: '1', updatedOutputAmount: outputAmount, updatedRecipient: recipient.value, updatedMessage: message },
  })
  const b32 = (a: string) => `0x${addr(a)}`

  it('to another recipient, an address or not, or with a message: critical', () => {
    for (const typed of [
      update({ type: 'bytes32', value: b32(DRAINER) }),
      update({ type: 'address', value: DRAINER }),
      update({ type: 'bytes32', value: `0x${'ab'.repeat(32)}` }), // a Solana recipient
      update({ type: 'bytes32', value: b32(OWNER) }, '0x1234'),
    ]) {
      const a = sign(typed)
      expect(codes(a)).toEqual(['bridge_update'])
      expect(a.level).toBe('critical')
      expect(a.findings[0]?.dialogLine?.length ?? 0).toBeLessThanOrEqual(DIALOG_LINE_MAX)
    }
    expect(sign(update({ type: 'bytes32', value: `0x${'ab'.repeat(32)}` })).findings[0]?.body[0]).toContain('not EVM')
    // Each has its own OS-dialog line, never the generic fallback.
    for (const typed of [update({ type: 'bytes32', value: b32(DRAINER) }), update({ type: 'bytes32', value: b32(OWNER) }, '0x1234'), update({ type: 'bytes32', value: b32(OWNER) })]) {
      expect(sign(typed).findings[0]?.dialogLine).not.toMatch(/review this request$/)
    }
  })

  // The amount anchors nothing Vexo can see — a caution on Across's own app only.
  it("to the wallet itself, a caution naming the new amount on app.across.to, critical anywhere else", () => {
    for (const recipient of [{ type: 'bytes32', value: b32(OWNER) }, { type: 'address', value: OWNER }] as const) {
      const onAcross = sign(update(recipient, '0x', '99000000'), { attestedHost: 'app.across.to' })
      expect(onAcross.level).toBe('caution')
      expect(onAcross.findings[0]?.body[0]).toContain('for 99,000,000 base units')
      for (const attestedHost of [null, 'across.to', 'evil.com', 'app.velora.xyz']) {
        const elsewhere = sign(update(recipient, '0x', '1'), { attestedHost })
        expect(elsewhere.findings[0]?.body[0]).toContain('for 1 base unit of')
        expect(elsewhere.level).toBe('critical')
        expect(elsewhere.findings[0]?.headline).toBe('HIGH RISK — this lets a relayer keep one of your Across bridges')
      }
    }
  })

  it("another domain is not Across's (Across refuses its signature): not read as a speed-up", () => {
    const t = update({ type: 'bytes32', value: b32(DRAINER) })
    expect(codes(sign({ ...t, domain: { ...t.domain, name: 'ACROSS-V3' } }))).not.toContain('bridge_update')
  })
})

describe("CoW's Bungee bridge hook, read whole", () => {
  const P = REAL_PAYLOADS.cowBungeeHooks
  const SHED = '0xc41803799fe6bd66FF9f2E586Ce464E8f2b7bDF5'
  const OUTER = new ethers.Interface(['function approveAndBridge(address token, uint256 minAmount, uint256 nativeTokenExtraFee, bytes data)'])
  const ACROSS_DATA = '(address[],address[],uint256,uint32[],uint256,uint8,uint8,bytes32,bytes)'
  const coder = ethers.AbiCoder.defaultAbiCoder()
  type Hook = { target: string; value: string; callData: string; allowFailure: boolean; isDelegateCall: boolean }
  const typed = P.typedData as { domain: object; types: object; primaryType: string; message: { calls: Hook[]; nonce: string; deadline: string } }
  const realCall = typed.message.calls[0] as Hook
  // The real hook, read back into the fields the SDK wrote.
  const [token, minAmount, extraFee, data] = OUTER.decodeFunctionData('approveAndBridge', realCall.callData) as unknown as [string, bigint, bigint, string]
  const route = data.slice(2, data.length - 192)
  const tagged = route.slice(-56).startsWith('d00dfeeddeadbeef')
  const argsHex = route.slice(16, tagged ? route.length - 56 : route.length)
  const [amount, across] = coder.decode(['uint256', ACROSS_DATA], `0x${argsHex}`) as unknown as [bigint, unknown[]]
  const real = {
    token, minAmount, extraFee, amount,
    routeId: Number.parseInt(route.slice(0, 8), 16), selector: `0x${route.slice(8, 16)}`,
    addresses: [...(across[0] as string[])], tokens: [...(across[1] as string[])], toChainId: across[2] as bigint, times: [...(across[3] as bigint[])],
    fee: across[4] as bigint, inDec: across[5] as bigint, outDec: across[6] as bigint, metadata: across[7] as string, message: across[8] as string,
    tail: tagged ? route.slice(-56) : '', trailer: { index: 8n, modifyOutput: false, out: 0n },
  }
  type Fields = typeof real
  const build = (f: Fields): string => {
    const args = coder.encode(['uint256', ACROSS_DATA], [f.amount, [f.addresses, f.tokens, f.toChainId, f.times, f.fee, f.inDec, f.outDec, f.metadata, f.message]]).slice(2)
    const trailer = coder.encode(['uint256', 'bool', 'uint256'], [f.trailer.index, f.trailer.modifyOutput, f.trailer.out]).slice(2)
    return OUTER.encodeFunctionData('approveAndBridge', [f.token, f.minAmount, f.extraFee, `0x${f.routeId.toString(16).padStart(8, '0')}${f.selector.slice(2)}${args}${f.tail}${trailer}`])
  }
  const withCall = (callData: string, patch: Partial<Hook> = {}) => ({ ...typed, message: { ...typed.message, calls: [{ ...realCall, callData, ...patch }] } })
  const assess = (t: unknown) => run({ chainId: 42161, method: 'eth_signTypedData_v4', params: [OWNER, JSON.stringify(t)], attestedHost: 'swap.cow.fi' })
  const variant = (patch: Partial<Fields>) => assess(withCall(build({ ...real, ...patch })))
  const ARB_USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'

  it('the builder reproduces the SDK hook byte for byte, and its fields are what the UI quoted', () => {
    expect(build(real)).toBe(realCall.callData.toLowerCase())
    expect(real.routeId).toBe(431)
    expect(real.addresses.map((a) => a.toLowerCase())).toEqual([SHED.toLowerCase(), OWNER.toLowerCase()])
    expect(real.toChainId).toBe(10n)
    expect(real.fee).toBe(10294n)
    expect(real.tail.startsWith('d00dfeeddeadbeef')).toBe(true)
  })

  it('a bridge to another address, or to another user\'s CoW Shed account, is critical', () => {
    expect(codes(variant({ addresses: [SHED, DRAINER] }))).toEqual(['order_pays_someone_else'])
    expect(variant({ addresses: [SHED, DRAINER] }).level).toBe('critical')
  })

  it('a bridge it does not read exactly stays a critical delegatecall', () => {
    for (const patch of [
      { addresses: [OWNER, OWNER] }, // the wallet as depositor: Across's speed-up
      { addresses: [SHED, ethers.ZeroAddress] },
      { routeId: 415 }, // the older Across struct
      { routeId: 426 }, // CCTP v2
      { selector: '0x792ebcb9' },
      { trailer: { index: 8n, modifyOutput: true, out: 0n } },
      { trailer: { index: 40n, modifyOutput: false, out: 0n } },
      { tokens: [USDC, real.tokens[1] ?? ''] }, // pulls another token than the one approved
      { message: '0x1234' },
      { amount: real.amount + 1n },
      { fee: real.minAmount },
      { times: [real.times[1] ?? 0n, real.times[0] ?? 0n] },
      { toChainId: 42161n },
      { extraFee: 1n },
      { minAmount: 0n, amount: 0n },
      { tail: `${real.tail}00` },
      { tail: 'ff'.repeat(28) },
      { addresses: [SHED, OWNER, DRAINER] },
    ] as const) {
      const a = variant(patch as Partial<Fields>)
      expect(codes(a)).toEqual(['safe_delegatecall'])
      expect(a.level).toBe('critical')
    }
    // A plain call, a value, or another target.
    expect(codes(assess(withCall(realCall.callData, { isDelegateCall: false })))).not.toContain('call_transfer')
    expect(codes(assess(withCall(realCall.callData, { value: '1' })))).toEqual(['safe_delegatecall'])
    expect(codes(assess(withCall(realCall.callData, { target: DRAINER })))).toEqual(['safe_delegatecall'])
    // A non-canonical encoding of the same fields (an inflated offset in the outer call).
    const outer = realCall.callData.slice(10)
    const inflated = `${realCall.callData.slice(0, 10)}${outer.slice(0, 192)}${(BigInt(`0x${outer.slice(192, 256)}`) + 32n).toString(16).padStart(64, '0')}${'00'.repeat(32)}${outer.slice(256)}`
    expect(codes(assess(withCall(inflated)))).toEqual(['safe_delegatecall'])
  })

  it('read exactly, a token Vexo does not know on this network is critical', () => {
    expect(codes(variant({ token: USDC, tokens: [USDC, real.tokens[1] ?? ''] }))).toEqual(['order_pays_unknown_tokens'])
  })

  // A fee too small to print reads as such, never in scientific notation.
  it('says a tiny fee in words', () => {
    expect(variant({ fee: 1n }).findings[0]?.body[0]).toContain('with a fee under 0.0001%.')
  })

  it('the referrer tag is optional', () => {
    expect(codes(variant({ tail: '' }))).toEqual(['call_transfer'])
  })

  it('into another token, wrong decimals, or a fee from 1% / beyond 10%', () => {
    expect(codes(variant({ tokens: [ARB_USDC, '0x94b008aA00579c1307B0EF2c499aD98a8ce58e58'] }))).toEqual(['order_pays_unknown_tokens']) // USDT on OP
    for (const decimals of [{ inDec: 6n, outDec: 18n }, { inDec: 18n, outDec: 6n }, { inDec: 0n, outDec: 0n }]) {
      expect(variant(decimals).findings[0]?.headline).toBe('HIGH RISK — this bridge delivers a fraction of what it takes')
    }
    const caution = variant({ fee: (real.minAmount * 5n) / 100n })
    expect(caution.level).toBe('caution')
    expect(codes(caution)).toEqual(['order_underpaid'])
    expect(variant({ fee: (real.minAmount * 11n) / 100n }).level).toBe('critical')
  })
})

// Every finding for real dApp payloads has its own OS-dialog line, never the generic fallback.
describe('dialog lines', () => {
  it('none falls back to "review this request"', () => {
    const P = REAL_PAYLOADS
    const lines = [
      run({ chainId: 42161, method: 'eth_signTypedData_v4', params: [OWNER, JSON.stringify(P.cowNearIntentsOrder.typedData)], attestedHost: null }),
      run({ chainId: 42161, method: 'eth_signTypedData_v4', params: [OWNER, JSON.stringify(P.cowNearIntentsOrder.typedData)], attestedHost: 'swap.cow.fi' }),
      run({ chainId: 42161, method: 'eth_signTypedData_v4', params: [OWNER, JSON.stringify(P.oneinchFusionPlus.typedData)], attestedHost: null }),
    ].flatMap((a) => a.findings.map((f) => f.dialogLine))
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) {
      expect(line).not.toMatch(/review this request$/)
      expect(line?.length ?? 0).toBeLessThanOrEqual(DIALOG_LINE_MAX)
    }
  })
})
