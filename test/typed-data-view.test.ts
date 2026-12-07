/**
 * An EIP-712 request as the approval screens show it.
 *
 * Bugs pinned: the message was shown as JSON in insertion
 * order and cut at 4 000 characters. A key the types do not declare (not
 * signed) put first pushed a Permit's spender and amount off the view, and
 * Approve stayed enabled. Mobile showed no summary of what a Permit grants.
 */

import { describe, it, expect } from 'vitest'
import { ethers } from 'ethers'
import { AUTHORIZATION_TYPES, describeTypedData as describeWith, PERMIT_TYPES, TYPED_DATA_TEXT_LIMIT } from '../src/typed-data-view.js'
import { orderLines, orderReceipt, type TypedDataOrder, type UsdPrices } from '../src/typed-data-order.js'
import { REGISTRY } from './fixtures/registry.js'

const describeTypedData = (raw: unknown, chainId: number, prices: UsdPrices) => describeWith(REGISTRY, raw, chainId, prices)

const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'
const USDT_ETH = '0xdAC17F958D2ee523a2206206994597C13D831ec7'
const DAI = '0x6B175474E89094C44Da98b954EedeAC495271d0F'
const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3'
const OWNER = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94'
const DRAINER = '0x000000000000000000000000000000000000dEaD'

const permit = (message: Readonly<Record<string, unknown>>) => ({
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
  domain: { name: 'USD Coin', version: '2', chainId: 1, verifyingContract: USDC },
  message,
})
const PERMIT_MESSAGE = { owner: OWNER, spender: DRAINER.toLowerCase(), value: ethers.MaxUint256.toString(), nonce: 0, deadline: '1893456000' }

/** The app's prices, as the price stores keep them. */
const PRICES = { ethereum: { price: 3000 }, weth: { price: 3000 }, polygon: { price: 0.25 }, tether: { price: 1 }, 'usd-coin': { price: 1 } }

function view(raw: unknown, chainId = 1) {
  const r = describeTypedData(raw, chainId, PRICES)
  if (!r.ok) throw new Error(`not readable: ${r.error.kind}`)
  return r.value
}

