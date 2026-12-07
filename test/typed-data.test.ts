/**
 * The one reading of an EIP-712 request, shared by the approval screens and
 * the signer.
 *
 * Bugs pinned:
 *  - The signer hashed with ethers' inferred root type and ignored the
 *    declared primaryType: a request said "Login" and was signed as a Permit.
 *  - The signer read the request as untyped JSON, apart from the view.
 *  - `domain.chainId` was never compared with the request's chain: a testnet
 *    wallet signed a mainnet Permit.
 */

import { describe, it, expect } from 'vitest'
import { ethers } from 'ethers'
import { MAX_MESSAGE_VALUES, MAX_REQUEST_TEXT, MAX_REQUEST_VALUES, MAX_STRUCT_TYPES, MAX_TYPE_DEPTH, MAX_TYPE_PATHS, MAX_TYPES_TEXT, readTypedData } from '../src/typed-data.js'
import { describeTypedData } from '../src/typed-data-view.js'
import { REGISTRY } from './fixtures/registry.js'

const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'
const PERMIT_FIELDS = [
  { name: 'owner', type: 'address' },
  { name: 'spender', type: 'address' },
  { name: 'value', type: 'uint256' },
  { name: 'nonce', type: 'uint256' },
  { name: 'deadline', type: 'uint256' },
]
const DOMAIN = { name: 'USD Coin', version: '2', chainId: 1, verifyingContract: USDC }
const MESSAGE = {
  owner: '0x9858EfFD232B4033E47d90003D41EC34EcaEda94',
  spender: '0x000000000000000000000000000000000000dEaD',
  value: ethers.MaxUint256.toString(),
  nonce: '0',
  deadline: '1893456000',
}
const PERMIT = {
  types: {
    EIP712Domain: [
      { name: 'name', type: 'string' },
      { name: 'version', type: 'string' },
      { name: 'chainId', type: 'uint256' },
      { name: 'verifyingContract', type: 'address' },
    ],
    Permit: PERMIT_FIELDS,
  },
  primaryType: 'Permit',
  domain: DOMAIN,
  message: MESSAGE,
}
const PERMIT_DIGEST = ethers.TypedDataEncoder.hash(DOMAIN, { Permit: PERMIT_FIELDS }, MESSAGE)

