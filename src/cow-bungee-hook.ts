/**
 * CoW's Bungee bridge hook: the one delegatecall CoW's SDK signs in an `ExecuteHooks` to bridge
 * what a cross-chain order paid the user's CoW Shed account through Bungee — `BungeeApproveAndBridgeV1.approveAndBridge(
 * token, minAmount, nativeTokenExtraFee, data)`, which approves Bungee's SocketGateway for the account's whole balance
 * of `token` (reverting under `minAmount`), writes that balance over the amount at `data`'s pinned offset, and calls the
 * gateway with the rest. The gateway runs the route the first 4 bytes name — routes are append-only and pinned here per
 * network: Bungee's Across route, `bridgeERC20To(amount, AcrossBridgeData)`, which deposits to Across for the signed
 * depositor, recipient, token pair and network, less an absolute fee. Exactly that, and nothing else: any other route,
 * selector, field, encoding or value is null — unread, and the delegatecall stays critical.
 *
 * Pinned, checked 2026-10-29 (Sourcify exact matches; code and routes read on-chain; the captured hook executed on an
 * Arbitrum fork): BungeeApproveAndBridgeV1 (one code on 1, 137, 8453, 42161, 43114; its gateway immutable),
 * SocketGateway's route to AcrossImplV3 (one executable code on the four networks), the Across SpokePools of the
 * verified list. The data may end with Across's referrer tag (d00dfeeddeadbeef and a 20-byte referrer), which the route
 * ignores. Bungee's other routes (CCTP v2, Gnosis' bridge, the older Across struct) are not read.
 */

import { ethers } from 'ethers'
import type { AcrossBridge } from './cow-bridge-hook.js'
import { verifiedServiceOf } from './verified-contracts.js'

const APPROVE_AND_BRIDGE = '0xD06a673fe1fa27B1b9E5BA0be980AB15Dbce85cc'
/** SocketGateway's route id to AcrossImplV3 (0x740EA79e…0b40), by network: append-only, never repointed. */
const ACROSS_ROUTE: ReadonlyMap<number, number> = new Map([
  [1, 446],
  [137, 432],
  [8453, 427],
  [42161, 431],
])
/** bridgeERC20To(uint256,(address[],address[],uint256,uint32[],uint256,uint8,uint8,bytes32,bytes)) */
const BRIDGE_ERC20_TO = '0xcc54d224'
/** approveAndBridge's trailer: the amount at byte 8 of the route call data (after its route id and selector), no output rescaling. */
const TRAILER = ethers.AbiCoder.defaultAbiCoder().encode(['uint256', 'bool', 'uint256'], [8n, false, 0n]).slice(2)
const REFERRER_TAG = /^d00dfeeddeadbeef[0-9a-f]{40}$/
const NATIVE = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
const UINT32_BELOW = 1n << 32n

const OUTER = new ethers.Interface(['function approveAndBridge(address token, uint256 minAmount, uint256 nativeTokenExtraFee, bytes data)'])
const ACROSS_DATA = '(address[],address[],uint256,uint32[],uint256,uint8,uint8,bytes32,bytes)'

/**
 * The Across bridge Bungee's `data` delegatecalled at `target` runs from the CoW Shed `account`; null for anything else.
 * Its fee is absolute: read as its share of `minAmount`, the most it can be of what the account holds.
 */
export function readCowBungeeHook(p: Readonly<{ chainId: number; account: string; target: string; data: string; valueWei: bigint }>): AcrossBridge | null {
  const route = ACROSS_ROUTE.get(p.chainId)
  if (route === undefined || p.valueWei !== 0n || p.target.toLowerCase() !== APPROVE_AND_BRIDGE.toLowerCase()) return null
  const outer = decodeOuter(p.data)
  if (outer === null) return null
  const { token, minAmount, nativeExtraFee, data } = outer
  if (token.toLowerCase() === NATIVE || nativeExtraFee !== 0n || minAmount === 0n) return null
  // data = route id (4) ‖ selector (4) ‖ bridgeERC20To's arguments [‖ referrer tag] ‖ trailer (96).
  const hex = data.slice(2)
  if (hex.length < 2 * (8 + 96) || !hex.endsWith(TRAILER)) return null
  const call = hex.slice(0, hex.length - TRAILER.length)
  if (Number.parseInt(call.slice(0, 8), 16) !== route || `0x${call.slice(8, 16)}` !== BRIDGE_ERC20_TO) return null
  const read = decodeAcross(call.slice(16))
  if (read === null) return null
  const { amount, depositor, recipient, inputToken, outputToken, toChainId, quoteTimestamp, fillDeadline, bridgeFee, inputDecimals, outputDecimals, message } = read
  if (amount !== minAmount || bridgeFee >= minAmount || message !== '0x' || quoteTimestamp > fillDeadline) return null
  // The account deposits (it is refunded, and only it may speed the bridge up — it signs no such thing), of the token
  // approveAndBridge approved: the route pulls inputOutputTokens[0].
  if (depositor.toLowerCase() !== p.account.toLowerCase() || inputToken.toLowerCase() !== token.toLowerCase() || recipient === ethers.ZeroAddress) return null
  if (toChainId === BigInt(p.chainId)) return null
  const spokePool = acrossSpokePoolOf(p.chainId)
  if (spokePool === null) return null
  return {
    spokePool,
    depositor: ethers.getAddress(depositor),
    recipient: ethers.getAddress(recipient),
    inputToken: ethers.getAddress(inputToken),
    outputToken: ethers.getAddress(outputToken),
    destinationChainId: toChainId,
    feePct: (bridgeFee * 10n ** 18n) / minAmount,
    exclusiveRelayer: ethers.ZeroAddress,
    exclusivity: 0n,
    via: 'Bungee',
    decimals: { input: inputDecimals, output: outputDecimals },
  }
}

