/**
 * An EIP-712 (`eth_signTypedData_v4`) request, read once — the same reading
 * for the approval screens and for the signer, so what is shown is what is
 * signed:
 *
 * - The digest is computed for the DECLARED `primaryType`, over the types it
 *   reaches. ethers alone infers the root type and ignores the declared one:
 *   a request could say "Login" and be signed as a Permit.
 * - The view lists the declared fields only, in declared order. Keys the
 *   types do not declare are not hashed; put first, they pushed a Permit's
 *   spender and amount past the end of a view cut at 4 000 characters.
 * - A view too long to show whole is unreadable (nothing to approve), never cut.
 * - A `domain.chainId` other than the request's chain is refused. The
 *   request's chain is checked against the wallet's mode, the domain's was
 *   not: a testnet wallet signed a mainnet Permit (MetaMask refuses it too).
 * - A message whose shape differs from its types is refused (shapeProblem):
 *   ethers would sign values the view does not show.
 */

import { ethers, type TypedDataDomain, type TypedDataField } from 'ethers'
import { z } from 'zod'
import { Err, Ok, type Result } from './result.js'
import { isRecord } from './typed-data-fields.js'

export type TypedDataError =
  /** Not EIP-712 JSON: missing or mistyped `types`, `primaryType`, `domain` or `message`. */
  | Readonly<{ kind: 'unparsable' }>
  /** A type or field name that is not an identifier: shown, it could draw fake lines or reorder text. */
  | Readonly<{ kind: 'invalid_name' }>
  | Readonly<{ kind: 'unknown_primary_type'; primaryType: string }>
  /** ethers refused the types, the domain or the message (bad widths, cycles, missing fields…). */
  | Readonly<{ kind: 'not_encodable'; message: string }>
  | Readonly<{ kind: 'chain_mismatch'; domainChainId: string; requestChainId: number }>
  | Readonly<{ kind: 'too_long'; length: number }>

export type TypedDataRequest = Readonly<{
  domain: TypedDataDomain
  /** Only the types the primary type reaches; EIP712Domain left out (ethers derives it from the domain). */
  types: Readonly<Record<string, readonly TypedDataField[]>>
  primaryType: string
  message: Readonly<Record<string, unknown>>
  /** The EIP-712 digest of exactly this: what the wallet signs. */
  digest: string
}>

/** An EIP-712 name (a Solidity identifier). Anything else is refused: names are shown, and a newline or a bidi override in one spoofs the view. */
const NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/
/** A field type: a name, possibly as arrays (`Item[]`, `uint256[2][]`). */
const FIELD_TYPE = /^[A-Za-z_$][A-Za-z0-9_$]*(\[[0-9]*\])*$/
const Field = z.object({ name: z.string().min(1), type: z.string().min(1) })
/** Decimal or 0x-hex, as dApps send it. */
const ChainIdValue = z.union([z.number().int().nonnegative(), z.string().regex(/^(0x[0-9a-fA-F]+|[0-9]+)$/)])
/** The EIP-712 domain fields; any other key is refused (ethers refuses it too). */
const Domain = z.strictObject({
  name: z.string().optional(),
  version: z.string().optional(),
  chainId: ChainIdValue.optional(),
  verifyingContract: z.string().optional(),
  salt: z.string().optional(),
})
const TypedDataJson = z.object({
  types: z.record(z.string(), z.array(Field)),
  primaryType: z.string().min(1),
  domain: Domain,
  message: z.record(z.string(), z.unknown()),
})

/**
 * The request's typed data (the JSON string dApps send, or the object), for
 * the chain the request names — `requestChainId` from its CAIP id.
 */