describe('readTypedData', () => {
  it('reads a Permit, from the JSON string or the object, with the digest ethers computes for it', () => {
    for (const raw of [JSON.stringify(PERMIT), PERMIT]) {
      const r = readTypedData(raw, 1)
      expect(r.ok).toBe(true)
      if (!r.ok) return
      expect(r.value.primaryType).toBe('Permit')
      expect(r.value.types).toEqual({ Permit: PERMIT_FIELDS })
      expect(r.value.digest).toBe(PERMIT_DIGEST)
    }
  })

  it('signs the declared primary type over the types it reaches, not a root ethers would infer', () => {
    const login = [{ name: 'user', type: 'string' }]
    const both = { ...PERMIT, types: { ...PERMIT.types, Login: login }, primaryType: 'Login', message: { user: 'alice', ...MESSAGE } }
    const r = readTypedData(both, 1)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.value.primaryType).toBe('Login')
    expect(r.value.types).toEqual({ Login: login })
    expect(r.value.digest).toBe(ethers.TypedDataEncoder.hash(DOMAIN, { Login: login }, { user: 'alice' }))
    expect(r.value.digest).not.toBe(PERMIT_DIGEST)
  })

  it('keeps the nested types the primary type reaches, arrays included', () => {
    const types = {
      PermitBatch: [{ name: 'details', type: 'PermitDetails[]' }, { name: 'spender', type: 'address' }],
      PermitDetails: [{ name: 'token', type: 'address' }, { name: 'amount', type: 'uint160' }],
      Unused: [{ name: 'x', type: 'uint256' }],
    }
    const message = { details: [{ token: USDC, amount: '1' }], spender: MESSAGE.spender }
    const r = readTypedData({ types, primaryType: 'PermitBatch', domain: { name: 'Permit2', chainId: 1 }, message }, 1)
    expect(r.ok && Object.keys(r.value.types).sort()).toEqual(['PermitBatch', 'PermitDetails'])
  })

  it.each([
    ['a primary type the types do not declare', { ...PERMIT, primaryType: 'Login' }, 'Login'],
    ['EIP712Domain as the primary type', { ...PERMIT, primaryType: 'EIP712Domain' }, 'EIP712Domain'],
  ])('refuses %s', (_label, raw, primaryType) => {
    expect(readTypedData(raw, 1)).toEqual({ ok: false, error: { kind: 'unknown_primary_type', primaryType } })
  })

  it("refuses a domain chainId other than the request's chain — a testnet wallet signing a mainnet Permit", () => {
    expect(readTypedData(PERMIT, 11155111)).toEqual({
      ok: false,
      error: { kind: 'chain_mismatch', domainChainId: '1', requestChainId: 11155111 },
    })
  })

  it('reads a chainId sent as hex or decimal text; a domain without one binds no chain', () => {
    expect(readTypedData({ ...PERMIT, domain: { ...DOMAIN, chainId: '0x1' } }, 1).ok).toBe(true)
    expect(readTypedData({ ...PERMIT, domain: { ...DOMAIN, chainId: '137' } }, 137).ok).toBe(true)
    const { chainId: _chainId, ...unbound } = DOMAIN
    expect(readTypedData({ ...PERMIT, domain: unbound }, 56).ok).toBe(true)
  })

  it.each([
    ['text that is not JSON', 'not json'],
    ['an array', [PERMIT]],
    ['no types', { ...PERMIT, types: undefined }],
    ['no message', { ...PERMIT, message: undefined }],
    ['no primary type', { ...PERMIT, primaryType: '' }],
    ['a domain key EIP-712 does not define', { ...PERMIT, domain: { ...DOMAIN, junk: 1 } }],
    ['a chainId that is not a number', { ...PERMIT, domain: { ...DOMAIN, chainId: 'mainnet' } }],
    ['a field without a type', { ...PERMIT, types: { Permit: [{ name: 'owner' }] } }],
  ])('refuses %s as unparsable', (_label, raw) => {
    expect(readTypedData(raw, 1)).toEqual({ ok: false, error: { kind: 'unparsable' } })
  })

  it.each([
    ['a missing signed field', { ...PERMIT, message: { ...MESSAGE, value: undefined } }],
    ['a value out of range', { ...PERMIT, message: { ...MESSAGE, value: '-1' } }],
    ['an unknown width', { ...PERMIT, types: { Permit: [{ name: 'value', type: 'uint7' }] }, message: { value: 1 } }],
    ['a type cycle', { ...PERMIT, types: { A: [{ name: 'b', type: 'B' }], B: [{ name: 'a', type: 'A' }] }, primaryType: 'A', message: {} }],
  ])('refuses %s as not encodable', (_label, raw) => {
    const r = readTypedData(raw, 1)
    expect(r.ok ? null : r.error.kind).toBe('not_encodable')
  })
})