describe('describeTypedData', () => {
  it('lists the signed fields in declared order, addresses checksummed and numbers in decimal', () => {
    expect(view(permit(PERMIT_MESSAGE)).messageText.split('\n')).toEqual([
      `owner: ${OWNER}`,
      `spender: ${DRAINER}`,
      `value: ${ethers.MaxUint256.toString()}`,
      'nonce: 0',
      'deadline: 1893456000',
    ])
  })

  it('shows the domain, the chain it binds, and the type that is signed', () => {
    expect(view(permit(PERMIT_MESSAGE))).toMatchObject({ domainName: 'USD Coin', chainId: '1', verifyingContract: USDC, primaryType: 'Permit' })
    const { chainId: _chainId, ...unbound } = permit(PERMIT_MESSAGE).domain
    expect(view({ ...permit(PERMIT_MESSAGE), domain: unbound }).chainId).toBeNull()
  })

  it('shows the spender and amount of a Permit padded with a long key the types do not declare', () => {
    const padded = view(permit({ memo: 'x'.repeat(4_100), ...PERMIT_MESSAGE }))
    expect(padded.messageText).toContain(`spender: ${DRAINER}`)
    expect(padded.messageText).toContain(`value: ${ethers.MaxUint256.toString()}`)
    expect(padded.messageText).not.toContain('memo')
    expect(padded.approval).toMatchObject({ spender: DRAINER, allowances: [{ unlimited: true }] })
  })

  it('makes a request too long to show whole unreadable — never cut', () => {
    const long = {
      types: { Note: [{ name: 'text', type: 'string' }] },
      primaryType: 'Note',
      domain: { name: 'Notes', chainId: 1 },
      message: { text: 'y'.repeat(TYPED_DATA_TEXT_LIMIT) },
    }
    // The fields' text, the domain's name and the type's: everything the screens show.
    expect(describeTypedData(long, 1, {})).toEqual({ ok: false, error: { kind: 'too_long', length: TYPED_DATA_TEXT_LIMIT + 8 + 'Notes'.length + 'Note'.length } })
  })

  // The limit is exact — what shows in exactly TYPED_DATA_TEXT_LIMIT characters is shown.
  it('shows a request of exactly the limit; refuses one character more', () => {
    const note = (length: number) => ({
      types: { Note: [{ name: 'text', type: 'string' }] },
      primaryType: 'Note',
      domain: { name: 'Notes', chainId: 1 },
      message: { text: 'y'.repeat(length - 8 - 'Notes'.length - 'Note'.length) },
    })
    expect(describeTypedData(note(TYPED_DATA_TEXT_LIMIT), 1, {}).ok).toBe(true)
    expect(describeTypedData(note(TYPED_DATA_TEXT_LIMIT + 1), 1, {})).toEqual({ ok: false, error: { kind: 'too_long', length: TYPED_DATA_TEXT_LIMIT + 1 } })
  })

  // A domain name of 262 000 zero-width spaces escaped to 1.5 M characters, outside the limit.
  it('counts the domain name in what is too long to show', () => {
    const named = { types: { Note: [{ name: 'text', type: 'string' }] }, primaryType: 'Note', domain: { name: '\u200b'.repeat(4_000), chainId: 1 }, message: { text: 'hi' } }
    const r = describeTypedData(named, 1, {})
    expect(r.ok ? null : r.error.kind).toBe('too_long')
  })

  it('passes on the reading refusals: another chain, an undeclared primary type', () => {
    expect(describeTypedData(permit(PERMIT_MESSAGE), 11155111, {})).toMatchObject({ ok: false, error: { kind: 'chain_mismatch' } })
    expect(describeTypedData({ ...permit(PERMIT_MESSAGE), primaryType: 'Login' }, 1, {})).toMatchObject({
      ok: false,
      error: { kind: 'unknown_primary_type' },
    })
  })

  it('escapes text a dApp chose: a newline cannot draw a fake line, bidi and zero-width characters are shown', () => {
    const note = (text: string) => ({ types: { Note: [{ name: 'text', type: 'string' }] }, primaryType: 'Note', domain: { name: 'N\u202e' }, message: { text } })
    const v = view(note('Pay \u202etxt.exe\u202c safe\nspender: 0xgood\u200b\u2028'))
    expect(v.messageText.split('\n')).toEqual(['text: "Pay \\u202etxt.exe\\u202c safe\\nspender: 0xgood\\u200b\\u2028"'])
    expect(v.domainName).toBe('N\\u202e')
  })

  it('shows a bool as it is signed: ethers encodes the string "false" as true', () => {
    const flag = { types: { Flag: [{ name: 'on', type: 'bool' }] }, primaryType: 'Flag', domain: {}, message: { on: 'false' } }
    expect(view(flag).messageText).toBe('on: true')
  })

  it('indents nested structs and lists array items', () => {
    const mail = {
      types: {
        Mail: [{ name: 'from', type: 'Person' }, { name: 'to', type: 'Person[]' }, { name: 'contents', type: 'string' }],
        Person: [{ name: 'name', type: 'string' }, { name: 'wallet', type: 'address' }],
      },
      primaryType: 'Mail',
      domain: { name: 'Ether Mail', version: '1', chainId: 1 },
      message: {
        from: { name: 'Cow', wallet: OWNER },
        to: [{ name: 'Bob', wallet: DRAINER }],
        contents: 'Hello, Bob!',
      },
    }
    expect(view(mail).messageText.split('\n')).toEqual([
      'from:',
      '  name: "Cow"',
      `  wallet: ${OWNER}`,
      'to: 1 item',
      '  [0]:',
      '    name: "Bob"',
      `    wallet: ${DRAINER}`,
      'contents: "Hello, Bob!"',
    ])
    expect(view(mail).approval).toBeNull()
  })

  it('shows bytes as hex', () => {
    const blob = { types: { Blob: [{ name: 'data', type: 'bytes' }, { name: 'tag', type: 'bytes4' }] }, primaryType: 'Blob', domain: {}, message: { data: '0xABCDEF', tag: '0x12345678' } }
    expect(view(blob).messageText.split('\n')).toEqual(['data: 0xabcdef', 'tag: 0x12345678'])
  })
})

