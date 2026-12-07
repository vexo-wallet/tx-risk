/**
 * What the engine knows of networks and tokens comes from the caller's own registry, never from the request: a symbol
 * is the registry's for that contract on that chain, never the name a contract or a dApp gives it.
 */

/** An EVM network the wallet supports. */
export type EvmNetworkInfo = Readonly<{
  /** As the findings name it: "Base", "Base Sepolia". */
  name: string
  /** A test network: a bridge between a testnet and a mainnet is refused. */
  testnet: boolean
  /** The chain's own coin ("ETH", "POL"), 18 decimals as on every EVM chain. */
  nativeSymbol: string
  /** The coin's key in the caller's `UsdPrices` (a CoinGecko id); '' when it has none. */
  nativeCoingeckoId: string
}>

/** A token the wallet ships, at one contract address on one chain. */
export type TokenInfo = Readonly<{
  symbol: string
  decimals: number
  /** Valued at $1 when `UsdPrices` has no price for it. */
  stablecoin: boolean
  /** Its key in the caller's `UsdPrices` (a CoinGecko id); '' when it has none. */
  coingeckoId: string
}>

/** The lookups the risk engine needs; the caller implements them over its own data. */
export interface RiskRegistry {
  /** The wallet's name as the findings say it to the user: "Acme Wallet" cannot check this request. */
  readonly walletName: string
  /** The EVM network with this chain id, mainnet or testnet; null for one the wallet does not support. */
  evmNetwork(chainId: number): EvmNetworkInfo | null
  /**
   * The token at `address` (any case) on `chainId`; null otherwise. Only a token the wallet ships: one a user added
   * (from an airdrop) carries whatever symbol and price id its creator chose. Only that chain's own address: a mainnet
   * request naming a token's testnet address is not that token.
   */
  evmToken(chainId: number, address: string): TokenInfo | null
  /** The SPL token mint (base58) the wallet ships; null otherwise. */
  solanaToken(mint: string): Readonly<{ symbol: string }> | null
  /**
   * Contracts only the wallet itself uses (its own relayer or forwarder), matched on any chain: a site never needs the
   * user to approve, call or sign for one, so a request that does is critical. Empty when there are none.
   */
  readonly internalContracts: readonly string[]
}