// Ethers reads a struct's fields as properties of whatever it is
// given, inherited ones included, while the view shows what the message holds — an array's `length`, a string's
// `includes`, `Object.prototype.toString` for a missing `bool toString` were signed but shown as nothing or false.
describe('readTypedData — a message whose shape differs from its types', () => {
  const TYPES = {
    Order: [{ name: 'inner', type: 'Inner' }, { name: 'items', type: 'Inner[]' }],
    Inner: [{ name: 'length', type: 'uint256' }, { name: 'includes', type: 'bool' }],
  }
  const DOMAIN_1 = { name: 'Shop', chainId: 1 }
  const order = (message: unknown, types: unknown = TYPES, primaryType = 'Order') => readTypedData({ types, primaryType, domain: DOMAIN_1, message }, 1)
  const refusal = (r: ReturnType<typeof readTypedData>) => (r.ok ? null : r.error)
  const INNER = { length: '7', includes: false }

  it('reads a message whose structs are objects and whose lists are arrays', () => {
    expect(order({ inner: INNER, items: [INNER] }).ok).toBe(true)
  })

  it.each([
    ['a struct sent as an array', { inner: [1, 2, 3], items: [] }, 'Order.inner is not a Inner'],
    ['a struct sent as text', { inner: 'abcdefg', items: [] }, 'Order.inner is not a Inner'],
    ['a struct inside a list sent as an array', { inner: INNER, items: [[1]] }, 'Order.items[0] is not a Inner'],
    ['a list sent as text', { inner: INNER, items: 'abc' }, 'Order.items is not a list'],
    ['a list sent as an object', { inner: INNER, items: { length: 1, 0: INNER } }, 'Order.items is not a list'],
    ['a field missing from a struct', { inner: { length: '7' }, items: [] }, 'Order.inner.includes is missing'],
  ])('refuses %s, naming where', (_label, message, where) => {
    expect(refusal(order(message))).toEqual({ kind: 'not_encodable', message: where })
  })

  it("refuses a field the message does not hold even when an inherited property has its name (a missing 'bool toString' signed true)", () => {
    const types = { Login: [{ name: 'toString', type: 'bool' }, { name: 'user', type: 'string' }] }
    expect(refusal(order({ user: 'alice' }, types, 'Login'))).toEqual({ kind: 'not_encodable', message: 'Login.toString is missing' })
  })

  // Fixed-size lists too (Seaport's bulk orders are OrderComponents[2][2]…).
  it('checks the structs inside a fixed-size list', () => {
    const types = { Order: [{ name: 'items', type: 'Inner[2]' }], Inner: TYPES.Inner }
    expect(refusal(order({ items: [[1, 2, 3], INNER] }, types))).toEqual({ kind: 'not_encodable', message: 'Order.items[0] is not a Inner' })
  })
})