describe('what a token approval grants', () => {
  it('EIP-2612 Permit: the token is the verifying contract; an amount this large is unlimited', () => {
    expect(view(permit(PERMIT_MESSAGE)).approval).toEqual({
      kind: 'permit',
      spender: DRAINER,
      allowances: [{ token: USDC, amount: ethers.MaxUint256.toString(), unlimited: true }],
      deadline: '1893456000',
    })
  })

  it('EIP-2612 Permit for a set amount', () => {
    expect(view(permit({ ...PERMIT_MESSAGE, value: '1000000' })).approval?.allowances).toEqual([{ token: USDC, amount: '1000000', unlimited: false }])
  })

  it('DAI-style Permit: allowed grants the maximum; an expiry of 0 never expires', () => {
    const dai = {
      types: {
        Permit: [
          { name: 'holder', type: 'address' },
          { name: 'spender', type: 'address' },
          { name: 'nonce', type: 'uint256' },
          { name: 'expiry', type: 'uint256' },
          { name: 'allowed', type: 'bool' },
        ],
      },
      primaryType: 'Permit',
      domain: { name: 'Dai Stablecoin', version: '1', chainId: 1, verifyingContract: DAI },
      message: { holder: OWNER, spender: DRAINER, nonce: 0, expiry: 0, allowed: true },
    }
    expect(view(dai).approval).toEqual({
      kind: 'permit',
      spender: DRAINER,
      allowances: [{ token: DAI, amount: ethers.MaxUint256.toString(), unlimited: true }],
      deadline: null,
    })
    expect(view({ ...dai, message: { ...dai.message, allowed: false, expiry: 5 } }).approval).toMatchObject({
      allowances: [{ amount: '0', unlimited: false }],
      deadline: '5',
    })
  })

  const PERMIT_DETAILS = [
    { name: 'token', type: 'address' },
    { name: 'amount', type: 'uint160' },
    { name: 'expiration', type: 'uint48' },
    { name: 'nonce', type: 'uint48' },
  ]
  const P2_DOMAIN = { name: 'Permit2', chainId: 1, verifyingContract: PERMIT2 }
  const MAX_UINT160 = (2n ** 160n - 1n).toString()

  it('Permit2 PermitSingle: the token and amount in details, until sigDeadline', () => {
    const single = {
      types: {
        PermitSingle: [{ name: 'details', type: 'PermitDetails' }, { name: 'spender', type: 'address' }, { name: 'sigDeadline', type: 'uint256' }],
        PermitDetails: PERMIT_DETAILS,
      },
      primaryType: 'PermitSingle',
      domain: P2_DOMAIN,
      message: { details: { token: USDC, amount: MAX_UINT160, expiration: 1893456000, nonce: 0 }, spender: DRAINER, sigDeadline: '1700000000' },
    }
    expect(view(single).approval).toEqual({
      kind: 'permit2',
      spender: DRAINER,
      allowances: [{ token: USDC, amount: MAX_UINT160, unlimited: true, expiration: '1893456000' }],
      deadline: '1700000000',
    })
  })

  it('Permit2 PermitBatchTransferFrom: every token permitted, until deadline', () => {
    const batch = {
      types: {
        PermitBatchTransferFrom: [
          { name: 'permitted', type: 'TokenPermissions[]' },
          { name: 'spender', type: 'address' },
          { name: 'nonce', type: 'uint256' },
          { name: 'deadline', type: 'uint256' },
        ],
        TokenPermissions: [{ name: 'token', type: 'address' }, { name: 'amount', type: 'uint256' }],
      },
      primaryType: 'PermitBatchTransferFrom',
      domain: P2_DOMAIN,
      message: { permitted: [{ token: USDC, amount: '5' }, { token: DAI, amount: '7' }], spender: DRAINER, nonce: 1, deadline: 1800000000 },
    }
    expect(view(batch).approval).toEqual({
      kind: 'permit2',
      spender: DRAINER,
      allowances: [
        { token: USDC, amount: '5', unlimited: false },
        { token: DAI, amount: '7', unlimited: false },
      ],
      deadline: '1800000000',
    })
  })

  it('never reads a spender or amount the types do not declare (they are not signed)', () => {
    const login = {
      types: { Login: [{ name: 'user', type: 'string' }] },
      primaryType: 'Login',
      domain: { name: 'dApp', chainId: 1 },
      message: { user: 'alice', spender: DRAINER, value: ethers.MaxUint256.toString() },
    }
    expect(view(login).approval).toBeNull()
  })
})

