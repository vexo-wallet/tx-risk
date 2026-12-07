/**
 * A marketplace order (Seaport) as the approval screens word it.
 *
 * A signed Seaport order lets anyone fill it: they take its offer from the
 * offerer's wallet and must pay its consideration items. A listing that pays
 * the offerer nothing — the usual phishing order — gives the offer away; so
 * does one that pays dust. What the offerer receives is valued in dollars at
 * the smallest amount it can be paid (an auction is filled when it suits the
 * filler), with the app's prices (a stablecoin counts as $1 without one);
 * what cannot be valued — an NFT, a token the wallet does not know, a coin
 * with no price — is said to be so. Recognised by shape, not by domain name:
 * forks and fakes use other names.
 *
 * Amounts of the request chain's coin and of the tokens the caller's registry
 * knows on that chain are shown in their own units ("0.975 ETH"); anything
 * else in base units.
 */

import { ethers } from 'ethers'
import type { EvmNetworkInfo, RiskRegistry } from './registry.js'
import type { TypedDataRequest } from './typed-data.js'
import { LAST_DATE_SECOND, declared, groupedUnits, isRecord, uintText, utcText, type Declared } from './typed-data-fields.js'

/** Seaport's ItemType, by its value. */
const ORDER_ITEM_KINDS = ['native', 'erc20', 'erc721', 'erc1155', 'erc721_criteria', 'erc1155_criteria'] as const

/** A coin or token the wallet knows, on the request's chain. */
export type OrderAsset = Readonly<{ symbol: string; decimals: number; stablecoin: boolean; coingeckoId: string }>

/** The app's USD prices, by CoinGecko id (as the price stores keep them). */
export type UsdPrices = Readonly<Record<string, Readonly<{ price: number }> | undefined>>

export type TypedDataOrderItem = Readonly<{
  kind: (typeof ORDER_ITEM_KINDS)[number]
  token: string
  /** The token id; for a criteria item, the root of the ids it accepts (0: any id). */
  identifier: string
  /** In base units; an auction moves from start to end over the order's life. */
  startAmount: string
  endAmount: string
  /** The coin or fungible token moved, when the wallet knows it; null for an NFT or an unknown token. */
  asset: OrderAsset | null
}>

export type TypedDataOrderPayment = TypedDataOrderItem & Readonly<{ recipient: string }>

export type TypedDataOrder = Readonly<{
  offerer: string
  /** What leaves the offerer's wallet when the order is filled. */
  offer: readonly TypedDataOrderItem[]
  /** What the order pays the offerer. */
  toOfferer: readonly TypedDataOrderPayment[]
  /** What it pays anyone else: fees, royalties — or whoever wrote the order. */
  toOthers: readonly TypedDataOrderPayment[]
  /** Unix seconds after which it cannot be filled. */
  endTime: string
}>

// ── Wording ─────────────────────────────────────────────────────────

/** Below this many dollars, what the offerer receives is dust. */
export const DUST_USD = 1

const RECEIVE_NOTHING = 'DANGER: you receive NOTHING for it — whoever fills this order takes what it gives.'
const RECEIVE_DUST = 'DANGER: you receive almost nothing for it (under $1) — whoever fills this order takes what it gives for that.'
const receiveUnvalued = (reg: RiskRegistry): string =>
  `${reg.walletName} cannot tell what you receive for it is worth (an NFT, a token it does not know, or a coin it has no price for): check it before you sign.`

/** What an order pays the offerer for what it gives: fairly (≥ $1 valued), nothing, dust (< $1 in all), or unvalued in part. */
export type OrderReceipt = 'fair' | 'nothing' | 'dust' | 'unvalued'

/**
 * The receipt of an order that gives something; null for one that gives nothing (orderLines shows no lines for it).
 * DANGER when the offerer gets nothing, or under $1 in all; a caution when part of it cannot be valued and what can is
 * under $1.
 */
export function orderReceipt(order: TypedDataOrder, prices: UsdPrices): OrderReceipt | null {
  if (!order.offer.some(isNonZero)) return null
  const received = order.toOfferer.filter(isNonZero)
  if (received.length === 0) return 'nothing'
  const values = received.map((item) => usdValueOf(item, prices))
  const known = values.reduce<number>((sum, v) => sum + (v ?? 0), 0)
  if (known >= DUST_USD) return 'fair'
  return values.every((v) => v !== null) ? 'dust' : 'unvalued'
}

const receiptWarning = (reg: RiskRegistry): Readonly<Record<OrderReceipt, string | null>> => ({
  fair: null,
  nothing: RECEIVE_NOTHING,
  dust: RECEIVE_DUST,
  unvalued: receiveUnvalued(reg),
})