function decodeOuter(data: string): Readonly<{ token: string; minAmount: bigint; nativeExtraFee: bigint; data: string }> | null {
  try {
    const [token, minAmount, nativeExtraFee, inner] = OUTER.decodeFunctionData('approveAndBridge', data)
    if (typeof token !== 'string' || typeof minAmount !== 'bigint' || typeof nativeExtraFee !== 'bigint' || typeof inner !== 'string') return null
    // Only the canonical encoding: what is read is all that is signed.
    if (OUTER.encodeFunctionData('approveAndBridge', [token, minAmount, nativeExtraFee, inner]).toLowerCase() !== data.toLowerCase()) return null
    return { token, minAmount, nativeExtraFee, data: inner.toLowerCase() }
  } catch {
    return null
  }
}

type AcrossData = Readonly<{
  amount: bigint
  depositor: string
  recipient: string
  inputToken: string
  outputToken: string
  toChainId: bigint
  quoteTimestamp: bigint
  fillDeadline: bigint
  bridgeFee: bigint
  inputDecimals: number
  outputDecimals: number
  message: string
}>

/**
 * bridgeERC20To's arguments, canonically encoded, each array of exactly two — solidity's decoder takes overlapping and
 * out-of-order offsets, so only the canonical form reads as the route reads it. A trailing referrer tag is all that
 * may follow.
 */
function decodeAcross(args: string): AcrossData | null {
  const coder = ethers.AbiCoder.defaultAbiCoder()
  try {
    const [amount, s] = coder.decode(['uint256', ACROSS_DATA], `0x${args}`)
    if (typeof amount !== 'bigint' || !Array.isArray(s)) return null
    const [addresses, tokens, toChainId, times, bridgeFee, inputDecimals, outputDecimals, metadata, message] = s as unknown[]
    if (!Array.isArray(addresses) || !Array.isArray(tokens) || !Array.isArray(times) || addresses.length !== 2 || tokens.length !== 2 || times.length !== 2) return null
    const [depositor, recipient] = addresses as unknown[]
    const [inputToken, outputToken] = tokens as unknown[]
    const [quoteTimestamp, fillDeadline] = times as unknown[]
    if (typeof depositor !== 'string' || typeof recipient !== 'string' || typeof inputToken !== 'string' || typeof outputToken !== 'string') return null
    if (typeof toChainId !== 'bigint' || typeof bridgeFee !== 'bigint' || typeof quoteTimestamp !== 'bigint' || typeof fillDeadline !== 'bigint') return null
    if (typeof inputDecimals !== 'bigint' || typeof outputDecimals !== 'bigint' || typeof metadata !== 'string' || typeof message !== 'string') return null
    if (quoteTimestamp >= UINT32_BELOW || fillDeadline >= UINT32_BELOW) return null
    const canonical = coder.encode(['uint256', ACROSS_DATA], [amount, s]).slice(2).toLowerCase()
    const rest = args.toLowerCase()
    if (!rest.startsWith(canonical)) return null
    const tail = rest.slice(canonical.length)
    if (tail !== '' && !REFERRER_TAG.test(tail)) return null
    return {
      amount,
      depositor,
      recipient,
      inputToken,
      outputToken,
      toChainId,
      quoteTimestamp,
      fillDeadline,
      bridgeFee,
      inputDecimals: Number(inputDecimals),
      outputDecimals: Number(outputDecimals),
      message: message.toLowerCase(),
    }
  } catch {
    return null
  }
}

/** AcrossImplV3's SpokePool on `chainId`, as the verified list names it (the route's immutable: the same one). */
function acrossSpokePoolOf(chainId: number): string | null {
  const pool = ACROSS_SPOKE_POOL.get(chainId)
  return pool !== undefined && verifiedServiceOf(chainId, pool)?.service === 'Across SpokePool' ? pool : null
}

const ACROSS_SPOKE_POOL: ReadonlyMap<number, string> = new Map([
  [1, '0x5c7BCd6E7De5423a257D81B442095A1a6ced35C5'],
  [137, '0x9295ee1d8C5b022Be115A2AD3c30C72E34e7F096'],
  [8453, '0x09aea4b2242abC8bb4BB78D537A67a245A7bEC64'],
  [42161, '0xe35e9842fceaCA96570B734083f4a58e8F7C5f2A'],
])
