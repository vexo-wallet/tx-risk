/**
 * The registry the tests run against: the networks the verified list covers and the public tokens the tests name,
 * each at its own chain's address only (a mainnet address on a testnet, or a testnet address on mainnet, is no token).
 */

import type { EvmNetworkInfo, RiskRegistry, TokenInfo } from '../../src/registry.js'

const NETWORKS: ReadonlyMap<number, EvmNetworkInfo> = new Map([
  [1, { name: 'Ethereum', testnet: false, nativeSymbol: 'ETH', nativeCoingeckoId: 'ethereum' }],
  [11155111, { name: 'Sepolia', testnet: true, nativeSymbol: 'ETH', nativeCoingeckoId: 'ethereum' }],
  [137, { name: 'Polygon', testnet: false, nativeSymbol: 'POL', nativeCoingeckoId: 'polygon' }],
  [80002, { name: 'Amoy', testnet: true, nativeSymbol: 'POL', nativeCoingeckoId: 'polygon' }],
  [42161, { name: 'Arbitrum One', testnet: false, nativeSymbol: 'ETH', nativeCoingeckoId: 'ethereum' }],
  [421614, { name: 'Arbitrum Sepolia', testnet: true, nativeSymbol: 'ETH', nativeCoingeckoId: 'ethereum' }],
  [56, { name: 'BNB Smart Chain', testnet: false, nativeSymbol: 'BNB', nativeCoingeckoId: 'binancecoin' }],
  [97, { name: 'BSC Testnet', testnet: true, nativeSymbol: 'BNB', nativeCoingeckoId: 'binancecoin' }],
  [10, { name: 'Optimism', testnet: false, nativeSymbol: 'ETH', nativeCoingeckoId: 'ethereum' }],
  [11155420, { name: 'OP Sepolia', testnet: true, nativeSymbol: 'ETH', nativeCoingeckoId: 'ethereum' }],
  [43114, { name: 'Avalanche C-Chain', testnet: false, nativeSymbol: 'AVAX', nativeCoingeckoId: 'avalanche-2' }],
  [43113, { name: 'Fuji', testnet: true, nativeSymbol: 'AVAX', nativeCoingeckoId: 'avalanche-2' }],
  [8453, { name: 'Base', testnet: false, nativeSymbol: 'ETH', nativeCoingeckoId: 'ethereum' }],
  [84532, { name: 'Base Sepolia', testnet: true, nativeSymbol: 'ETH', nativeCoingeckoId: 'ethereum' }],
])

/** The mainnets, in the order the verified list covers them. */
export const MAINNET_CHAIN_IDS: readonly number[] = [...NETWORKS].flatMap(([chainId, n]) => (n.testnet ? [] : [chainId]))
export const EVM_CHAIN_IDS: readonly number[] = [...NETWORKS.keys()]

type Row = readonly [chainId: number, address: string, symbol: string, decimals: number, stablecoin: boolean, coingeckoId: string]

const TOKENS: readonly Row[] = [
  [1, '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', 'WETH', 18, false, 'weth'],
  [1, '0xdAC17F958D2ee523a2206206994597C13D831ec7', 'USDT', 6, true, 'tether'],
  [1, '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', 'USDC', 6, true, 'usd-coin'],
  [1, '0x6B175474E89094C44Da98b954EedeAC495271d0F', 'DAI', 18, true, 'dai'],
  [1, '0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84', 'stETH', 18, false, 'staked-ether'],
  [1, '0x514910771AF9Ca656af840dff83E8264EcF986CA', 'LINK', 18, false, 'chainlink'],
  [1, '0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984', 'UNI', 18, false, 'uniswap'],
  [1, '0x6982508145454Ce325dDbE47a25d4ec3d2311933', 'PEPE', 18, false, 'pepe'],
  // Circle's USDC on Sepolia.
  [11155111, '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238', 'USDC', 6, true, 'usd-coin'],
  [137, '0xc2132D05D31c914a87C6611C10748AEb04B58e8F', 'USDT', 6, true, 'tether'],
  [137, '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', 'USDC', 6, true, 'usd-coin'],
  [42161, '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', 'USDT', 6, true, 'tether'],
  [42161, '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', 'USDC', 6, true, 'usd-coin'],
  [42161, '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', 'WETH', 18, false, 'weth'],
  [56, '0x55d398326f99059fF775485246999027B3197955', 'USDT', 18, true, 'tether'],
  [56, '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', 'USDC', 18, true, 'usd-coin'],
  [10, '0x94b008aA00579c1307B0EF2c499aD98a8ce58e58', 'USDT', 6, true, 'tether'],
  [10, '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', 'USDC', 6, true, 'usd-coin'],
  [10, '0x4200000000000000000000000000000000000006', 'WETH', 18, false, 'weth'],
  [43114, '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E', 'USDC', 6, true, 'usd-coin'],
  [8453, '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2', 'USDT', 6, true, 'tether'],
  [8453, '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 'USDC', 6, true, 'usd-coin'],
  [8453, '0x4200000000000000000000000000000000000006', 'WETH', 18, false, 'weth'],
]

const BY_KEY: ReadonlyMap<string, TokenInfo> = new Map(
  TOKENS.map(([chainId, address, symbol, decimals, stablecoin, coingeckoId]) => [`${chainId}:${address.toLowerCase()}`, { symbol, decimals, stablecoin, coingeckoId }]),
)

const SOLANA_MINTS: ReadonlyMap<string, Readonly<{ symbol: string }>> = new Map([['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', { symbol: 'USDC' }]])

/** A contract only the wallet itself uses, for the internal-contract rules (synthetic: no such deployment). */
export const INTERNAL_CONTRACT = '0x4242424242424242424242424242424242424242'

export const REGISTRY: RiskRegistry = {
  walletName: 'Vexo',
  evmNetwork: (chainId) => NETWORKS.get(chainId) ?? null,
  evmToken: (chainId, address) => BY_KEY.get(`${chainId}:${address.toLowerCase()}`) ?? null,
  solanaToken: (mint) => SOLANA_MINTS.get(mint) ?? null,
  internalContracts: [INTERNAL_CONTRACT],
}