export function readTypedData(raw: unknown, requestChainId: number): Result<TypedDataRequest, TypedDataError> {
  // The whole request is bounded before it is parsed or walked: everything below then sees bounded input.
  if (typeof raw === 'string' && raw.length > MAX_REQUEST_TEXT) {
    return Err({ kind: 'not_encodable', message: `the request is longer than ${MAX_REQUEST_TEXT} characters` })
  }
  const json = typeof raw === 'string' ? parseJson(raw) : raw
  // An object request has no text to measure: its strings (and keys) are counted with its values.
  const oversize = sizeOver(json, MAX_REQUEST_VALUES, MAX_REQUEST_TEXT)
  if (oversize === 'values') return Err({ kind: 'not_encodable', message: `the request holds more than ${MAX_REQUEST_VALUES} values` })
  if (oversize === 'characters') return Err({ kind: 'not_encodable', message: `the request is longer than ${MAX_REQUEST_TEXT} characters` })
  if (oversize === 'number') return Err({ kind: 'not_encodable', message: 'the request holds a number larger than any field can' })
  const parsed = TypedDataJson.safeParse(json)
  if (!parsed.success) return Err({ kind: 'unparsable' })
  const { primaryType, message } = parsed.data
  if (!namesAreIdentifiers(parsed.data.types, primaryType)) return Err({ kind: 'invalid_name' })
  if (primaryType === 'EIP712Domain' || !hasOwn(parsed.data.types, primaryType)) {
    return Err({ kind: 'unknown_primary_type', primaryType })
  }
  const types = reachableTypes(parsed.data.types, primaryType)
  const domain = toDomain(parsed.data.domain)
  let digest: string
  // Everything that reads the dApp's types and message runs here: whatever it throws (a stack overflow on a
  // deep message included) is "not encodable", never a crash of the approval screen.
  try {
    // Bounded before ethers walks it: ethers' cost grows with struct types × their size and visits every path of
    // the type graph (2^k for k diamonds), and the view recurses once per level and renders every value — 3 KB
    // froze the app, 11 KB overflowed the view's stack, 248 KB froze it for 15–20 s.
    const unbounded = sizeProblem(types, message) ?? typeGraphProblem(types, primaryType)
    if (unbounded !== null) return Err({ kind: 'not_encodable', message: unbounded })
    // ethers refuses unknown and circular types first: the shape check below then walks a finite type graph.
    const encoder = ethers.TypedDataEncoder.from(types)
    // Holds by construction (every other kept type is reached from it); checked, not assumed.
    if (encoder.primaryType !== primaryType) return Err({ kind: 'unknown_primary_type', primaryType })
    const misshapen = shapeProblem(types, primaryType, message, primaryType)
    if (misshapen !== null) return Err({ kind: 'not_encodable', message: misshapen })
    digest = ethers.TypedDataEncoder.hash(domain, types, message)
  } catch (e) {
    return Err({ kind: 'not_encodable', message: e instanceof Error ? e.message : String(e) })
  }
  const chain = domainChainMatches(parsed.data.domain.chainId, requestChainId)
  if (!chain.ok) return chain
  return Ok({ domain, types, primaryType, message, digest })
}

/**
 * Where the message's shape differs from its types: a struct that is not an
 * object, a field it does not hold itself, or a list that is not an array;
 * null when none. ethers reads a struct's fields as properties of whatever
 * it is given, inherited ones included — an array's `length`, a string's
 * `includes`, `Object.prototype.toString` for a missing `bool toString` (all
 * signed as true or a number) — while the view shows what the message holds.
 * A missing field is refused as MetaMask refuses it.
 */
function shapeProblem(types: Readonly<Record<string, readonly TypedDataField[]>>, type: string, value: unknown, path: string): string | null {
  const list = /^(.+)\[(\d*)\]$/.exec(type)
  if (list !== null) {
    if (!Array.isArray(value)) return `${path} is not a list`
    for (const [i, item] of value.entries()) {
      const problem = shapeProblem(types, list[1] ?? '', item, `${path}[${i}]`)
      if (problem !== null) return problem
    }
    return null
  }
  // Own keys only: a type named "toString" or "constructor" must not read Object.prototype's.
  const fields = hasOwn(types, type) ? types[type] : undefined
  if (fields === undefined) return null // a primitive: ethers checks its value
  if (!isRecord(value)) return `${path} is not a ${type}`
  for (const field of fields) {
    if (!hasOwn(value, field.name)) return `${path}.${field.name} is missing`
    const problem = shapeProblem(types, field.type, value[field.name], `${path}.${field.name}`)
    if (problem !== null) return problem
  }
  return null
}