describe('describeTypedData — the domain', () => {
  const note = (domain: Readonly<Record<string, unknown>>) => ({ types: { Note: [{ name: 'text', type: 'string' }] }, primaryType: 'Note', domain, message: { text: 'x' } })

  // Observation: ethers accepts ICAP for an address, and the view showed it as sent.
  it('shows the verifying contract as a 0x checksum address, whatever form it was sent in', () => {
    expect(view(note({ verifyingContract: 'XE13IRV0IUGXSX10RF2SY6TSTE576PN624O' })).verifyingContract).toBe(USDC)
  })

  // Observation: a domain bound by its salt, not its chainId, read as "valid on every network".
  it('shows the salt a domain is bound by', () => {
    const salt = `0x${(137).toString(16).padStart(64, '0')}`
    expect(view(note({ name: 'USDC.e', salt }))).toMatchObject({ chainId: null, salt })
    expect(view(note({ name: 'USDC' })).salt).toBeNull()
  })
})

// A Seaport order showed only its field tree. The usual
// phishing order lists the user's NFT for nothing (or pays only the
// attacker); nothing said so.
describe('what a marketplace order (Seaport) gives and gets', () => {
  const BAYC = '0xBC4CA0EdA7647A8aB7C2061c2E118A18a936f13D'
  const FEES = '0x0000a26b00c1F0DF003000390027140000fAa719'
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
  const DOMAIN = { name: 'Seaport', version: '1.6', chainId: 1, verifyingContract: '0x0000000000000068F116a894984e2DB1123eB395' }
  const item = (itemType: number, token: string, id: string, start: string, end = start) => ({
    itemType,
    token,
    identifierOrCriteria: id,
    startAmount: start,
    endAmount: end,
  })
  const pay = (recipient: string, itemType: number, token: string, id: string, start: string, end = start) => ({
    ...item(itemType, token, id, start, end),
    recipient,
  })
  const components = (offer: readonly unknown[], consideration: readonly unknown[], endTime = '1893456000') => ({
    offerer: OWNER.toLowerCase(),
    zone: ZERO,
    offer,
    consideration,
    orderType: 0,
    startTime: '1700000000',
    endTime,
    zoneHash: ZERO32,
    salt: '7',
    conduitKey: ZERO32,
    counter: '0',
  })
  const order = (message: unknown) => ({ types: TYPES, primaryType: 'OrderComponents', domain: DOMAIN, message })
  const NFT = item(2, BAYC.toLowerCase(), '1234', '1')

  it('a listing: the NFT given, what the offerer receives, the fee paid to others, until when', () => {
    const v = view(order(components([NFT], [pay(OWNER, 0, ZERO, '0', '975000000000000000'), pay(FEES, 0, ZERO, '0', '25000000000000000')])))
    const ETH = { symbol: 'ETH', decimals: 18, stablecoin: false, coingeckoId: 'ethereum' }
    expect(v.orders).toEqual([
      {
        offerer: OWNER,
        offer: [{ kind: 'erc721', token: BAYC, identifier: '1234', startAmount: '1', endAmount: '1', asset: null }],
        toOfferer: [{ kind: 'native', token: ZERO, identifier: '0', startAmount: '975000000000000000', endAmount: '975000000000000000', asset: ETH, recipient: OWNER }],
        toOthers: [{ kind: 'native', token: ZERO, identifier: '0', startAmount: '25000000000000000', endAmount: '25000000000000000', asset: ETH, recipient: FEES }],
        endTime: '1893456000',
      },
    ])
    // Amounts were in base units, the chain's coin included.
    expect(v.orderLines).toEqual([
      `A marketplace order from ${OWNER}:`,
      `You give NFT #1234 of ${BAYC}`,
      'You receive 0.975 ETH',
      `It pays ${FEES} 0.025 ETH`,
      'It can be filled until 2030-01-01 00:00 UTC.',
    ])
  })

  it.each([
    ['pays only someone else', [pay(DRAINER, 0, ZERO, '0', '1')]],
    ['pays the offerer zero', [pay(OWNER, 1, USDC, '0', '0')]],
    ['pays nothing at all', []],
  ])('a listing that %s: DANGER, the offerer receives nothing', (_label, consideration) => {
    const lines = view(order(components([NFT], consideration))).orderLines
    expect(lines).toContain('DANGER: you receive NOTHING for it — whoever fills this order takes what it gives.')
    expect(lines.some((line) => line.startsWith('You receive'))).toBe(false)
  })

  it('a bulk order: every order in its tree, at any depth, the empty ones that pad it left out', () => {
    const padding = components([], [], '0')
    const bulk = {
      types: { BulkOrder: [{ name: 'tree', type: 'OrderComponents[2][2]' }], ...TYPES },
      primaryType: 'BulkOrder',
      domain: DOMAIN,
      message: { tree: [[components([NFT], [pay(DRAINER, 0, ZERO, '0', '1')]), padding], [padding, padding]] },
    }
    const v = view(bulk)
    expect(v.orders).toHaveLength(4)
    expect(v.orderLines).toEqual([
      `A marketplace order from ${OWNER}:`,
      `You give NFT #1234 of ${BAYC}`,
      'DANGER: you receive NOTHING for it — whoever fills this order takes what it gives.',
      `It pays ${DRAINER} 0.000000000000000001 ETH`,
      'It can be filled until 2030-01-01 00:00 UTC.',
    ])
  })

  // The size bounds leave real bulk orders whole — 8 filled orders, a tree of height 3.
  it('a bulk order of 8 filled orders reads within the size bounds, every order in it', () => {
    const listing = components([NFT], [pay(OWNER, 0, ZERO, '0', '1000000000000000000')])
    const bulk = {
      types: { BulkOrder: [{ name: 'tree', type: 'OrderComponents[2][2][2]' }], ...TYPES },
      primaryType: 'BulkOrder',
      domain: DOMAIN,
      message: { tree: [[[listing, listing], [listing, listing]], [[listing, listing], [listing, listing]]] },
    }
    expect(view(bulk).orders).toHaveLength(8)
  })

  // A 1-wei payment looked like a sale.
  describe('a listing that pays the offerer almost nothing, or what cannot be valued', () => {
    const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'
    const UNKNOWN = '0x1111111111111111111111111111111111111111'
    const DUST = 'DANGER: you receive almost nothing for it (under $1) — whoever fills this order takes what it gives for that.'
    const CANNOT_VALUE = 'Vexo cannot tell what you receive for it is worth (an NFT, a token it does not know, or a coin it has no price for): check it before you sign.'
    const PEPE = '0x6982508145454Ce325dDbE47a25d4ec3d2311933'
    const linesFor = (consideration: readonly unknown[]) => view(order(components([NFT], consideration))).orderLines

    it.each([
      ['1 wei of ETH', [pay(OWNER, 0, ZERO, '0', '1')], 'You receive 0.000000000000000001 ETH'],
      ['0.0003 ETH (90 cents)', [pay(OWNER, 0, ZERO, '0', '300000000000000')], 'You receive 0.0003 ETH'],
      // A falling price is filled at its end — judged by the smaller amount.
      ['10 ETH falling to 0', [pay(OWNER, 0, ZERO, '0', '10000000000000000000', '0')], 'You receive 10 to 0 ETH'],
      ['10 ETH falling to 1 wei', [pay(OWNER, 0, ZERO, '0', '10000000000000000000', '1')], 'You receive 10 to 0.000000000000000001 ETH'],
      ['0.5 USDT, a stablecoin', [pay(OWNER, 1, USDT_ETH, '0', '500000')], `You receive 0.5 USDT (${USDT_ETH})`],
      ['1 wei of WETH', [pay(OWNER, 1, WETH, '0', '1')], `You receive 0.000000000000000001 WETH (${WETH})`],
    ])('DANGER for %s', (_label, consideration, received) => {
      const lines = linesFor(consideration)
      expect(lines).toContain(received)
      expect(lines).toContain(DUST)
    })

    it.each([
      ['a token Vexo does not know', [pay(OWNER, 1, UNKNOWN, '0', '1000000000000000000000')], `You receive 1,000,000,000,000,000,000,000 base units of ${UNKNOWN}, a token Vexo does not know`],
      ['only an NFT', [pay(OWNER, 2, UNKNOWN, '1', '1')], `You receive NFT #1 of ${UNKNOWN}`],
      ['a known token it has no price for', [pay(OWNER, 1, PEPE, '0', '1000000000000000000')], `You receive 1 PEPE (${PEPE})`],
      // Dust and something that cannot be valued — not "only tokens Vexo does not know".
      ['dust alongside a token Vexo does not know', [pay(OWNER, 0, ZERO, '0', '1'), pay(OWNER, 1, UNKNOWN, '0', '5')], `You receive 5 base units of ${UNKNOWN}, a token Vexo does not know`],
    ])('says what you receive cannot be valued, for %s', (_label, consideration, received) => {
      const lines = linesFor(consideration)
      expect(lines).toContain(received)
      expect(lines).toContain(CANNOT_VALUE)
      expect(lines.some((line) => line.startsWith('DANGER'))).toBe(false)
    })

    // A token's testnet address on mainnet is no token: the registry is asked for the request's own chain.
    it("reads a token only at its address on the request's chain: a testnet address on mainnet is unknown", () => {
      const sepoliaUsdc = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238'
      const lines = linesFor([pay(OWNER, 1, sepoliaUsdc, '0', '100000000000')])
      expect(lines).toContain(`You receive 100,000,000,000 base units of ${ethers.getAddress(sepoliaUsdc)}, a token Vexo does not know`)
      expect(lines).toContain(CANNOT_VALUE)
    })

    it.each([
      ['0.001 ETH ($3)', [pay(OWNER, 0, ZERO, '0', '1000000000000000')]],
      ['1 USDT', [pay(OWNER, 1, USDT_ETH, '0', '1000000')]],
      ['dust alongside a real payment', [pay(OWNER, 0, ZERO, '0', '1'), pay(OWNER, 1, USDT_ETH, '0', '250000000')]],
      ['an English auction from 1 to 2 ETH', [pay(OWNER, 0, ZERO, '0', '1000000000000000000', '2000000000000000000')]],
      ['an NFT alongside 1 ETH', [pay(OWNER, 2, BAYC, '99', '1'), pay(OWNER, 0, ZERO, '0', '1000000000000000000')]],
    ])('no warning for %s', (_label, consideration) => {
      const lines = linesFor(consideration)
      expect(lines.some((line) => line.startsWith('DANGER') || line === CANNOT_VALUE)).toBe(false)
    })

    // Zero needs no price; a rising price is filled at its start; the total counts.
    const bare = (consideration: readonly unknown[], chainId = 1) => describeTypedData({ ...order(components([NFT], consideration)), domain: { ...DOMAIN, chainId } }, chainId, {})
    const linesBare = (consideration: readonly unknown[], chainId = 1) => {
      const r = bare(consideration, chainId)
      return r.ok ? r.value.orderLines : []
    }

    it('DANGER for an auction to 0 even before the coin has a price', () => {
      expect(linesBare([pay(OWNER, 0, ZERO, '0', '10000000000000000000', '0')])).toContain(DUST)
    })

    // Zero needs no price, whichever end it is at, whatever the asset.
    it('DANGER for a price rising from 0, and for a token Vexo does not know falling to 0, before any price', () => {
      expect(linesBare([pay(OWNER, 0, ZERO, '0', '0', '10000000000000000000')])).toContain(DUST)
      expect(linesBare([pay(OWNER, 1, UNKNOWN, '0', '1000000000000000000000', '0')])).toContain(DUST)
    })

    it('DANGER for a price rising from 0: the filler fills it at its start', () => {
      expect(linesFor([pay(OWNER, 0, ZERO, '0', '0', '10000000000000000000')])).toContain(DUST)
    })

    it('counts what all the payments add up to', () => {
      expect(linesFor([pay(OWNER, 1, USDT_ETH, '0', '500000'), pay(OWNER, 1, USDT_ETH, '0', '600000')]).some((line) => line.startsWith('DANGER'))).toBe(false)
      expect(linesFor([pay(OWNER, 1, USDT_ETH, '0', '400000'), pay(OWNER, 1, USDT_ETH, '0', '500000')])).toContain(DUST)
    })

    it('values a stablecoin at $1 when it has no price', () => {
      const lines = linesBare([pay(OWNER, 1, USDT_ETH, '0', '5000000')])
      expect(lines).toContain(`You receive 5 USDT (${USDT_ETH})`)
      expect(lines.some((line) => line.startsWith('DANGER') || line === CANNOT_VALUE)).toBe(false)
    })

    // On a testnet, a token is only at its testnet address.
    it("reads a mainnet address on a testnet as no token: one with a testnet address, and one without", () => {
      for (const address of [USDT_ETH, PEPE]) {
        const r = describeTypedData({ ...order(components([NFT], [pay(OWNER, 1, address, '0', '100000000')])), domain: { ...DOMAIN, chainId: 11155111 } }, 11155111, PRICES)
        expect(r.ok && r.value.orderLines).toContain(`You receive 100,000,000 base units of ${address}, a token Vexo does not know`)
      }
    })

    // A known token on a testnet, at its testnet address.
    it('reads a token at its testnet address on its testnet: Sepolia USDC is USDC', () => {
      const SEPOLIA_USDC = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238'
      const lines = linesBare([pay(OWNER, 1, SEPOLIA_USDC, '0', '25000000')], 11155111)
      expect(lines).toContain(`You receive 25 USDC (${SEPOLIA_USDC})`)
      expect(lines.some((line) => line.startsWith('DANGER') || line === CANNOT_VALUE)).toBe(false)
    })

    // The screens render typedDataWarnings — worded with the prices given.
    it('warns with the prices given: a priced listing says nothing more than what it trades', () => {
      const r = describeTypedData(order(components([NFT], [pay(OWNER, 0, ZERO, '0', '975000000000000000')])), 1, PRICES)
      expect(r.ok && r.value.orderLines).toEqual([
        `A marketplace order from ${OWNER}:`,
        `You give NFT #1234 of ${BAYC}`,
        'You receive 0.975 ETH',
        'It can be filled until 2030-01-01 00:00 UTC.',
      ])
    })

    // The request's chain names the coin — Polygon pays in POL, valued at its price.
    it("words and values a payment in the request chain's own coin", () => {
      const polygon = view({ ...order(components([NFT], [pay(OWNER, 0, ZERO, '0', '2000000000000000000')])), domain: { ...DOMAIN, chainId: 137 } }, 137)
      expect(polygon.orderLines).toContain('You receive 2 POL')
      expect(polygon.orderLines).toContain(DUST) // 2 POL at $0.25
    })

    it("words amounts in the units of the request's chain, its testnet included", () => {
      const sepolia = view({ ...order(components([NFT], [pay(OWNER, 0, ZERO, '0', '5000000000000000000')])), domain: { ...DOMAIN, chainId: 11155111 } }, 11155111)
      expect(sepolia.orderLines).toContain('You receive 5 ETH')
    })
  })

  it('is among the warnings the approval screens show', () => {
    expect(view(order(components([NFT], []))).orderLines).toContain(
      'DANGER: you receive NOTHING for it — whoever fills this order takes what it gives.',
    )
  })

  it('no order: anything else, or an order with an item it cannot read (the field tree still shows)', () => {
    expect(view(permit(PERMIT_MESSAGE)).orders).toEqual([])
    const unknownItem = view(order(components([item(9, BAYC, '1', '1')], [pay(OWNER, 0, ZERO, '0', '1')])))
    expect(unknownItem.orders).toEqual([])
    expect(unknownItem.messageText).toContain('offer: 1 item')
    // A payment that names no recipient: who is paid is unknown, so the order is not summarised.
    const noRecipient = view({ ...order(components([NFT], [item(0, ZERO, '0', '1')])), types: { ...TYPES, ConsiderationItem: ITEM } })
    expect(noRecipient.orders).toEqual([])
  })

  describe('orderLines', () => {
    const base: TypedDataOrder = { offerer: OWNER, offer: [], toOfferer: [], toOthers: [], endTime: '1893456000' }
    const USDC_ASSET = { symbol: 'USDC', decimals: 6, stablecoin: true, coingeckoId: 'usd-coin' }
    const one = (kind: TypedDataOrder['offer'][number]['kind'], identifier: string, start: string, end = start) => ({
      ...base,
      offer: [{ kind, token: BAYC, identifier, startAmount: start, endAmount: end, asset: null }],
      toOfferer: [{ kind: 'erc20' as const, token: USDC, identifier: '0', startAmount: '5000000', endAmount: '5000000', asset: USDC_ASSET, recipient: OWNER }],
    })

    it.each([
      ['erc20', '0', '10', '10', `You give 10 base units of ${BAYC}, a token Vexo does not know`],
      ['native', '0', '10', '4', 'You give 10 to 4 base units of the native coin'],
      // An auction from zero still gives something.
      ['erc1155', '7', '0', '3', `You give 0 to 3 of token #7 of ${BAYC}`],
      ['erc1155', '7', '3', '3', `You give 3 of token #7 of ${BAYC}`],
      ['erc721_criteria', '0', '1', '1', `You give an NFT of ${BAYC} that the filler picks`],
      ['erc721_criteria', '99', '1', '1', `You give an NFT of ${BAYC} that the filler picks from a list`],
      ['erc1155_criteria', '0', '2', '2', `You give 2 of a token of ${BAYC} that the filler picks`],
    ] as const)('words a %s item (id %s, %s to %s)', (kind, id, start, end, text) => {
      expect(orderLines(REGISTRY, one(kind, id, start, end), {})[1]).toBe(text)
    })

    it('says when it never ends; an end before now is still a date', () => {
      expect(orderLines(REGISTRY, { ...one('erc721', '1', '1'), endTime: ethers.MaxUint256.toString() }, {}).at(-1)).toBe('It can be filled at any time: it never ends.')
      expect(orderLines(REGISTRY, { ...one('erc721', '1', '1'), endTime: '0' }, {}).at(-1)).toBe('It can be filled until 1970-01-01 00:00 UTC.')
    })

    it('says what the offerer receives for it: fairly, nothing, dust, or what cannot be valued', () => {
      const fair = one('erc721', '1', '1')
      expect(orderReceipt(fair, {})).toBe('fair')
      expect(orderReceipt({ ...fair, toOfferer: [] }, {})).toBe('nothing')
      expect(orderReceipt({ ...fair, toOfferer: [{ kind: 'erc20' as const, token: USDC, identifier: '0', startAmount: '500000', endAmount: '500000', asset: USDC_ASSET, recipient: OWNER }] }, {})).toBe('dust')
      expect(orderReceipt({ ...fair, toOfferer: [{ kind: 'erc721' as const, token: BAYC, identifier: '9', startAmount: '1', endAmount: '1', asset: null, recipient: OWNER }] }, {})).toBe('unvalued')
      expect(orderReceipt(base, {})).toBeNull()
    })

    it('leaves out what moves nothing', () => {
      expect(orderLines(REGISTRY, base, {})).toEqual([])
      const withZeroFee = { ...one('erc721', '1', '1'), toOthers: [{ kind: 'native' as const, token: ZERO, identifier: '0', startAmount: '0', endAmount: '0', asset: null, recipient: FEES }] }
      expect(orderLines(REGISTRY, withZeroFee, {}).some((line) => line.includes(FEES))).toBe(false)
    })
  })
})