/** What an order does, as the approval screens word it: given, received, paid to others, until when. */
export function orderLines(reg: RiskRegistry, order: TypedDataOrder, prices: UsdPrices): readonly string[] {
  const receipt = orderReceipt(order, prices)
  if (receipt === null) return []
  const received = order.toOfferer.filter(isNonZero)
  const warning = receiptWarning(reg)[receipt]
  return [
    `A marketplace order from ${order.offerer}:`,
    ...order.offer.filter(isNonZero).map((item) => `You give ${orderItemText(reg, item)}`),
    ...received.map((item) => `You receive ${orderItemText(reg, item)}`),
    ...(warning === null ? [] : [warning]),
    ...order.toOthers.filter(isNonZero).map((item) => `It pays ${item.recipient} ${orderItemText(reg, item)}`),
    BigInt(order.endTime) > LAST_DATE_SECOND
      ? 'It can be filled at any time: it never ends.'
      : `It can be filled until ${utcText(order.endTime)} UTC.`,
  ]
}

/** An item that moves something: an auction from or to zero still does. */
function isNonZero(item: TypedDataOrderItem): boolean {
  return item.startAmount !== '0' || item.endAmount !== '0'
}

/** In dollars, at the smaller of its amounts (the filler picks when to fill); null when it cannot be valued. */
export function usdValueOf(item: TypedDataOrderItem, prices: UsdPrices): number | null {
  if (item.kind !== 'native' && item.kind !== 'erc20') return null
  const least = BigInt(item.startAmount) < BigInt(item.endAmount) ? item.startAmount : item.endAmount
  // Nothing is worth $0, whatever the asset and whether or not it has a price.
  if (least === '0') return 0
  if (item.asset === null) return null
  const price = prices[item.asset.coingeckoId]?.price ?? (item.asset.stablecoin ? 1 : null)
  // A price of 0 or below is no price: it valued 100 WETH at $0 and kept the dust and underpaid checks quiet.
  if (price === null || !Number.isFinite(price) || price <= 0) return null
  return Number(ethers.formatUnits(BigInt(least), item.asset.decimals)) * price
}

function orderItemText(reg: RiskRegistry, item: TypedDataOrderItem): string {
  const amount = (units: string): string => groupedUnits(BigInt(units), item.asset === null ? 0 : item.asset.decimals)
  const range = item.startAmount === item.endAmount ? amount(item.startAmount) : `${amount(item.startAmount)} to ${amount(item.endAmount)}`
  const picked = `the filler picks${item.identifier === '0' ? '' : ' from a list'}`
  switch (item.kind) {
    case 'native':
      return item.asset === null ? `${range} base units of the native coin` : `${range} ${item.asset.symbol}`
    case 'erc20':
      return item.asset === null ? `${range} base units of ${item.token}, a token ${reg.walletName} does not know` : `${range} ${item.asset.symbol} (${item.token})`
    case 'erc721':
      return `NFT #${item.identifier} of ${item.token}`
    case 'erc1155':
      return `${range} of token #${item.identifier} of ${item.token}`
    case 'erc721_criteria':
      return `an NFT of ${item.token} that ${picked}`
    case 'erc1155_criteria':
      return `${range} of a token of ${item.token} that ${picked}`
    default:
      return assertNeverItem(item.kind)
  }
}

function assertNeverItem(x: never): never {
  throw new Error(`Unexpected order item: ${String(x)}`)
}

// ── Reading ─────────────────────────────────────────────────────────

/** The EVM network a request's chain id names; null for one the wallet does not know. */
type OrderChain = Readonly<{ reg: RiskRegistry; chainId: number; network: EvmNetworkInfo }> | null

function orderChainOf(reg: RiskRegistry, chainId: number): OrderChain {
  const network = reg.evmNetwork(chainId)
  return network === null ? null : { reg, chainId, network }
}

/** The primary type itself when it is an order; else every order its fields hold (a BulkOrder's tree). */
export function describeOrders(reg: RiskRegistry, t: TypedDataRequest, requestChainId: number): readonly TypedDataOrder[] {
  const chain = orderChainOf(reg, requestChainId)
  const own = readOrder(t, chain, { typeName: t.primaryType, value: t.message })
  if (own !== null) return [own]
  const message = isRecord(t.message) ? t.message : {}
  const orders: TypedDataOrder[] = []
  for (const field of t.types[t.primaryType] ?? []) {
    const base = field.type.replace(/(\[\d*\])+$/, '')
    // Structs only, flattened to their declared list depth: a `bool` holds any JSON value (ethers signs its
    // truthiness), and flat(Infinity) on a deep one overflowed Hermes' stack from ~400 levels (1 KB).
    if (!Object.prototype.hasOwnProperty.call(t.types, base)) continue
    for (const leaf of [message[field.name]].flat(field.type.split('[').length - 1)) {
      const order = readOrder(t, chain, { typeName: base, value: leaf })
      if (order !== null) orders.push(order)
    }
  }
  return orders
}