function namesAreIdentifiers(types: Readonly<Record<string, readonly TypedDataField[]>>, primaryType: string): boolean {
  if (!NAME.test(primaryType)) return false
  return Object.entries(types).every(
    ([typeName, fields]) => NAME.test(typeName) && fields.every((f) => NAME.test(f.name) && FIELD_TYPE.test(f.type)),
  )
}

function toDomain(d: z.infer<typeof Domain>): TypedDataDomain {
  const out: TypedDataDomain = {}
  if (d.name !== undefined) out.name = d.name
  if (d.version !== undefined) out.version = d.version
  if (d.chainId !== undefined) out.chainId = d.chainId
  if (d.verifyingContract !== undefined) out.verifyingContract = d.verifyingContract
  if (d.salt !== undefined) out.salt = d.salt
  return out
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/**
 * Characters of a request: its text, refused before it is parsed; or, sent
 * as an object, its strings and keys. An 8-order Seaport bulk order is
 * ~15 KB, and the view shows no more than TYPED_DATA_TEXT_LIMIT characters;
 * at 256 KB, every bound at its worst cost Hermes ~8 s.
 */
export const MAX_REQUEST_TEXT = 65_536
/** Values of the whole request (types, domain, message), counted before it is parsed: a 6.5 MB struct took seconds to parse and walk. */
export const MAX_REQUEST_VALUES = 20_000
/** Struct types the primary type reaches: ethers encodes each against all of them. Real requests use a handful. */
export const MAX_STRUCT_TYPES = 64
/** Characters of those types, serialised: ethers re-reads and hashes them for every struct type it encodes. */
export const MAX_TYPES_TEXT = 16_384
/** Values in the message (objects, lists and leaves): every one is hashed and rendered before the view's length limit. */
export const MAX_MESSAGE_VALUES = 5_000
/** Struct levels plus list dimensions, from the primary type down: a Seaport bulk order nests about 27. */
export const MAX_TYPE_DEPTH = 48
/** Struct paths from the primary type: what ethers' circular-type check visits, one by one. Seaport's order has 4. */
export const MAX_TYPE_PATHS = 10_000

/**
 * Why the request is too large to read before anything walks it — ethers'
 * cost grows with struct types × their size, and every message value is
 * hashed and rendered; null within MAX_STRUCT_TYPES, MAX_TYPES_TEXT and
 * MAX_MESSAGE_VALUES. A 248 KB request froze the app for 15–20 s.
 */
function sizeProblem(types: Readonly<Record<string, readonly TypedDataField[]>>, message: unknown): string | null {
  if (Object.keys(types).length > MAX_STRUCT_TYPES) return `the types declare more than ${MAX_STRUCT_TYPES} structs`
  if (JSON.stringify(types).length > MAX_TYPES_TEXT) return `the types are longer than ${MAX_TYPES_TEXT} characters`
  if (sizeOver(message, MAX_MESSAGE_VALUES, Number.POSITIVE_INFINITY) === 'values') return `the message holds more than ${MAX_MESSAGE_VALUES} values`
  return null
}

/** The largest value any EIP-712 field holds: uint256 / int256. */
const MAX_FIELD_NUMBER = 2n ** 256n

/**
 * Which bound `root` passes first: more than `maxValues` values (objects,
 * lists and leaves; what waits to be walked is counted too), more than
 * `maxCharacters` characters of strings and keys, or a bigint no field can
 * hold (WalletConnect's JSON reads large numbers as bigints; ethers' error
 * on a 300 000-digit one took seconds); null within all. Counted without
 * recursion, stopping past any — pop, not shift: shift() is quadratic on
 * Hermes (8 s against 14 ms).
 */
function sizeOver(root: unknown, maxValues: number, maxCharacters: number): 'values' | 'characters' | 'number' | null {
  const waiting: unknown[] = [root]
  let values = 0
  let characters = 0
  while (waiting.length > 0) {
    const value = waiting.pop()
    values += 1
    if (typeof value === 'string') characters += value.length
    if (typeof value === 'bigint' && (value >= MAX_FIELD_NUMBER || value <= -MAX_FIELD_NUMBER)) return 'number'
    if (Array.isArray(value)) {
      if (values + waiting.length + value.length > maxValues) return 'values'
      for (const child of value) waiting.push(child)
    } else if (isRecord(value)) {
      const keys = Object.keys(value)
      if (values + waiting.length + keys.length > maxValues) return 'values'
      for (const key of keys) {
        characters += key.length
        waiting.push(value[key])
      }
    }
    if (characters > maxCharacters) return 'characters'
  }
  return null
}

type TypeExtent = Readonly<{ height: number; paths: number }>

/**
 * Why the types are too deep or too wide to read; null when they are within
 * MAX_TYPE_DEPTH and MAX_TYPE_PATHS. Each type is measured once (memo: at
 * most MAX_STRUCT_TYPES finished walks, and at most MAX_TYPE_DEPTH + 1
 * unfinished ones along a cycle) — unmemoized, every subtree could spend the
 * whole path budget again at every level (a 16 KB request: 427 905 calls,
 * 22 s). The recursion stops at the depth bound (a cycle stops there too).
 */
function typeGraphProblem(types: Readonly<Record<string, readonly TypedDataField[]>>, primaryType: string): string | null {
  const memo = new Map<string, TypeExtent>()
  const extentOf = (name: string, depth: number): TypeExtent | string => {
    // A type measured once is not walked again; its caller bounds depth + its height.
    const known = memo.get(name)
    if (known !== undefined) return known
    let height = 0
    let paths = 1
    for (const field of hasOwn(types, name) ? (types[name] ?? []) : []) {
      const dimensions = field.type.split('[').length - 1
      const base = baseType(field.type)
      let below = dimensions // a primitive (or a list of them): its dimensions only
      if (hasOwn(types, base)) {
        if (depth + dimensions + 1 > MAX_TYPE_DEPTH) return tooDeep()
        const sub = extentOf(base, depth + dimensions + 1)
        if (typeof sub === 'string') return sub
        below = dimensions + 1 + sub.height
        paths += sub.paths
      }
      height = Math.max(height, below)
      if (depth + height > MAX_TYPE_DEPTH) return tooDeep()
      if (paths > MAX_TYPE_PATHS) return `the types reach more than ${MAX_TYPE_PATHS} struct paths`
    }
    const extent = { height, paths }
    memo.set(name, extent)
    return extent
  }
  const extent = extentOf(primaryType, 0)
  return typeof extent === 'string' ? extent : null
}

function tooDeep(): string {
  return `the types nest deeper than ${MAX_TYPE_DEPTH} levels`
}

function hasOwn(record: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key)
}