// The shape check read types through the prototype and recursed before ethers had refused
// unknown or circular types — a 66-byte request threw, and the throw took down the approval screen.
describe('readTypedData — never throws on what a dApp sends', () => {
  const read = (raw: unknown) => {
    try {
      const r = readTypedData(raw, 1)
      return r.ok ? 'ok' : r.error.kind
    } catch (e) {
      return `threw: ${e instanceof Error ? e.message : String(e)}`
    }
  }

  it.each([
    ['a primary type named toString', { types: {}, primaryType: 'toString', domain: {}, message: {} }, 'unknown_primary_type'],
    ['a primary type named constructor', { types: {}, primaryType: 'constructor', domain: {}, message: {} }, 'unknown_primary_type'],
    ['the same, as JSON text', JSON.stringify({ types: {}, primaryType: 'toString', domain: {}, message: {} }), 'unknown_primary_type'],
    ['a field typed toString', { types: { Mail: [{ name: 'x', type: 'toString' }] }, primaryType: 'Mail', domain: {}, message: { x: {} } }, 'not_encodable'],
    ['a field typed constructor', { types: { Mail: [{ name: 'x', type: 'constructor' }] }, primaryType: 'Mail', domain: {}, message: { x: {} } }, 'not_encodable'],
    ['a field typed __proto__', { types: { Mail: [{ name: 'x', type: '__proto__' }] }, primaryType: 'Mail', domain: {}, message: { x: {} } }, 'not_encodable'],
    ['a field typed toString[]', { types: { Mail: [{ name: 'x', type: 'toString[]' }] }, primaryType: 'Mail', domain: {}, message: { x: [{}] } }, 'not_encodable'],
  ])('refuses %s, without throwing', (_label, raw, kind) => {
    expect(read(raw)).toBe(kind)
  })

  it('reads a struct the dApp declares under a name Object has (constructor), with the digest ethers computes', () => {
    const types = { Mail: [{ name: 'x', type: 'constructor' }], constructor: [{ name: 'a', type: 'uint256' }] }
    const message = { x: { a: '1' } }
    const r = readTypedData({ types, primaryType: 'Mail', domain: { chainId: 1 }, message }, 1)
    expect(r.ok && r.value.digest).toBe(ethers.TypedDataEncoder.hash({ chainId: 1 }, types, message))
  })

  // Ethers visits every path of the type graph (2^k for k diamonds), and the
  // view recurses once per level outside any guard — 3 KB froze the app 30 s, 11 KB overflowed the view's stack.
  describe('a type graph within MAX_TYPE_DEPTH and MAX_TYPE_PATHS', () => {
    const nested = (dimensions: number): unknown => {
      let value: unknown = '1'
      for (let i = 0; i < dimensions; i++) value = [value]
      return value
    }
    const listOf = (dimensions: number) => ({
      types: { Box: [{ name: 'x', type: `uint256${'[]'.repeat(dimensions)}` }] },
      primaryType: 'Box',
      domain: {},
      message: { x: nested(dimensions) },
    })

    it('reads a list nested exactly 48 levels; refuses one more, naming the bound', () => {
      expect(MAX_TYPE_DEPTH).toBe(48)
      expect(read(listOf(48))).toBe('ok')
      const r = readTypedData(listOf(49), 1)
      expect(r.ok ? null : r.error).toEqual({ kind: 'not_encodable', message: 'the types nest deeper than 48 levels' })
    })

    // The edge for structs, not only for lists.
    it('reads a chain of 48 struct levels; refuses 49', () => {
      const chain = (levels: number) => {
        const types: Record<string, { name: string; type: string }[]> = {}
        for (let i = 0; i < levels; i++) types[`S${i}`] = [{ name: 'n', type: `S${i + 1}` }]
        types[`S${levels}`] = [{ name: 'v', type: 'uint256' }]
        let message: Record<string, unknown> = { v: '1' }
        for (let i = levels - 1; i >= 0; i--) message = { n: message }
        return { types, primaryType: 'S0', domain: {}, message }
      }
      expect(readTypedData(chain(48), 1).ok).toBe(true)
      const r = readTypedData(chain(49), 1)
      expect(r.ok ? null : r.error).toEqual({ kind: 'not_encodable', message: 'the types nest deeper than 48 levels' })
    })

    it('refuses a chain of 50 structs', () => {
      const types: Record<string, { name: string; type: string }[]> = {}
      for (let i = 0; i < 50; i++) types[`S${i}`] = [{ name: 'next', type: `S${i + 1}` }]
      types['S50'] = [{ name: 'v', type: 'uint256' }]
      let message: Record<string, unknown> = { v: '1' }
      for (let i = 49; i >= 0; i--) message = { next: message }
      const r = readTypedData({ types, primaryType: 'S0', domain: {}, message }, 1)
      expect(r.ok ? null : r.error).toEqual({ kind: 'not_encodable', message: 'the types nest deeper than 48 levels' })
    })

    // Root.a reaches Leaf at once, where it is measured (10 levels below it); Root.b reaches it again 40 structs down.
    it.each([
      ['lists', { Leaf: [{ name: 'v', type: `uint256${'[]'.repeat(10)}` }] }],
      [
        'structs',
        Object.fromEntries([
          ['Leaf', [{ name: 'n', type: 'L1' }]],
          ...Array.from({ length: 9 }, (_, i) => [`L${i + 1}`, [{ name: 'n', type: i === 8 ? 'uint256' : `L${i + 2}` }]]),
        ]),
      ],
    ])('bounds a type reached again deeper than where it was first measured (its height in %s)', (_label, leaf) => {
      const types: Record<string, unknown> = { Root: [{ name: 'a', type: 'Leaf' }, { name: 'b', type: 'C0' }], ...leaf }
      for (let i = 0; i < 40; i++) types[`C${i}`] = [{ name: 'n', type: i === 39 ? 'Leaf' : `C${i + 1}` }]
      const r = readTypedData({ types, primaryType: 'Root', domain: {}, message: {} }, 1)
      expect(r.ok ? null : r.error).toEqual({ kind: 'not_encodable', message: 'the types nest deeper than 48 levels' })
    })

    it('stops a cycle at the bound — not at the end of the stack', () => {
      // The recursive field first: nothing but the bound checked before descending stops it.
      const types = { Node: [{ name: 'next', type: 'Node' }, { name: 'v', type: 'uint256' }] }
      const r = readTypedData({ types, primaryType: 'Node', domain: {}, message: { v: '1' } }, 1)
      expect(r.ok ? null : r.error).toEqual({ kind: 'not_encodable', message: 'the types nest deeper than 48 levels' })
    })

    it('refuses a ladder of 16 diamonds (2^16 struct paths) at once', () => {
      const types: Record<string, { name: string; type: string }[]> = {}
      for (let k = 0; k < 16; k++) {
        types[`D${k}`] = [{ name: 'a', type: `L${k}` }, { name: 'b', type: `R${k}` }]
        types[`L${k}`] = [{ name: 'n', type: `D${k + 1}` }]
        types[`R${k}`] = [{ name: 'n', type: `D${k + 1}` }]
      }
      types['D16'] = [{ name: 'v', type: 'uint256' }]
      const started = Date.now()
      const r = readTypedData({ types, primaryType: 'D0', domain: {}, message: {} }, 1)
      expect(Date.now() - started).toBeLessThan(1000)
      expect(r.ok ? null : r.error).toEqual({ kind: 'not_encodable', message: `the types reach more than ${MAX_TYPE_PATHS} struct paths` })
    })

    // Exactly MAX_TYPE_PATHS within the size bounds — D0 holds 9 × D1, each
    // D1 10 × D2, each D2 10 × D3, each D3 10 × Leaf: 1 + 9 × 1 111 = 10 000 paths, in about 1.5 KB.
    it('reads types reaching exactly 10 000 struct paths; refuses 10 001', () => {
      const fan = (count: number, type: string) => Array.from({ length: count }, (_, i) => ({ name: `f${i}`, type }))
      const types = (rootFan: { name: string; type: string }[]) => ({ D0: rootFan, D1: fan(10, 'D2'), D2: fan(10, 'D3'), D3: fan(10, 'Leaf'), Leaf: [{ name: 'v', type: 'uint8' }] })
      const paths10000 = readTypedData({ types: types(fan(9, 'D1')), primaryType: 'D0', domain: {}, message: {} }, 1)
      expect(paths10000.ok ? null : paths10000.error).toEqual({ kind: 'not_encodable', message: 'D0.f0 is missing' }) // past the bound
      const paths10001 = readTypedData({ types: types([...fan(9, 'D1'), { name: 'g', type: 'Leaf' }]), primaryType: 'D0', domain: {}, message: {} }, 1)
      expect(paths10001.ok ? null : paths10001.error).toEqual({ kind: 'not_encodable', message: 'the types reach more than 10000 struct paths' })
    })

    // A type reached again deeper is bounded with its struct-list dimensions too.
    it('bounds a type reached again deeper, its lists of structs included', () => {
      const types: Record<string, unknown> = {
        Root: [{ name: 'a', type: 'Leaf' }, { name: 'b', type: 'C0' }],
        Leaf: [{ name: 'n', type: `X${'[]'.repeat(20)}` }],
        X: [{ name: 'v', type: 'uint256' }],
      }
      for (let i = 0; i < 40; i++) types[`C${i}`] = [{ name: 'n', type: i === 39 ? 'Leaf' : `C${i + 1}` }]
      const r = readTypedData({ types, primaryType: 'Root', domain: {}, message: {} }, 1)
      expect(r.ok ? null : r.error).toEqual({ kind: 'not_encodable', message: 'the types nest deeper than 48 levels' })
    })

    it('words a request past the bound as unreadable, and never throws', () => {
      const r = describeTypedData(REGISTRY, listOf(3000), 1, {})
      expect(r.ok ? null : r.error.kind).toBe('not_encodable')
    })
  })

  // Ethers' cost grows with struct types × their size, and every value is
  // hashed and rendered before the view's length limit — 172 KB blocked the sheet 6 s, 248 KB for 15–20 s.
  describe('a request within MAX_STRUCT_TYPES, MAX_TYPES_TEXT and MAX_MESSAGE_VALUES', () => {
    const outcome = (raw: unknown): string => {
      const r = readTypedData(raw, 1)
      return r.ok ? 'ok' : 'message' in r.error ? r.error.message : r.error.kind
    }
    /** A primary type with `leaves` fields, each of its own one-field struct: leaves + 1 struct types. */
    const star = (leaves: number) => ({
      types: {
        P: Array.from({ length: leaves }, (_, i) => ({ name: `f${i}`, type: `L${i}` })),
        ...Object.fromEntries(Array.from({ length: leaves }, (_, i) => [`L${i}`, [{ name: 'v', type: 'uint8' }]])),
      },
      primaryType: 'P',
      domain: {},
      message: {},
    })
    const list = (items: number) => ({ types: { P: [{ name: 'x', type: 'uint256[]' }] }, primaryType: 'P', domain: {}, message: { x: Array.from({ length: items }, () => '1') } })

    // The whole request, before it is parsed or walked: a 6.5 MB struct took seconds to parse and walk twice.
    it('reads a request of exactly 65 536 characters; refuses one more, unparsed', () => {
      expect(MAX_REQUEST_TEXT).toBe(65_536)
      const text = JSON.stringify(PERMIT)
      expect(outcome(text + ' '.repeat(65_536 - text.length))).toBe('ok')
      expect(outcome(text + ' '.repeat(65_537 - text.length))).toBe('the request is longer than 65536 characters')
    })

    it('reads a request of exactly 20 000 values; refuses one more', () => {
      expect(MAX_REQUEST_VALUES).toBe(20_000)
      /** Every value, as readTypedData counts them: objects, lists and leaves. */
      const count = (v: unknown): number =>
        1 + (Array.isArray(v) ? v.reduce<number>((n, x) => n + count(x), 0) : typeof v === 'object' && v !== null ? Object.values(v).reduce<number>((n, x) => n + count(x), 0) : 0)
      // An undeclared message key holding a list pads the request with one-character values (within 64 KB of text);
      // past the request's bound, the message's own (5 000) refuses it.
      const padded = (values: number) => ({ ...PERMIT, message: { ...MESSAGE, x: Array.from({ length: values - count(PERMIT) - 1 }, () => '1') } })
      expect(count(padded(20_000))).toBe(20_000)
      expect(outcome(padded(20_000))).toBe('the message holds more than 5000 values')
      expect(count(padded(20_001))).toBe(20_001)
      expect(outcome(padded(20_001))).toBe('the request holds more than 20000 values')
    })

    // The text bound held only for a request sent as text — as an object, one 10 MB
    // string took 2 s (V8) to 39 s (Hermes), and a 50 MB domain name was shown as approvable.
    it('bounds a request sent as an object by its characters (strings and keys) too: exactly 65 536 reads, one more is refused', () => {
      /** Characters of every string and key, as readTypedData counts them. */
      const chars = (v: unknown): number =>
        typeof v === 'string' ? v.length : Array.isArray(v) ? v.reduce<number>((n, x) => n + chars(x), 0) : typeof v === 'object' && v !== null ? Object.entries(v).reduce<number>((n, [k, x]) => n + k.length + chars(x), 0) : 0
      const padded = (total: number) => {
        const base = chars({ ...PERMIT, message: { ...MESSAGE, pad: '' } })
        return { ...PERMIT, message: { ...MESSAGE, pad: 'a'.repeat(total - base) } } // an undeclared key: not signed, counted
      }
      expect(chars(padded(65_536))).toBe(65_536)
      expect(outcome(padded(65_536))).toBe('ok')
      expect(outcome(padded(65_537))).toBe('the request is longer than 65536 characters')
    })

    it('refuses an object request holding a 10 MB string at once', () => {
      const raw = { types: { P: [{ name: 'v', type: 'string' }] }, primaryType: 'P', domain: { chainId: 1 }, message: { v: 'a'.repeat(10 * 1024 * 1024) } }
      const started = Date.now()
      expect(outcome(raw)).toBe('the request is longer than 65536 characters')
      expect(Date.now() - started).toBeLessThan(6_000)
    }, 30_000)

    // Without its memo the type walk spent the whole path budget again at every level —
    // this 16 KB graph, within every size bound, took 427 905 calls (22 s on V8, 170 s on Hermes).
    it('walks a 16 KB type graph within every size bound in a moment', () => {
      const fan = (count: number, type: string) => Array.from({ length: count }, () => ({ name: 'a', type }))
      const types: Record<string, { name: string; type: string }[]> = {
        P: [{ name: 'a', type: 'B' }],
        B: [{ name: 'x', type: 'L1' }, { name: 'y', type: 'B' }],
        L1: fan(21, 'L2'),
        L2: fan(21, 'L3'),
        L3: fan(21, 'W'),
        W: [{ name: 'a', type: 'bool' }],
      }
      types['W'] = fan(1 + Math.floor((16_384 - JSON.stringify(types).length) / 27), 'bool')
      const raw = JSON.stringify({ types, primaryType: 'P', domain: { chainId: 1 }, message: {} })
      expect(raw.length).toBeLessThan(17_000)
      const started = Date.now()
      expect(outcome(raw)).not.toBe('ok')
      expect(Date.now() - started).toBeLessThan(6_000)
    }, 120_000)

    // What waits to be walked counts too — 400 fields still waiting, then a list (or a
    // record) at the end, crossed the bound when only the list's own size was weighed.
    it.each([
      ['a list', (n: number) => ({ list: Array.from({ length: n }, () => '1') }), [{ name: 'list', type: 'uint8[]' }]],
      ['a record (undeclared, not signed)', (n: number) => ({ extra: Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, '1'])) }), []],
    ] as const)('bounds the message at exactly 5 000 values with 400 fields still waiting and %s last', (_label, last, lastField) => {
      const fields = Array.from({ length: 400 }, (_, i) => ({ name: `f${i}`, type: 'uint8' }))
      const request = (n: number) => ({
        types: { P: [...fields, ...lastField] },
        primaryType: 'P',
        domain: {},
        message: { ...Object.fromEntries(fields.map((f) => [f.name, '1'])), ...last(n) },
      })
      // The message, its 400 fields, the list (or record) and its n items.
      expect(outcome(request(5_000 - 402))).toBe('ok')
      expect(outcome(request(5_001 - 402))).toBe('the message holds more than 5000 values')
    })

    // WalletConnect's JSON reads large numbers as bigints; ethers' error on a 300 000-digit
    // one took 5.6 s (JSC).
    it('refuses a number no field can hold; reads the largest one a uint256 can', () => {
      const of = (value: unknown) => ({ types: { P: [{ name: 'v', type: 'uint256' }] }, primaryType: 'P', domain: {}, message: { v: value } })
      expect(outcome(of(2n ** 256n - 1n))).toBe('ok')
      expect(outcome(of(2n ** 256n))).toBe('the request holds a number larger than any field can')
      expect(outcome(of(-(2n ** 256n)))).toBe('the request holds a number larger than any field can')
    })

    it('reads 64 struct types; refuses 65', () => {
      expect(MAX_STRUCT_TYPES).toBe(64)
      expect(outcome(star(63))).toBe('P.f0 is missing') // past the size bound
      expect(outcome(star(64))).toBe('the types declare more than 64 structs')
    })

    it('reads types of exactly 16 384 characters; refuses one more', () => {
      expect(MAX_TYPES_TEXT).toBe(16_384)
      const named = (length: number) => ({ types: { P: [{ name: 'a'.repeat(length), type: 'uint8' }] }, primaryType: 'P', domain: {}, message: {} })
      const frame = JSON.stringify({ P: [{ name: '', type: 'uint8' }] }).length
      expect(outcome(named(16_384 - frame))).toBe(`P.${'a'.repeat(16_384 - frame)} is missing`)
      expect(outcome(named(16_385 - frame))).toBe('the types are longer than 16384 characters')
    })

    it('reads a message of exactly 5 000 values (the message, its list, the items); refuses one more', () => {
      expect(MAX_MESSAGE_VALUES).toBe(5_000)
      expect(outcome(list(4_998))).toBe('ok')
      expect(outcome(list(4_999))).toBe('the message holds more than 5000 values')
    })

    it.each([
      ['3 000 struct types (248 KB)', () => star(3_000)],
      ['a field name of 160 000 characters', () => ({ types: { P: [{ name: 'a'.repeat(160_000), type: 'uint8' }] }, primaryType: 'P', domain: {}, message: {} })],
      ['25 000 numbers in the message', () => list(25_000)],
      ['a struct of 25 000 fields', () => ({ types: { P: Array.from({ length: 25_000 }, (_, i) => ({ name: `f${i}`, type: 'uint8' })) }, primaryType: 'P', domain: {}, message: {} })],
    ])('refuses %s at once — before ethers, and in the view', (_label, build) => {
      const raw = build()
      const started = Date.now()
      expect(outcome(raw)).not.toBe('ok')
      expect(describeTypedData(REGISTRY, raw, 1, {}).ok).toBe(false)
      // Each is refused in milliseconds; 6 s leaves room for a loaded machine, and none of the cut work
      // (ethers on 3 000 types: 15 s; parsing and walking 6.5 MB twice: up to 10 s under load) fits in it.
      expect(Date.now() - started).toBeLessThan(6_000)
    }, 30_000)
  })

  // 100 000 deep: past any stack (Hermes' is smaller than V8's) — whatever overflows must come back as an error.
  it('refuses a self-referencing struct nested 100 000 deep, without throwing', () => {
    let message: Record<string, unknown> = { v: '1' }
    for (let i = 0; i < 100_000; i++) message = { v: '1', next: message }
    const types = { Node: [{ name: 'v', type: 'uint256' }, { name: 'next', type: 'Node' }] }
    expect(read({ types, primaryType: 'Node', domain: {}, message })).toBe('not_encodable')
  })

  it('refuses a list type nested 100 000 deep, without throwing', () => {
    let value: unknown = '1'
    for (let i = 0; i < 100_000; i++) value = [value]
    const types = { Deep: [{ name: 'x', type: `uint256${'[]'.repeat(100_000)}` }] }
    expect(read({ types, primaryType: 'Deep', domain: {}, message: { x: value } })).toBe('not_encodable')
  })
})