type StructAt = Readonly<{ typeName: string; value: unknown }>

function readOrder(t: TypedDataRequest, chain: OrderChain, at: StructAt): TypedDataOrder | null {
  const field = (name: string): Declared | null => declared(t, at.typeName, at.value, name)
  const offerer = field('offerer')
  const offer = field('offer')
  const consideration = field('consideration')
  const endTime = uintText(field('endTime'))
  if (offerer === null || offerer.type !== 'address' || typeof offerer.value !== 'string' || endTime === null) return null
  const offered = offer === null ? null : orderItems(t, chain, offer)
  const paid = consideration === null ? null : orderItems(t, chain, consideration)
  if (offered === null || paid === null) return null
  const payments: TypedDataOrderPayment[] = []
  for (const p of paid) {
    if (p.recipient === null) return null
    payments.push({ ...p.item, recipient: p.recipient })
  }
  const who = ethers.getAddress(offerer.value)
  return {
    offerer: who,
    offer: offered.map((o) => o.item),
    toOfferer: payments.filter((p) => p.recipient === who),
    toOthers: payments.filter((p) => p.recipient !== who),
    endTime,
  }
}

type ReadItem = Readonly<{ item: TypedDataOrderItem; recipient: string | null }>

/** An order's `offer` or `consideration`: an array of item structs; null when any item cannot be read. */
function orderItems(t: TypedDataRequest, chain: OrderChain, field: Declared): readonly ReadItem[] | null {
  if (!field.type.endsWith('[]') || !Array.isArray(field.value)) return null
  const typeName = field.type.slice(0, -2)
  const out: ReadItem[] = []
  for (const value of field.value) {
    const item = orderItem(t, chain, { typeName, value })
    if (item === null) return null
    out.push(item)
  }
  return out
}

function orderItem(t: TypedDataRequest, chain: OrderChain, at: StructAt): ReadItem | null {
  const field = (name: string): Declared | null => declared(t, at.typeName, at.value, name)
  const kind = ORDER_ITEM_KINDS[Number(uintText(field('itemType')) ?? -1)]
  const token = field('token')
  const identifier = uintText(field('identifierOrCriteria'))
  const startAmount = uintText(field('startAmount'))
  const endAmount = uintText(field('endAmount'))
  if (kind === undefined || token === null || token.type !== 'address' || typeof token.value !== 'string') return null
  if (identifier === null || startAmount === null || endAmount === null) return null
  const address = ethers.getAddress(token.value)
  const recipient = field('recipient')
  return {
    item: { kind, token: address, identifier, startAmount, endAmount, asset: assetOf(kind, address, chain) },
    recipient: recipient !== null && recipient.type === 'address' && typeof recipient.value === 'string' ? ethers.getAddress(recipient.value) : null,
  }
}

/** The address order protocols (CoW, 1inch) name the chain's own coin by. */
const NATIVE_PLACEHOLDER = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'

/**
 * An amount of a coin or token on `chainId` in dollars, valued as an order item is (the caller's registry on that
 * chain, the app's prices, a stablecoin at $1 without one); null when it cannot be valued. `token` is the
 * 0xEeee…EEeE placeholder for the chain's own coin.
 */
export function fungibleUsdValue(reg: RiskRegistry, chainId: number, token: string, units: bigint, prices: UsdPrices): number | null {
  const native = token.toLowerCase() === NATIVE_PLACEHOLDER
  const address = ethers.getAddress(token)
  const kind = native ? 'native' : 'erc20'
  const asset = assetOf(kind, address, orderChainOf(reg, chainId))
  return usdValueOf({ kind, token: address, identifier: '0', startAmount: units.toString(), endAmount: units.toString(), asset }, prices)
}

/**
 * The coin or fungible token an item moves, as the wallet knows it on the request's chain (RiskRegistry.evmToken: at
 * that chain's own address only, and a token the wallet ships only — one a user added carries an airdropper's symbol,
 * and would be priced as the real one).
 */
function assetOf(kind: TypedDataOrderItem['kind'], token: string, chain: OrderChain): OrderAsset | null {
  if (chain === null || (kind !== 'native' && kind !== 'erc20')) return null
  if (kind === 'native') return { symbol: chain.network.nativeSymbol, decimals: 18, stablecoin: false, coingeckoId: chain.network.nativeCoingeckoId }
  const known = chain.reg.evmToken(chain.chainId, token)
  return known === null ? null : { symbol: known.symbol, decimals: known.decimals, stablecoin: known.stablecoin, coingeckoId: known.coingeckoId }
}