/** A field type's struct name: `Item[]`, `Item[3]` and `Item` all name `Item`. */
function baseType(type: string): string {
  const bracket = type.indexOf('[')
  return bracket === -1 ? type : type.slice(0, bracket)
}

/** The primary type and every declared type it reaches — the ones its hash encodes. */
function reachableTypes(
  declared: Readonly<Record<string, readonly TypedDataField[]>>,
  primaryType: string,
): Record<string, TypedDataField[]> {
  const out: Record<string, TypedDataField[]> = {}
  const queue = [primaryType]
  // An index, not shift(): shift is quadratic in V8 past ~50 000 entries (200 000 fields took 11 s).
  for (let i = 0, name = queue[0]; name !== undefined; i += 1, name = queue[i]) {
    // Own keys only, in both maps: a type named "toString" is not Object.prototype's.
    const fields = hasOwn(declared, name) ? declared[name] : undefined
    if (fields === undefined || hasOwn(out, name) || name === 'EIP712Domain') continue
    out[name] = fields.map((f) => ({ name: f.name, type: f.type }))
    for (const f of fields) queue.push(baseType(f.type))
  }
  return out
}

/** A domain without a chainId binds no chain by its id (a salt may still bind one: the view shows it). */
function domainChainMatches(value: number | string | undefined, requestChainId: number): Result<void, TypedDataError> {
  if (value === undefined) return Ok(undefined)
  const domainChainId = BigInt(value).toString()
  if (domainChainId === String(requestChainId)) return Ok(undefined)
  return Err({ kind: 'chain_mismatch', domainChainId, requestChainId })
}