// Names were shown raw — a field named "note\nspender: 0x…"
// drew a fake spender line, and U+202E reversed what followed.
describe('readTypedData — names', () => {
  const withField = (name: string, type = 'string') => ({
    types: { Note: [{ name, type }] },
    primaryType: 'Note',
    domain: { name: 'Notes', chainId: 1 },
    message: { [name]: 'x' },
  })

  it.each([
    ['a field name with a newline', withField('note\nspender: 0x1111111111111111111111111111111111111111\nvalue')],
    ['a field name with a bidi override', withField('r\u202eecipient')],
    ['a field type with a newline', withField('note', 'string\nfake')],
    ['a type name with a space', { ...withField('note'), types: { 'Note Two': [{ name: 'note', type: 'string' }] }, primaryType: 'Note Two' }],
    ['a primary type with a newline', { ...withField('note'), types: { Note: [{ name: 'note', type: 'string' }], 'Mail\nSigns: Login': [] }, primaryType: 'Mail\nSigns: Login' }],
    // Undeclared, it was refused as unknown — and the refusal showed the name raw.
    ['an undeclared primary type with a newline', { ...withField('note'), primaryType: 'Mail\nSigns: Login' }],
    // Not only newlines — a bidi override or a space too.
    ['an undeclared primary type with a bidi override', { ...withField('note'), primaryType: 'Mail\u202eX' }],
    ['an undeclared primary type with a space', { ...withField('note'), primaryType: 'Mail X' }],
  ])('refuses %s before anything is shown or signed', (_label, raw) => {
    expect(readTypedData(raw, 1)).toEqual({ ok: false, error: { kind: 'invalid_name' } })
  })

  it('takes the identifiers EIP-712 allows, `_` and `$` included, and array types', () => {
    const raw = {
      types: { PermitWitness_$: [{ name: '_witness$1', type: 'Item[]' }, { name: 'n', type: 'uint256[2]' }], Item: [{ name: 'v', type: 'uint8' }] },
      primaryType: 'PermitWitness_$',
      domain: { chainId: 1 },
      message: { _witness$1: [{ v: 1 }], n: [1, 2] },
    }
    expect(readTypedData(raw, 1).ok).toBe(true)
  })
})