describe('EIP-3009 authorizations and permit types', () => {
  const auth = (primaryType: string) => ({
    types: {
      [primaryType]: [
        { name: 'from', type: 'address' },
        { name: 'to', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'validAfter', type: 'uint256' },
        { name: 'validBefore', type: 'uint256' },
        { name: 'nonce', type: 'bytes32' },
      ],
    },
    primaryType,
    domain: { name: 'USD Coin', version: '2', chainId: 1, verifyingContract: USDC },
    message: { from: OWNER, to: DRAINER, value: '5000000000', validAfter: '0', validBefore: '1893456000', nonce: `0x${'00'.repeat(32)}` },
  })

  it('reads TransferWithAuthorization and ReceiveWithAuthorization', () => {
    for (const type of ['TransferWithAuthorization', 'ReceiveWithAuthorization']) {
      expect(view(auth(type)).authorization).toEqual({ token: USDC, from: OWNER, to: DRAINER, value: '5000000000', validAfter: '0', validBefore: '1893456000' })
    }
    expect(view(permit(PERMIT_MESSAGE)).authorization).toBeNull()
  })

  it('reads none when a field is missing', () => {
    const missing = { ...auth('TransferWithAuthorization'), types: { TransferWithAuthorization: [{ name: 'from', type: 'address' }] }, message: { from: OWNER } }
    expect(view(missing).authorization).toBeNull()
  })

  it('exports the permit and authorization type names', () => {
    expect(PERMIT_TYPES.has('PermitSingle')).toBe(true)
    expect(AUTHORIZATION_TYPES.has('TransferWithAuthorization')).toBe(true)
  })
})
