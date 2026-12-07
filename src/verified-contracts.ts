/**
 * The verified list: contracts users routinely let move their tokens — swap routers and
 * aggregators, Permit2, large lending, staking and bridging contracts, NFT marketplace operators — per chain. A grant
 * to one of them reads calm (amber, "a real service, but…"); to anything else, red. An entry is kept only when an
 * official source names it AND `eth_getCode` returned code at that address on that chain (checked 2026-10-20, most
 * entries also against an on-chain wiring check: Permit2's domain separator, Seaport's name, a router's factory…);
 * each entry's source follows it. The list changes only by a reviewed code change. A wrong entry would let a drainer
 * read as a verified service; a missing one only reads red.
 *
 * Verified status is keyed by (chain id, contract address) only — never by a site, a domain name or a symbol. "Verified"
 * means the address is that service's, not that the service is safe: an unlimited grant to one still reads amber.
 */

import type { RiskRegistry } from './registry.js'

/**
 * `position_manager`: a contract a lending protocol's own app makes the user's operator over their position (Compound
 * III's Bulker, through Comet `allow` / `allowBySig`) — the only role an operator grant reads calm for.
 */
export const VERIFIED_ROLES = [
  'permit2',
  'router',
  'aggregator',
  'bridge',
  'lending',
  'staking',
  'nft_marketplace',
  'nft_conduit',
  'settlement',
  'position_manager',
] as const
export type VerifiedRole = (typeof VERIFIED_ROLES)[number]

export type VerifiedContract = Readonly<{ chainId: number; address: string; service: string; role: VerifiedRole }>
export type VerifiedService = Readonly<{ service: string; role: VerifiedRole }>

export const VERIFIED_CONTRACTS: readonly VerifiedContract[] = [
  // ── Ethereum (1) ──
  { chainId: 1, address: '0x000000000022D473030F116dDEE9F6B43aC78BA3', service: 'Uniswap Permit2', role: 'permit2' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 1, address: '0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD', service: 'Uniswap Universal Router', role: 'router' }, // https://github.com/Uniswap/sdks/blob/main/sdks/universal-router-sdk/src/utils/constants.ts
  { chainId: 1, address: '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 1, address: '0x4C82D1fBFe28C977cBB58D8C7FF8FCF9F70a2cCA', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 1, address: '0x23617e59A5925b2A4Bf75d73ff6711cD0b29De85', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 1, address: '0xab863E752Bf67D8DCDD929EaAe9Be9dc83Fb3BbB', service: 'Uniswap Universal Router', role: 'router' }, // https://github.com/Uniswap/sdks/blob/main/sdks/universal-router-sdk/src/utils/constants.ts
  { chainId: 1, address: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45', service: 'Uniswap SwapRouter02', role: 'router' }, // https://docs.uniswap.org/contracts/v3/reference/deployments/ethereum-deployments
  { chainId: 1, address: '0xE592427A0AEce92De3Edee1F18E0157C05861564', service: 'Uniswap V3 SwapRouter', role: 'router' }, // https://docs.uniswap.org/contracts/v3/reference/deployments/ethereum-deployments
  { chainId: 1, address: '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D', service: 'Uniswap V2 Router', role: 'router' }, // https://docs.uniswap.org/contracts/v2/reference/smart-contracts/v2-deployments
  { chainId: 1, address: '0x00000011F84B9aa48e5f8aA8B9897600006289Be', service: 'UniswapX V2 Reactor', role: 'settlement' }, // https://github.com/Uniswap/UniswapX/blob/main/README.md
  { chainId: 1, address: '0x6000da47483062A0D734Ba3dc7576Ce6A0B645C4', service: 'UniswapX Excl. Reactor', role: 'settlement' }, // https://github.com/Uniswap/UniswapX/blob/main/README.md
  { chainId: 1, address: '0x0000000015757c461808EA25Eb309638B62681cf', service: 'UniswapX V3 Reactor', role: 'settlement' }, // https://github.com/Uniswap/UniswapX/blob/main/deployments.md
  { chainId: 1, address: '0x0000000000001fF3684f28c67538d4D072C22734', service: '0x AllowanceHolder', role: 'aggregator' }, // https://docs.0x.org/docs/core-concepts/contracts
  { chainId: 1, address: '0xDef1C0ded9bec7F1a1670819833240f027b25EfF', service: '0x Exchange Proxy', role: 'aggregator' }, // https://github.com/0xProject/protocol/blob/development/packages/contract-addresses/addresses.json
  { chainId: 1, address: '0x111111125421cA6dc452d289314280a0f8842A65', service: '1inch Router v6', role: 'aggregator' }, // https://github.com/1inch/limit-order-protocol/blob/master/README.md
  { chainId: 1, address: '0x1111111254EEB25477B68fb85Ed929f73A960582', service: '1inch Router v5', role: 'aggregator' }, // https://github.com/1inch/fusion-accounting/blob/main/src/constants.ts
  { chainId: 1, address: '0xC92E8bdf79f0507f65a392b0ab4667716BFE0110', service: 'CoW Vault Relayer', role: 'settlement' }, // https://github.com/cowprotocol/contracts/blob/main/networks.json
  { chainId: 1, address: '0x9008D19f58AAbD9eD0D60971565AA8510560ab41', service: 'CoW Settlement', role: 'settlement' }, // https://github.com/cowprotocol/contracts/blob/main/networks.json
  { chainId: 1, address: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE', service: 'LI.FI Diamond', role: 'bridge' }, // https://github.com/lifinance/contracts/blob/main/deployments/mainnet.json
  { chainId: 1, address: '0x89c6340B1a1f4b25D36cd8B063D49045caF3f818', service: 'LI.FI Permit2 Proxy', role: 'bridge' }, // https://github.com/lifinance/contracts/blob/main/deployments/mainnet.json
  { chainId: 1, address: '0x6A000F20005980200259B80c5102003040001068', service: 'Velora Augustus v6.2', role: 'aggregator' }, // https://www.velora.xyz/docs/resources/chains-and-contracts
  { chainId: 1, address: '0x0000000000bbF5c5Fd284e657F01Bd000933C96D', service: 'Velora Delta', role: 'settlement' }, // https://www.velora.xyz/docs/resources/chains-and-contracts
  { chainId: 1, address: '0x216B4B4Ba9F3e719726886d34a177484278Bfcae', service: 'ParaSwap v5 TokenProxy', role: 'aggregator' }, // https://github.com/VeloraDEX/paraswap-dex-lib/blob/master/src/config.ts
  { chainId: 1, address: '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5', service: 'KyberSwap Router V2', role: 'aggregator' }, // https://docs.kyberswap.com/developer-guide/aggregator-api/contracts
  { chainId: 1, address: '0x6868D319c8c9A78F7d39DC3602C5c917315132D7', service: 'KyberSwap Router V3', role: 'aggregator' }, // https://docs.kyberswap.com/developer-guide/aggregator-api/contracts
  { chainId: 1, address: '0x6352a56caadC4F1E25CD6c75970Fa768A3304e64', service: 'OpenOcean Exchange V2', role: 'aggregator' }, // https://github.com/openocean-finance/OpenOceanExchangeV2/blob/main/README.md
  { chainId: 1, address: '0x13f4EA83D0bd40E75C8222255bc855a974568Dd4', service: 'PancakeSwap Smart Router', role: 'router' }, // https://developer.pancakeswap.finance/contracts/v3/addresses
  { chainId: 1, address: '0x65b382653f7C31bC0Af67f188122035461ec9C76', service: 'PancakeSwap Univ. Router', role: 'router' }, // https://developer.pancakeswap.finance/contracts/universal-router/addresses
  { chainId: 1, address: '0x31c2F6fcFf4F8759b3Bd5Bf0e1084A055615c768', service: 'PancakeSwap Permit2', role: 'permit2' }, // https://developer.pancakeswap.finance/contracts/permit2/addresses
  { chainId: 1, address: '0xEfF92A263d31888d860bD50809A8D171709b7b1c', service: 'PancakeSwap V2 Router', role: 'router' }, // https://developer.pancakeswap.finance/contracts/v2/addresses
  { chainId: 1, address: '0xAC4c6e212A361c968F1725b4d055b47E63F80b75', service: 'Sushi RedSnwapper', role: 'aggregator' }, // https://github.com/sushi-labs/sushi/blob/master/src/evm/config/features/red-snwapper.ts
  { chainId: 1, address: '0xBA12222222228d8Ba445958a75a0704d566BF2C8', service: 'Balancer V2 Vault', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/mainnet.json
  { chainId: 1, address: '0xAE563E3f8219521950555F5962419C8919758Ea2', service: 'Balancer V3 Router', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/mainnet.json
  { chainId: 1, address: '0x136f1EFcC3f8f88516B9E94110D56FDBfB1778d1', service: 'Balancer V3 Batch Router', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/mainnet.json
  { chainId: 1, address: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2', service: 'Aave V3 Pool', role: 'lending' }, // https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Ethereum.sol
  { chainId: 1, address: '0xd01607c3C5eCABa394D8be377a08590149325722', service: 'Aave V3 Native Gateway', role: 'lending' }, // https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Ethereum.sol
  { chainId: 1, address: '0xc3d688B66703497DAA19211EEdff47f25384cdc3', service: 'Compound III USDC', role: 'lending' }, // https://github.com/compound-finance/comet/blob/main/deployments/mainnet/usdc/roots.json
  { chainId: 1, address: '0xa397a8C2086C554B531c02E29f3291c9704B00c7', service: 'Compound III Bulker', role: 'position_manager' }, // https://github.com/compound-finance/comet/blob/main/deployments/mainnet/usdc/roots.json
  { chainId: 1, address: '0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0', service: 'Lido wstETH', role: 'staking' }, // https://docs.lido.fi/deployed-contracts/
  { chainId: 1, address: '0x889edC2eDab5f40e902b864aD4d7AdE8E412F9B1', service: 'Lido Withdrawal Queue', role: 'staking' }, // https://docs.lido.fi/deployed-contracts/
  { chainId: 1, address: '0x5c7BCd6E7De5423a257D81B442095A1a6ced35C5', service: 'Across SpokePool', role: 'bridge' }, // https://github.com/across-protocol/contracts/blob/master/broadcast/deployed-addresses.json
  { chainId: 1, address: '0xc026395860Db2d07ee33e05fE50ed7bD583189C7', service: 'Stargate USDC Pool', role: 'bridge' }, // https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/technical-reference/mainnet-contracts
  { chainId: 1, address: '0x933597a323Eb81cAe705C5bC29985172fd5A3973', service: 'Stargate USDT Pool', role: 'bridge' }, // https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/technical-reference/mainnet-contracts
  { chainId: 1, address: '0x268Ca24DAefF1FaC2ed883c598200CcbB79E931D', service: 'Stargate mETH Pool', role: 'bridge' }, // https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/technical-reference/mainnet-contracts
  { chainId: 1, address: '0x888888888889758F76e7103c6CbF23ABbF58F946', service: 'Pendle Router V4', role: 'router' }, // https://github.com/pendle-finance/pendle-core-v2-public/blob/main/deployments/1-core.json
  { chainId: 1, address: '0x00000000000000ADc04C56Bf30aC9d3c0aAF14dC', service: 'OpenSea Seaport 1.5', role: 'nft_marketplace' }, // https://github.com/ProjectOpenSea/seaport/blob/main/README.md
  { chainId: 1, address: '0x0000000000000068F116a894984e2DB1123eB395', service: 'OpenSea Seaport 1.6', role: 'nft_marketplace' }, // https://github.com/ProjectOpenSea/seaport/blob/main/README.md
  { chainId: 1, address: '0x1E0049783F008A0085193E00003D00cd54003c71', service: 'OpenSea Conduit', role: 'nft_conduit' }, // https://github.com/ProjectOpenSea/seaport-js/blob/main/src/constants.ts
  { chainId: 1, address: '0x00000000000111AbE46ff893f3B2fdF1F759a8A8', service: 'Blur Execution Delegate', role: 'nft_conduit' }, // https://docs.blur.foundation/contracts
  { chainId: 1, address: '0x29469395eAf6f95920E59F858042f0e28D98a20B', service: 'Blur Blend', role: 'lending' }, // https://docs.blur.foundation/contracts
  { chainId: 1, address: '0x000000000060C4Ca14CfC4325359062ace33Fe3D', service: 'LooksRare Transfer Mgr', role: 'nft_conduit' }, // https://docs.looksrare.org/developers/deployed-contract-addresses
  // ── Polygon (137) ──
  { chainId: 137, address: '0x000000000022D473030F116dDEE9F6B43aC78BA3', service: 'Uniswap Permit2', role: 'permit2' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 137, address: '0xec7BE89e9d109e7e3Fec59c222CF297125FEFda2', service: 'Uniswap Universal Router', role: 'router' }, // https://github.com/Uniswap/sdks/blob/main/sdks/universal-router-sdk/src/utils/constants.ts
  { chainId: 137, address: '0x1095692A6237d83C6a72F3F5eFEdb9A670C49223', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 137, address: '0x8B844f885672f333Bc0042cB669255f93a4C1E6b', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 137, address: '0xDc264714F68d84CF29BC605589405E78bDBE7C9f', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 137, address: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45', service: 'Uniswap SwapRouter02', role: 'router' }, // https://docs.uniswap.org/contracts/v3/reference/deployments/polygon-deployments
  { chainId: 137, address: '0xE592427A0AEce92De3Edee1F18E0157C05861564', service: 'Uniswap V3 SwapRouter', role: 'router' }, // https://docs.uniswap.org/contracts/v3/reference/deployments/polygon-deployments
  { chainId: 137, address: '0xedf6066a2b290C185783862C7F4776A2C8077AD1', service: 'Uniswap V2 Router', role: 'router' }, // https://docs.uniswap.org/contracts/v2/reference/smart-contracts/v2-deployments
  { chainId: 137, address: '0x00000000bAB6E234db8AD638B6A6395b7c499Bc4', service: 'UniswapX V3 Reactor', role: 'settlement' }, // https://github.com/Uniswap/UniswapX/blob/main/deployments.md
  { chainId: 137, address: '0x0000000000001fF3684f28c67538d4D072C22734', service: '0x AllowanceHolder', role: 'aggregator' }, // https://docs.0x.org/docs/core-concepts/contracts
  { chainId: 137, address: '0xDef1C0ded9bec7F1a1670819833240f027b25EfF', service: '0x Exchange Proxy', role: 'aggregator' }, // https://github.com/0xProject/protocol/blob/development/packages/contract-addresses/addresses.json
  { chainId: 137, address: '0x111111125421cA6dc452d289314280a0f8842A65', service: '1inch Router v6', role: 'aggregator' }, // https://github.com/1inch/limit-order-protocol/blob/master/README.md
  { chainId: 137, address: '0x1111111254EEB25477B68fb85Ed929f73A960582', service: '1inch Router v5', role: 'aggregator' }, // https://github.com/1inch/fusion-accounting/blob/main/src/constants.ts
  { chainId: 137, address: '0xC92E8bdf79f0507f65a392b0ab4667716BFE0110', service: 'CoW Vault Relayer', role: 'settlement' }, // https://github.com/cowprotocol/contracts/blob/main/networks.json
  { chainId: 137, address: '0x9008D19f58AAbD9eD0D60971565AA8510560ab41', service: 'CoW Settlement', role: 'settlement' }, // https://github.com/cowprotocol/contracts/blob/main/networks.json
  { chainId: 137, address: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE', service: 'LI.FI Diamond', role: 'bridge' }, // https://github.com/lifinance/contracts/blob/main/deployments/polygon.json
  { chainId: 137, address: '0x89c6340B1a1f4b25D36cd8B063D49045caF3f818', service: 'LI.FI Permit2 Proxy', role: 'bridge' }, // https://github.com/lifinance/contracts/blob/main/deployments/polygon.json
  { chainId: 137, address: '0x6A000F20005980200259B80c5102003040001068', service: 'Velora Augustus v6.2', role: 'aggregator' }, // https://www.velora.xyz/docs/resources/chains-and-contracts
  { chainId: 137, address: '0x0000000000bbF5c5Fd284e657F01Bd000933C96D', service: 'Velora Delta', role: 'settlement' }, // https://www.velora.xyz/docs/resources/chains-and-contracts
  { chainId: 137, address: '0x216B4B4Ba9F3e719726886d34a177484278Bfcae', service: 'ParaSwap v5 TokenProxy', role: 'aggregator' }, // https://github.com/VeloraDEX/paraswap-dex-lib/blob/master/src/config.ts
  { chainId: 137, address: '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5', service: 'KyberSwap Router V2', role: 'aggregator' }, // https://docs.kyberswap.com/developer-guide/aggregator-api/contracts
  { chainId: 137, address: '0x6352a56caadC4F1E25CD6c75970Fa768A3304e64', service: 'OpenOcean Exchange V2', role: 'aggregator' }, // https://github.com/openocean-finance/OpenOceanExchangeV2/blob/main/README.md
  { chainId: 137, address: '0xAC4c6e212A361c968F1725b4d055b47E63F80b75', service: 'Sushi RedSnwapper', role: 'aggregator' }, // https://github.com/sushi-labs/sushi/blob/master/src/evm/config/features/red-snwapper.ts
  { chainId: 137, address: '0xBA12222222228d8Ba445958a75a0704d566BF2C8', service: 'Balancer V2 Vault', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/polygon.json
  { chainId: 137, address: '0x794a61358D6845594F94dc1DB02A252b5b4814aD', service: 'Aave V3 Pool', role: 'lending' }, // https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Polygon.sol
  { chainId: 137, address: '0xBC302053db3aA514A3c86B9221082f162B91ad63', service: 'Aave V3 Native Gateway', role: 'lending' }, // https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Polygon.sol
  { chainId: 137, address: '0xF25212E676D1F7F89Cd72fFEe66158f541246445', service: 'Compound III USDC', role: 'lending' }, // https://github.com/compound-finance/comet/blob/main/deployments/polygon/usdc/roots.json
  { chainId: 137, address: '0x59e242D352ae13166B4987aE5c990C232f7f7CD6', service: 'Compound III Bulker', role: 'position_manager' }, // https://github.com/compound-finance/comet/blob/main/deployments/polygon/usdc/roots.json
  { chainId: 137, address: '0x9295ee1d8C5b022Be115A2AD3c30C72E34e7F096', service: 'Across SpokePool', role: 'bridge' }, // https://github.com/across-protocol/contracts/blob/master/broadcast/deployed-addresses.json
  { chainId: 137, address: '0x9Aa02D4Fae7F58b8E8f34c66E756cC734DAc7fe4', service: 'Stargate USDC Pool', role: 'bridge' }, // https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/technical-reference/mainnet-contracts
  { chainId: 137, address: '0xd47b03ee6d86Cf251ee7860FB2ACf9f91B9fD4d7', service: 'Stargate USDT Pool', role: 'bridge' }, // https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/technical-reference/mainnet-contracts
  { chainId: 137, address: '0xa5E0829CaCEd8fFDD4De3c43696c57F7D7A678ff', service: 'QuickSwap V2 Router', role: 'router' }, // https://docs.quickswap.exchange/overview/contracts-and-addresses
  { chainId: 137, address: '0xf5b509bB0909a69B1c207E495f687a596C168E12', service: 'QuickSwap V3 Router', role: 'router' }, // https://docs.quickswap.exchange/overview/contracts-and-addresses
  { chainId: 137, address: '0x96FeF39089380F4319e8eF01aA8338615C36f1BB', service: 'QuickSwap V4 Router', role: 'router' }, // https://docs.quickswap.exchange/overview/contracts-and-addresses
  { chainId: 137, address: '0x00000000000000ADc04C56Bf30aC9d3c0aAF14dC', service: 'OpenSea Seaport 1.5', role: 'nft_marketplace' }, // https://github.com/ProjectOpenSea/seaport/blob/main/README.md
  { chainId: 137, address: '0x0000000000000068F116a894984e2DB1123eB395', service: 'OpenSea Seaport 1.6', role: 'nft_marketplace' }, // https://github.com/ProjectOpenSea/seaport/blob/main/README.md
  { chainId: 137, address: '0x1E0049783F008A0085193E00003D00cd54003c71', service: 'OpenSea Conduit', role: 'nft_conduit' }, // https://github.com/ProjectOpenSea/seaport-js/blob/main/src/constants.ts
  // ── Arbitrum One (42161) ──
  { chainId: 42161, address: '0x000000000022D473030F116dDEE9F6B43aC78BA3', service: 'Uniswap Permit2', role: 'permit2' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 42161, address: '0x5E325eDA8064b456f4781070C0738d849c824258', service: 'Uniswap Universal Router', role: 'router' }, // https://github.com/Uniswap/sdks/blob/main/sdks/universal-router-sdk/src/utils/constants.ts
  { chainId: 42161, address: '0xA51afAFe0263b40EdaEf0Df8781eA9aa03E381a3', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 42161, address: '0x8B844f885672f333Bc0042cB669255f93a4C1E6b', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 42161, address: '0x2d01411773c8C24805306E89A41F7855C3c4Fe65', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 42161, address: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45', service: 'Uniswap SwapRouter02', role: 'router' }, // https://docs.uniswap.org/contracts/v3/reference/deployments/arbitrum-deployments
  { chainId: 42161, address: '0xE592427A0AEce92De3Edee1F18E0157C05861564', service: 'Uniswap V3 SwapRouter', role: 'router' }, // https://docs.uniswap.org/contracts/v3/reference/deployments/arbitrum-deployments
  { chainId: 42161, address: '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24', service: 'Uniswap V2 Router', role: 'router' }, // https://docs.uniswap.org/contracts/v2/reference/smart-contracts/v2-deployments
  { chainId: 42161, address: '0xB274d5F4b833b61B340b654d600A864fB604a87c', service: 'UniswapX V3 Reactor', role: 'settlement' }, // https://github.com/Uniswap/UniswapX/blob/main/deployments.md
  { chainId: 42161, address: '0x0000000000001fF3684f28c67538d4D072C22734', service: '0x AllowanceHolder', role: 'aggregator' }, // https://docs.0x.org/docs/core-concepts/contracts
  { chainId: 42161, address: '0xDef1C0ded9bec7F1a1670819833240f027b25EfF', service: '0x Exchange Proxy', role: 'aggregator' }, // https://github.com/0xProject/protocol/blob/development/packages/contract-addresses/addresses.json
  { chainId: 42161, address: '0x111111125421cA6dc452d289314280a0f8842A65', service: '1inch Router v6', role: 'aggregator' }, // https://github.com/1inch/limit-order-protocol/blob/master/README.md
  { chainId: 42161, address: '0x1111111254EEB25477B68fb85Ed929f73A960582', service: '1inch Router v5', role: 'aggregator' }, // https://github.com/1inch/fusion-accounting/blob/main/src/constants.ts
  { chainId: 42161, address: '0xC92E8bdf79f0507f65a392b0ab4667716BFE0110', service: 'CoW Vault Relayer', role: 'settlement' }, // https://github.com/cowprotocol/contracts/blob/main/networks.json
  { chainId: 42161, address: '0x9008D19f58AAbD9eD0D60971565AA8510560ab41', service: 'CoW Settlement', role: 'settlement' }, // https://github.com/cowprotocol/contracts/blob/main/networks.json
  { chainId: 42161, address: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE', service: 'LI.FI Diamond', role: 'bridge' }, // https://github.com/lifinance/contracts/blob/main/deployments/arbitrum.json
  { chainId: 42161, address: '0x89c6340B1a1f4b25D36cd8B063D49045caF3f818', service: 'LI.FI Permit2 Proxy', role: 'bridge' }, // https://github.com/lifinance/contracts/blob/main/deployments/arbitrum.json
  { chainId: 42161, address: '0x6A000F20005980200259B80c5102003040001068', service: 'Velora Augustus v6.2', role: 'aggregator' }, // https://www.velora.xyz/docs/resources/chains-and-contracts
  { chainId: 42161, address: '0x0000000000bbF5c5Fd284e657F01Bd000933C96D', service: 'Velora Delta', role: 'settlement' }, // https://www.velora.xyz/docs/resources/chains-and-contracts
  { chainId: 42161, address: '0x216B4B4Ba9F3e719726886d34a177484278Bfcae', service: 'ParaSwap v5 TokenProxy', role: 'aggregator' }, // https://github.com/VeloraDEX/paraswap-dex-lib/blob/master/src/config.ts
  { chainId: 42161, address: '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5', service: 'KyberSwap Router V2', role: 'aggregator' }, // https://docs.kyberswap.com/developer-guide/aggregator-api/contracts
  { chainId: 42161, address: '0x6352a56caadC4F1E25CD6c75970Fa768A3304e64', service: 'OpenOcean Exchange V2', role: 'aggregator' }, // https://github.com/openocean-finance/OpenOceanExchangeV2/blob/main/README.md
  { chainId: 42161, address: '0x32226588378236Fd0c7c4053999F88aC0e5cAc77', service: 'PancakeSwap Smart Router', role: 'router' }, // https://developer.pancakeswap.finance/contracts/v3/addresses
  { chainId: 42161, address: '0xFE6508f0015C778Bdcc1fB5465bA5ebE224C9912', service: 'PancakeSwap Univ. Router', role: 'router' }, // https://developer.pancakeswap.finance/contracts/universal-router/addresses
  { chainId: 42161, address: '0x31c2F6fcFf4F8759b3Bd5Bf0e1084A055615c768', service: 'PancakeSwap Permit2', role: 'permit2' }, // https://developer.pancakeswap.finance/contracts/permit2/addresses
  { chainId: 42161, address: '0x8cFe327CEc66d1C090Dd72bd0FF11d690C33a2Eb', service: 'PancakeSwap V2 Router', role: 'router' }, // https://developer.pancakeswap.finance/contracts/v2/addresses
  { chainId: 42161, address: '0xAC4c6e212A361c968F1725b4d055b47E63F80b75', service: 'Sushi RedSnwapper', role: 'aggregator' }, // https://github.com/sushi-labs/sushi/blob/master/src/evm/config/features/red-snwapper.ts
  { chainId: 42161, address: '0xBA12222222228d8Ba445958a75a0704d566BF2C8', service: 'Balancer V2 Vault', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/arbitrum.json
  { chainId: 42161, address: '0xEAedc32a51c510d35ebC11088fD5fF2b47aACF2E', service: 'Balancer V3 Router', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/arbitrum.json
  { chainId: 42161, address: '0xaD89051bEd8d96f045E8912aE1672c6C0bF8a85E', service: 'Balancer V3 Batch Router', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/arbitrum.json
  { chainId: 42161, address: '0x794a61358D6845594F94dc1DB02A252b5b4814aD', service: 'Aave V3 Pool', role: 'lending' }, // https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Arbitrum.sol
  { chainId: 42161, address: '0x5283BEcEd7ADF6D003225C13896E536f2D4264FF', service: 'Aave V3 Native Gateway', role: 'lending' }, // https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Arbitrum.sol
  { chainId: 42161, address: '0x9c4ec768c28520B50860ea7a15bd7213a9fF58bf', service: 'Compound III USDC', role: 'lending' }, // https://github.com/compound-finance/comet/blob/main/deployments/arbitrum/usdc/roots.json
  { chainId: 42161, address: '0xbdE8F31D2DdDA895264e27DD990faB3DC87b372d', service: 'Compound III Bulker', role: 'position_manager' }, // https://github.com/compound-finance/comet/blob/main/deployments/arbitrum/usdc/roots.json
  { chainId: 42161, address: '0xe35e9842fceaCA96570B734083f4a58e8F7C5f2A', service: 'Across SpokePool', role: 'bridge' }, // https://github.com/across-protocol/contracts/blob/master/broadcast/deployed-addresses.json
  { chainId: 42161, address: '0xe8CDF27AcD73a434D661C84887215F7598e7d0d3', service: 'Stargate USDC Pool', role: 'bridge' }, // https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/technical-reference/mainnet-contracts
  { chainId: 42161, address: '0xcE8CcA271Ebc0533920C83d39F417ED6A0abB7D0', service: 'Stargate USDT Pool', role: 'bridge' }, // https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/technical-reference/mainnet-contracts
  { chainId: 42161, address: '0x888888888889758F76e7103c6CbF23ABbF58F946', service: 'Pendle Router V4', role: 'router' }, // https://github.com/pendle-finance/pendle-core-v2-public/blob/main/deployments/42161-core.json
  { chainId: 42161, address: '0x7452c558d45f8afC8c83dAe62C3f8A5BE19c71f6', service: 'GMX V2 Router', role: 'router' }, // https://docs.gmx.io/docs/api/contracts/addresses
  { chainId: 42161, address: '0x00000000000000ADc04C56Bf30aC9d3c0aAF14dC', service: 'OpenSea Seaport 1.5', role: 'nft_marketplace' }, // https://github.com/ProjectOpenSea/seaport/blob/main/README.md
  { chainId: 42161, address: '0x0000000000000068F116a894984e2DB1123eB395', service: 'OpenSea Seaport 1.6', role: 'nft_marketplace' }, // https://github.com/ProjectOpenSea/seaport/blob/main/README.md
  { chainId: 42161, address: '0x1E0049783F008A0085193E00003D00cd54003c71', service: 'OpenSea Conduit', role: 'nft_conduit' }, // https://github.com/ProjectOpenSea/seaport-js/blob/main/src/constants.ts
  // ── BNB Smart Chain (56) ──
  { chainId: 56, address: '0x000000000022D473030F116dDEE9F6B43aC78BA3', service: 'Uniswap Permit2', role: 'permit2' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 56, address: '0x4Dae2f939ACf50408e13d58534Ff8c2776d45265', service: 'Uniswap Universal Router', role: 'router' }, // https://github.com/Uniswap/sdks/blob/main/sdks/universal-router-sdk/src/utils/constants.ts
  { chainId: 56, address: '0x1906c1d672b88cD1B9aC7593301cA990F94Eae07', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 56, address: '0x8B844f885672f333Bc0042cB669255f93a4C1E6b', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 56, address: '0xDc264714F68d84CF29BC605589405E78bDBE7C9f', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 56, address: '0xB971eF87ede563556b2ED4b1C0b0019111Dd85d2', service: 'Uniswap SwapRouter02', role: 'router' }, // https://docs.uniswap.org/contracts/v3/reference/deployments/bnb-deployments
  { chainId: 56, address: '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24', service: 'Uniswap V2 Router', role: 'router' }, // https://docs.uniswap.org/contracts/v2/reference/smart-contracts/v2-deployments
  { chainId: 56, address: '0x00000000a55e50C71b70Db3C8B58749cd1E18eB2', service: 'UniswapX V3 Reactor', role: 'settlement' }, // https://github.com/Uniswap/UniswapX/blob/main/deployments.md
  { chainId: 56, address: '0x0000000000001fF3684f28c67538d4D072C22734', service: '0x AllowanceHolder', role: 'aggregator' }, // https://docs.0x.org/docs/core-concepts/contracts
  { chainId: 56, address: '0xDef1C0ded9bec7F1a1670819833240f027b25EfF', service: '0x Exchange Proxy', role: 'aggregator' }, // https://github.com/0xProject/protocol/blob/development/packages/contract-addresses/addresses.json
  { chainId: 56, address: '0x111111125421cA6dc452d289314280a0f8842A65', service: '1inch Router v6', role: 'aggregator' }, // https://github.com/1inch/limit-order-protocol/blob/master/README.md
  { chainId: 56, address: '0x1111111254EEB25477B68fb85Ed929f73A960582', service: '1inch Router v5', role: 'aggregator' }, // https://github.com/1inch/fusion-accounting/blob/main/src/constants.ts
  { chainId: 56, address: '0xC92E8bdf79f0507f65a392b0ab4667716BFE0110', service: 'CoW Vault Relayer', role: 'settlement' }, // https://github.com/cowprotocol/contracts/blob/main/networks.json
  { chainId: 56, address: '0x9008D19f58AAbD9eD0D60971565AA8510560ab41', service: 'CoW Settlement', role: 'settlement' }, // https://github.com/cowprotocol/contracts/blob/main/networks.json
  { chainId: 56, address: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE', service: 'LI.FI Diamond', role: 'bridge' }, // https://github.com/lifinance/contracts/blob/main/deployments/bsc.json
  { chainId: 56, address: '0x89c6340B1a1f4b25D36cd8B063D49045caF3f818', service: 'LI.FI Permit2 Proxy', role: 'bridge' }, // https://github.com/lifinance/contracts/blob/main/deployments/bsc.json
  { chainId: 56, address: '0x6A000F20005980200259B80c5102003040001068', service: 'Velora Augustus v6.2', role: 'aggregator' }, // https://www.velora.xyz/docs/resources/chains-and-contracts
  { chainId: 56, address: '0x0000000000bbF5c5Fd284e657F01Bd000933C96D', service: 'Velora Delta', role: 'settlement' }, // https://www.velora.xyz/docs/resources/chains-and-contracts
  { chainId: 56, address: '0x216B4B4Ba9F3e719726886d34a177484278Bfcae', service: 'ParaSwap v5 TokenProxy', role: 'aggregator' }, // https://github.com/VeloraDEX/paraswap-dex-lib/blob/master/src/config.ts
  { chainId: 56, address: '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5', service: 'KyberSwap Router V2', role: 'aggregator' }, // https://docs.kyberswap.com/developer-guide/aggregator-api/contracts
  { chainId: 56, address: '0x6868D319c8c9A78F7d39DC3602C5c917315132D7', service: 'KyberSwap Router V3', role: 'aggregator' }, // https://docs.kyberswap.com/developer-guide/aggregator-api/contracts
  { chainId: 56, address: '0x6352a56caadC4F1E25CD6c75970Fa768A3304e64', service: 'OpenOcean Exchange V2', role: 'aggregator' }, // https://github.com/openocean-finance/OpenOceanExchangeV2/blob/main/README.md
  { chainId: 56, address: '0x13f4EA83D0bd40E75C8222255bc855a974568Dd4', service: 'PancakeSwap Smart Router', role: 'router' }, // https://developer.pancakeswap.finance/contracts/v3/addresses
  { chainId: 56, address: '0xd9C500DfF816a1Da21A48A732d3498Bf09dc9AEB', service: 'PancakeSwap Univ. Router', role: 'router' }, // https://developer.pancakeswap.finance/contracts/universal-router/addresses
  { chainId: 56, address: '0x1A0A18AC4BECDDbd6389559687d1A73d8927E416', service: 'PancakeSwap Univ. Router', role: 'router' }, // https://developer.pancakeswap.finance/contracts/universal-router/addresses
  { chainId: 56, address: '0x31c2F6fcFf4F8759b3Bd5Bf0e1084A055615c768', service: 'PancakeSwap Permit2', role: 'permit2' }, // https://developer.pancakeswap.finance/contracts/permit2/addresses
  { chainId: 56, address: '0x10ED43C718714eb63d5aA57B78B54704E256024E', service: 'PancakeSwap V2 Router', role: 'router' }, // https://developer.pancakeswap.finance/contracts/v2/addresses
  { chainId: 56, address: '0xAC4c6e212A361c968F1725b4d055b47E63F80b75', service: 'Sushi RedSnwapper', role: 'aggregator' }, // https://github.com/sushi-labs/sushi/blob/master/src/evm/config/features/red-snwapper.ts
  { chainId: 56, address: '0xBA12222222228d8Ba445958a75a0704d566BF2C8', service: 'Balancer V2 Vault', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/bsc.json
  { chainId: 56, address: '0x6807dc923806fE8Fd134338EABCA509979a7e0cB', service: 'Aave V3 Pool', role: 'lending' }, // https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3BNB.sol
  { chainId: 56, address: '0x0c2C95b24529664fE55D4437D7A31175CFE6c4f7', service: 'Aave V3 Native Gateway', role: 'lending' }, // https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3BNB.sol
  { chainId: 56, address: '0x4e8E101924eDE233C13e2D8622DC8aED2872d505', service: 'Across SpokePool', role: 'bridge' }, // https://github.com/across-protocol/contracts/blob/master/broadcast/deployed-addresses.json
  { chainId: 56, address: '0x962Bd449E630b0d928f308Ce63f1A21F02576057', service: 'Stargate USDC Pool', role: 'bridge' }, // https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/technical-reference/mainnet-contracts
  { chainId: 56, address: '0x138EB30f73BC423c6455C53df6D89CB01d9eBc63', service: 'Stargate USDT Pool', role: 'bridge' }, // https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/technical-reference/mainnet-contracts
  { chainId: 56, address: '0x888888888889758F76e7103c6CbF23ABbF58F946', service: 'Pendle Router V4', role: 'router' }, // https://github.com/pendle-finance/pendle-core-v2-public/blob/main/deployments/56-core.json
  { chainId: 56, address: '0x00000000000000ADc04C56Bf30aC9d3c0aAF14dC', service: 'OpenSea Seaport 1.5', role: 'nft_marketplace' }, // https://github.com/ProjectOpenSea/seaport/blob/main/README.md
  { chainId: 56, address: '0x0000000000000068F116a894984e2DB1123eB395', service: 'OpenSea Seaport 1.6', role: 'nft_marketplace' }, // https://github.com/ProjectOpenSea/seaport/blob/main/README.md
  { chainId: 56, address: '0x1E0049783F008A0085193E00003D00cd54003c71', service: 'OpenSea Conduit', role: 'nft_conduit' }, // https://github.com/ProjectOpenSea/seaport-js/blob/main/src/constants.ts
  // ── Optimism (10) ──
  { chainId: 10, address: '0x000000000022D473030F116dDEE9F6B43aC78BA3', service: 'Uniswap Permit2', role: 'permit2' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 10, address: '0xCb1355ff08Ab38bBCE60111F1bb2B784bE25D7e8', service: 'Uniswap Universal Router', role: 'router' }, // https://github.com/Uniswap/sdks/blob/main/sdks/universal-router-sdk/src/utils/constants.ts
  { chainId: 10, address: '0x851116D9223fabED8E56C0E6b8Ad0c31d98B3507', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 10, address: '0x8B844f885672f333Bc0042cB669255f93a4C1E6b', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 10, address: '0xC09255D86DB563cBc11C2fCf4a0C512e160111B4', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 10, address: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45', service: 'Uniswap SwapRouter02', role: 'router' }, // https://docs.uniswap.org/contracts/v3/reference/deployments/optimism-deployments
  { chainId: 10, address: '0xE592427A0AEce92De3Edee1F18E0157C05861564', service: 'Uniswap V3 SwapRouter', role: 'router' }, // https://docs.uniswap.org/contracts/v3/reference/deployments/optimism-deployments
  { chainId: 10, address: '0x4A7b5Da61326A6379179b40d00F57E5bbDC962c2', service: 'Uniswap V2 Router', role: 'router' }, // https://docs.uniswap.org/contracts/v2/reference/smart-contracts/v2-deployments
  { chainId: 10, address: '0x000000000923439A92daE8930613568824108631', service: 'UniswapX V3 Reactor', role: 'settlement' }, // https://github.com/Uniswap/UniswapX/blob/main/deployments.md
  { chainId: 10, address: '0x0000000000001fF3684f28c67538d4D072C22734', service: '0x AllowanceHolder', role: 'aggregator' }, // https://docs.0x.org/docs/core-concepts/contracts
  { chainId: 10, address: '0xDEF1ABE32c034e558Cdd535791643C58a13aCC10', service: '0x Exchange Proxy', role: 'aggregator' }, // https://github.com/0xProject/protocol/blob/development/packages/contract-addresses/addresses.json
  { chainId: 10, address: '0x111111125421cA6dc452d289314280a0f8842A65', service: '1inch Router v6', role: 'aggregator' }, // https://github.com/1inch/limit-order-protocol/blob/master/README.md
  { chainId: 10, address: '0x1111111254EEB25477B68fb85Ed929f73A960582', service: '1inch Router v5', role: 'aggregator' }, // https://github.com/1inch/fusion-accounting/blob/main/src/constants.ts
  { chainId: 10, address: '0xC92E8bdf79f0507f65a392b0ab4667716BFE0110', service: 'CoW Vault Relayer', role: 'settlement' }, // https://github.com/cowprotocol/contracts/blob/main/networks.json
  { chainId: 10, address: '0x9008D19f58AAbD9eD0D60971565AA8510560ab41', service: 'CoW Settlement', role: 'settlement' }, // https://github.com/cowprotocol/contracts/blob/main/networks.json
  { chainId: 10, address: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE', service: 'LI.FI Diamond', role: 'bridge' }, // https://github.com/lifinance/contracts/blob/main/deployments/optimism.json
  { chainId: 10, address: '0x89c6340B1a1f4b25D36cd8B063D49045caF3f818', service: 'LI.FI Permit2 Proxy', role: 'bridge' }, // https://github.com/lifinance/contracts/blob/main/deployments/optimism.json
  { chainId: 10, address: '0x6A000F20005980200259B80c5102003040001068', service: 'Velora Augustus v6.2', role: 'aggregator' }, // https://www.velora.xyz/docs/resources/chains-and-contracts
  { chainId: 10, address: '0x0000000000bbF5c5Fd284e657F01Bd000933C96D', service: 'Velora Delta', role: 'settlement' }, // https://www.velora.xyz/docs/resources/chains-and-contracts
  { chainId: 10, address: '0x216B4B4Ba9F3e719726886d34a177484278Bfcae', service: 'ParaSwap v5 TokenProxy', role: 'aggregator' }, // https://github.com/VeloraDEX/paraswap-dex-lib/blob/master/src/config.ts
  { chainId: 10, address: '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5', service: 'KyberSwap Router V2', role: 'aggregator' }, // https://docs.kyberswap.com/developer-guide/aggregator-api/contracts
  { chainId: 10, address: '0x6352a56caadC4F1E25CD6c75970Fa768A3304e64', service: 'OpenOcean Exchange V2', role: 'aggregator' }, // https://github.com/openocean-finance/OpenOceanExchangeV2/blob/main/README.md
  { chainId: 10, address: '0xAC4c6e212A361c968F1725b4d055b47E63F80b75', service: 'Sushi RedSnwapper', role: 'aggregator' }, // https://github.com/sushi-labs/sushi/blob/master/src/evm/config/features/red-snwapper.ts
  { chainId: 10, address: '0xBA12222222228d8Ba445958a75a0704d566BF2C8', service: 'Balancer V2 Vault', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/optimism.json
  { chainId: 10, address: '0xe2fa4e1d17725e72dcdAfe943Ecf45dF4B9E285b', service: 'Balancer V3 Router', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/optimism.json
  { chainId: 10, address: '0xaD89051bEd8d96f045E8912aE1672c6C0bF8a85E', service: 'Balancer V3 Batch Router', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/optimism.json
  { chainId: 10, address: '0x794a61358D6845594F94dc1DB02A252b5b4814aD', service: 'Aave V3 Pool', role: 'lending' }, // https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Optimism.sol
  { chainId: 10, address: '0x5f2508cAE9923b02316254026CD43d7902866725', service: 'Aave V3 Native Gateway', role: 'lending' }, // https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Optimism.sol
  { chainId: 10, address: '0x2e44e174f7D53F0212823acC11C01A11d58c5bCB', service: 'Compound III USDC', role: 'lending' }, // https://github.com/compound-finance/comet/blob/main/deployments/optimism/usdc/roots.json
  { chainId: 10, address: '0xcb3643CC8294B23171272845473dEc49739d4Ba3', service: 'Compound III Bulker', role: 'position_manager' }, // https://github.com/compound-finance/comet/blob/main/deployments/optimism/usdc/roots.json
  { chainId: 10, address: '0x6f26Bf09B1C792e3228e5467807a900A503c0281', service: 'Across SpokePool', role: 'bridge' }, // https://github.com/across-protocol/contracts/blob/master/broadcast/deployed-addresses.json
  { chainId: 10, address: '0xcE8CcA271Ebc0533920C83d39F417ED6A0abB7D0', service: 'Stargate USDC Pool', role: 'bridge' }, // https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/technical-reference/mainnet-contracts
  { chainId: 10, address: '0x19cFCE47eD54a88614648DC3f19A5980097007dD', service: 'Stargate USDT Pool', role: 'bridge' }, // https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/technical-reference/mainnet-contracts
  { chainId: 10, address: '0xa062aE8A9c5e11aaA026fc2670B0D65cCc8B2858', service: 'Velodrome V2 Router', role: 'router' }, // https://github.com/velodrome-finance/contracts/blob/main/README.md
  { chainId: 10, address: '0x888888888889758F76e7103c6CbF23ABbF58F946', service: 'Pendle Router V4', role: 'router' }, // https://github.com/pendle-finance/pendle-core-v2-public/blob/main/deployments/10-core.json
  { chainId: 10, address: '0x00000000000000ADc04C56Bf30aC9d3c0aAF14dC', service: 'OpenSea Seaport 1.5', role: 'nft_marketplace' }, // https://github.com/ProjectOpenSea/seaport/blob/main/README.md
  { chainId: 10, address: '0x0000000000000068F116a894984e2DB1123eB395', service: 'OpenSea Seaport 1.6', role: 'nft_marketplace' }, // https://github.com/ProjectOpenSea/seaport/blob/main/README.md
  { chainId: 10, address: '0x1E0049783F008A0085193E00003D00cd54003c71', service: 'OpenSea Conduit', role: 'nft_conduit' }, // https://github.com/ProjectOpenSea/seaport-js/blob/main/src/constants.ts
  // ── Avalanche C-Chain (43114) ──
  { chainId: 43114, address: '0x000000000022D473030F116dDEE9F6B43aC78BA3', service: 'Uniswap Permit2', role: 'permit2' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 43114, address: '0x4Dae2f939ACf50408e13d58534Ff8c2776d45265', service: 'Uniswap Universal Router', role: 'router' }, // https://github.com/Uniswap/sdks/blob/main/sdks/universal-router-sdk/src/utils/constants.ts
  { chainId: 43114, address: '0x94b75331AE8d42C1b61065089B7d48FE14aA73b7', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 43114, address: '0x8B844f885672f333Bc0042cB669255f93a4C1E6b', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 43114, address: '0x661E93cca42AfacB172121EF892830cA3b70F08d', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 43114, address: '0xbb00FF08d01D300023C629E8fFfFcb65A5a578cE', service: 'Uniswap SwapRouter02', role: 'router' }, // https://docs.uniswap.org/contracts/v3/reference/deployments/avax-deployments
  { chainId: 43114, address: '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24', service: 'Uniswap V2 Router', role: 'router' }, // https://docs.uniswap.org/contracts/v2/reference/smart-contracts/v2-deployments
  { chainId: 43114, address: '0x00000000862cCF095823fc7576Fa6C7e6b7385ef', service: 'UniswapX V3 Reactor', role: 'settlement' }, // https://github.com/Uniswap/UniswapX/blob/main/deployments.md
  { chainId: 43114, address: '0x0000000000001fF3684f28c67538d4D072C22734', service: '0x AllowanceHolder', role: 'aggregator' }, // https://docs.0x.org/docs/core-concepts/contracts
  { chainId: 43114, address: '0xDef1C0ded9bec7F1a1670819833240f027b25EfF', service: '0x Exchange Proxy', role: 'aggregator' }, // https://github.com/0xProject/protocol/blob/development/packages/contract-addresses/addresses.json
  { chainId: 43114, address: '0x111111125421cA6dc452d289314280a0f8842A65', service: '1inch Router v6', role: 'aggregator' }, // https://github.com/1inch/limit-order-protocol/blob/master/README.md
  { chainId: 43114, address: '0x1111111254EEB25477B68fb85Ed929f73A960582', service: '1inch Router v5', role: 'aggregator' }, // https://github.com/1inch/fusion-accounting/blob/main/src/constants.ts
  { chainId: 43114, address: '0xC92E8bdf79f0507f65a392b0ab4667716BFE0110', service: 'CoW Vault Relayer', role: 'settlement' }, // https://github.com/cowprotocol/contracts/blob/main/networks.json
  { chainId: 43114, address: '0x9008D19f58AAbD9eD0D60971565AA8510560ab41', service: 'CoW Settlement', role: 'settlement' }, // https://github.com/cowprotocol/contracts/blob/main/networks.json
  { chainId: 43114, address: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE', service: 'LI.FI Diamond', role: 'bridge' }, // https://github.com/lifinance/contracts/blob/main/deployments/avalanche.json
  { chainId: 43114, address: '0x89c6340B1a1f4b25D36cd8B063D49045caF3f818', service: 'LI.FI Permit2 Proxy', role: 'bridge' }, // https://github.com/lifinance/contracts/blob/main/deployments/avalanche.json
  { chainId: 43114, address: '0x6A000F20005980200259B80c5102003040001068', service: 'Velora Augustus v6.2', role: 'aggregator' }, // https://www.velora.xyz/docs/resources/chains-and-contracts
  { chainId: 43114, address: '0x216B4B4Ba9F3e719726886d34a177484278Bfcae', service: 'ParaSwap v5 TokenProxy', role: 'aggregator' }, // https://github.com/VeloraDEX/paraswap-dex-lib/blob/master/src/config.ts
  { chainId: 43114, address: '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5', service: 'KyberSwap Router V2', role: 'aggregator' }, // https://docs.kyberswap.com/developer-guide/aggregator-api/contracts
  { chainId: 43114, address: '0x6352a56caadC4F1E25CD6c75970Fa768A3304e64', service: 'OpenOcean Exchange V2', role: 'aggregator' }, // https://github.com/openocean-finance/OpenOceanExchangeV2/blob/main/README.md
  { chainId: 43114, address: '0xAC4c6e212A361c968F1725b4d055b47E63F80b75', service: 'Sushi RedSnwapper', role: 'aggregator' }, // https://github.com/sushi-labs/sushi/blob/master/src/evm/config/features/red-snwapper.ts
  { chainId: 43114, address: '0xBA12222222228d8Ba445958a75a0704d566BF2C8', service: 'Balancer V2 Vault', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/avalanche.json
  { chainId: 43114, address: '0xF39CA6ede9BF7820a952b52f3c94af526bAB9015', service: 'Balancer V3 Router', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/avalanche.json
  { chainId: 43114, address: '0xc9b36096f5201ea332Db35d6D195774ea0D5988f', service: 'Balancer V3 Batch Router', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/avalanche.json
  { chainId: 43114, address: '0x794a61358D6845594F94dc1DB02A252b5b4814aD', service: 'Aave V3 Pool', role: 'lending' }, // https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Avalanche.sol
  { chainId: 43114, address: '0x2825cE5921538d17cc15Ae00a8B24fF759C6CDaE', service: 'Aave V3 Native Gateway', role: 'lending' }, // https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Avalanche.sol
  { chainId: 43114, address: '0xFE9D541c92E4e90437C7152A00244886dE37a658', service: 'Across SpokePool', role: 'bridge' }, // https://github.com/across-protocol/contracts/blob/master/broadcast/deployed-addresses.json
  { chainId: 43114, address: '0x5634c4a5FEd09819E3c46D86A965Dd9447d86e47', service: 'Stargate USDC Pool', role: 'bridge' }, // https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/technical-reference/mainnet-contracts
  { chainId: 43114, address: '0x12dC9256Acc9895B076f6638D628382881e62CeE', service: 'Stargate USDT Pool', role: 'bridge' }, // https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/technical-reference/mainnet-contracts
  { chainId: 43114, address: '0xb4315e873dBcf96Ffd0acd8EA43f689D8c20fB30', service: 'LFJ LB Router v2.1', role: 'router' }, // https://github.com/lfj-gg/joe-sdks/blob/main/packages/v2/src/constants/v2Addrs.ts
  { chainId: 43114, address: '0x18556DA13313f3532c54711497A8FedAC273220E', service: 'LFJ LB Router v2.2', role: 'router' }, // https://github.com/lfj-gg/joe-sdks/blob/main/packages/v2/src/constants/v2Addrs.ts
  { chainId: 43114, address: '0x820F5FfC5b525cD4d88Cd91aCf2c28F16530Cc68', service: 'GMX V2 Router', role: 'router' }, // https://docs.gmx.io/docs/api/contracts/addresses
  { chainId: 43114, address: '0x00000000000000ADc04C56Bf30aC9d3c0aAF14dC', service: 'OpenSea Seaport 1.5', role: 'nft_marketplace' }, // https://github.com/ProjectOpenSea/seaport/blob/main/README.md
  { chainId: 43114, address: '0x0000000000000068F116a894984e2DB1123eB395', service: 'OpenSea Seaport 1.6', role: 'nft_marketplace' }, // https://github.com/ProjectOpenSea/seaport/blob/main/README.md
  { chainId: 43114, address: '0x1E0049783F008A0085193E00003D00cd54003c71', service: 'OpenSea Conduit', role: 'nft_conduit' }, // https://github.com/ProjectOpenSea/seaport-js/blob/main/src/constants.ts
  // ── Base (8453) ──
  { chainId: 8453, address: '0x000000000022D473030F116dDEE9F6B43aC78BA3', service: 'Uniswap Permit2', role: 'permit2' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 8453, address: '0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD', service: 'Uniswap Universal Router', role: 'router' }, // https://github.com/Uniswap/sdks/blob/main/sdks/universal-router-sdk/src/utils/constants.ts
  { chainId: 8453, address: '0x6fF5693b99212Da76ad316178A184AB56D299b43', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 8453, address: '0xFdf682F51FE81Aa4898F0AE2163d8A55c127fbC7', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 8453, address: '0xd6145b2D3F379919E8CdEda7B97e37c4b2Ca9c40', service: 'Uniswap Universal Router', role: 'router' }, // https://docs.uniswap.org/contracts/v4/deployments
  { chainId: 8453, address: '0xBE2257d1aAfBE6B73F67A9ac971C2F0B344Bb3c5', service: 'Uniswap Universal Router', role: 'router' }, // https://github.com/Uniswap/sdks/blob/main/sdks/universal-router-sdk/src/utils/constants.ts
  { chainId: 8453, address: '0x2626664c2603336E57B271c5C0b26F421741e481', service: 'Uniswap SwapRouter02', role: 'router' }, // https://docs.uniswap.org/contracts/v3/reference/deployments/base-deployments
  { chainId: 8453, address: '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24', service: 'Uniswap V2 Router', role: 'router' }, // https://docs.uniswap.org/contracts/v2/reference/smart-contracts/v2-deployments
  { chainId: 8453, address: '0x000000001Ec5656dcdB24D90DFa42742738De729', service: 'UniswapX Prio. Reactor', role: 'settlement' }, // https://github.com/Uniswap/UniswapX/blob/main/README.md
  { chainId: 8453, address: '0x000000008a8330B5d1F43A62Bf4C673A49f27ba0', service: 'UniswapX V3 Reactor', role: 'settlement' }, // https://github.com/Uniswap/UniswapX/blob/main/deployments.md
  { chainId: 8453, address: '0x0000000000001fF3684f28c67538d4D072C22734', service: '0x AllowanceHolder', role: 'aggregator' }, // https://docs.0x.org/docs/core-concepts/contracts
  { chainId: 8453, address: '0xDef1C0ded9bec7F1a1670819833240f027b25EfF', service: '0x Exchange Proxy', role: 'aggregator' }, // https://github.com/0xProject/protocol/blob/development/packages/contract-addresses/addresses.json
  { chainId: 8453, address: '0x111111125421cA6dc452d289314280a0f8842A65', service: '1inch Router v6', role: 'aggregator' }, // https://github.com/1inch/limit-order-protocol/blob/master/README.md
  { chainId: 8453, address: '0x1111111254EEB25477B68fb85Ed929f73A960582', service: '1inch Router v5', role: 'aggregator' }, // https://github.com/1inch/fusion-accounting/blob/main/src/constants.ts
  { chainId: 8453, address: '0xC92E8bdf79f0507f65a392b0ab4667716BFE0110', service: 'CoW Vault Relayer', role: 'settlement' }, // https://github.com/cowprotocol/contracts/blob/main/networks.json
  { chainId: 8453, address: '0x9008D19f58AAbD9eD0D60971565AA8510560ab41', service: 'CoW Settlement', role: 'settlement' }, // https://github.com/cowprotocol/contracts/blob/main/networks.json
  { chainId: 8453, address: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE', service: 'LI.FI Diamond', role: 'bridge' }, // https://github.com/lifinance/contracts/blob/main/deployments/base.json
  { chainId: 8453, address: '0x89c6340B1a1f4b25D36cd8B063D49045caF3f818', service: 'LI.FI Permit2 Proxy', role: 'bridge' }, // https://github.com/lifinance/contracts/blob/main/deployments/base.json
  { chainId: 8453, address: '0x6A000F20005980200259B80c5102003040001068', service: 'Velora Augustus v6.2', role: 'aggregator' }, // https://www.velora.xyz/docs/resources/chains-and-contracts
  { chainId: 8453, address: '0x0000000000bbF5c5Fd284e657F01Bd000933C96D', service: 'Velora Delta', role: 'settlement' }, // https://www.velora.xyz/docs/resources/chains-and-contracts
  { chainId: 8453, address: '0x93aAAe79a53759cD164340E4C8766E4Db5331cD7', service: 'ParaSwap v5 TokenProxy', role: 'aggregator' }, // https://github.com/VeloraDEX/paraswap-dex-lib/blob/master/src/config.ts
  { chainId: 8453, address: '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5', service: 'KyberSwap Router V2', role: 'aggregator' }, // https://docs.kyberswap.com/developer-guide/aggregator-api/contracts
  { chainId: 8453, address: '0x6868D319c8c9A78F7d39DC3602C5c917315132D7', service: 'KyberSwap Router V3', role: 'aggregator' }, // https://docs.kyberswap.com/developer-guide/aggregator-api/contracts
  { chainId: 8453, address: '0x6352a56caadC4F1E25CD6c75970Fa768A3304e64', service: 'OpenOcean Exchange V2', role: 'aggregator' }, // https://github.com/openocean-finance/OpenOceanExchangeV2/blob/main/README.md
  { chainId: 8453, address: '0x678Aa4bF4E210cf2166753e054d5b7c31cc7fa86', service: 'PancakeSwap Smart Router', role: 'router' }, // https://developer.pancakeswap.finance/contracts/v3/addresses
  { chainId: 8453, address: '0xd9C500DfF816a1Da21A48A732d3498Bf09dc9AEB', service: 'PancakeSwap Univ. Router', role: 'router' }, // https://developer.pancakeswap.finance/contracts/universal-router/addresses
  { chainId: 8453, address: '0xFE6508f0015C778Bdcc1fB5465bA5ebE224C9912', service: 'PancakeSwap Univ. Router', role: 'router' }, // https://developer.pancakeswap.finance/contracts/universal-router/addresses
  { chainId: 8453, address: '0x31c2F6fcFf4F8759b3Bd5Bf0e1084A055615c768', service: 'PancakeSwap Permit2', role: 'permit2' }, // https://developer.pancakeswap.finance/contracts/permit2/addresses
  { chainId: 8453, address: '0x8cFe327CEc66d1C090Dd72bd0FF11d690C33a2Eb', service: 'PancakeSwap V2 Router', role: 'router' }, // https://developer.pancakeswap.finance/contracts/v2/addresses
  { chainId: 8453, address: '0xAC4c6e212A361c968F1725b4d055b47E63F80b75', service: 'Sushi RedSnwapper', role: 'aggregator' }, // https://github.com/sushi-labs/sushi/blob/master/src/evm/config/features/red-snwapper.ts
  { chainId: 8453, address: '0xBA12222222228d8Ba445958a75a0704d566BF2C8', service: 'Balancer V2 Vault', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/base.json
  { chainId: 8453, address: '0x3f170631ed9821Ca51A59D996aB095162438DC10', service: 'Balancer V3 Router', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/base.json
  { chainId: 8453, address: '0x85a80afee867aDf27B50BdB7b76DA70f1E853062', service: 'Balancer V3 Batch Router', role: 'router' }, // https://github.com/balancer/balancer-deployments/blob/master/addresses/base.json
  { chainId: 8453, address: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5', service: 'Aave V3 Pool', role: 'lending' }, // https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Base.sol
  { chainId: 8453, address: '0xa0d9C1E9E48Ca30c8d8C3B5D69FF5dc1f6DFfC24', service: 'Aave V3 Native Gateway', role: 'lending' }, // https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Base.sol
  { chainId: 8453, address: '0xb125E6687d4313864e53df431d5425969c15Eb2F', service: 'Compound III USDC', role: 'lending' }, // https://github.com/compound-finance/comet/blob/main/deployments/base/usdc/roots.json
  { chainId: 8453, address: '0x78D0677032A35c63D142a48A2037048871212a8C', service: 'Compound III Bulker', role: 'position_manager' }, // https://github.com/compound-finance/comet/blob/main/deployments/base/usdc/roots.json
  { chainId: 8453, address: '0x09aea4b2242abC8bb4BB78D537A67a245A7bEC64', service: 'Across SpokePool', role: 'bridge' }, // https://github.com/across-protocol/contracts/blob/master/broadcast/deployed-addresses.json
  { chainId: 8453, address: '0x27a16dc786820B16E5c9028b75B99F6f604b5d26', service: 'Stargate USDC Pool', role: 'bridge' }, // https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/technical-reference/mainnet-contracts
  { chainId: 8453, address: '0xcF77a3Ba9A5CA399B7c97c74d54e5b1Beb874E43', service: 'Aerodrome Router', role: 'router' }, // https://github.com/aerodrome-finance/contracts/blob/main/README.md
  { chainId: 8453, address: '0x888888888889758F76e7103c6CbF23ABbF58F946', service: 'Pendle Router V4', role: 'router' }, // https://github.com/pendle-finance/pendle-core-v2-public/blob/main/deployments/8453-core.json
  { chainId: 8453, address: '0x00000000000000ADc04C56Bf30aC9d3c0aAF14dC', service: 'OpenSea Seaport 1.5', role: 'nft_marketplace' }, // https://github.com/ProjectOpenSea/seaport/blob/main/README.md
  { chainId: 8453, address: '0x0000000000000068F116a894984e2DB1123eB395', service: 'OpenSea Seaport 1.6', role: 'nft_marketplace' }, // https://github.com/ProjectOpenSea/seaport/blob/main/README.md
  { chainId: 8453, address: '0x1E0049783F008A0085193E00003D00cd54003c71', service: 'OpenSea Conduit', role: 'nft_conduit' }, // https://github.com/ProjectOpenSea/seaport-js/blob/main/src/constants.ts
  // ── Sepolia (11155111) ──
  { chainId: 11155111, address: '0x000000000022D473030F116dDEE9F6B43aC78BA3', service: 'Uniswap Permit2', role: 'permit2' }, // https://docs.uniswap.org/contracts/v4/deployments
  // ── Polygon Amoy (80002) ──
  { chainId: 80002, address: '0x000000000022D473030F116dDEE9F6B43aC78BA3', service: 'Uniswap Permit2', role: 'permit2' }, // https://docs.uniswap.org/contracts/permit2/overview
  // ── Arbitrum Sepolia (421614) ──
  { chainId: 421614, address: '0x000000000022D473030F116dDEE9F6B43aC78BA3', service: 'Uniswap Permit2', role: 'permit2' }, // https://docs.uniswap.org/contracts/v4/deployments
  // ── BSC testnet (97) ──
  { chainId: 97, address: '0x000000000022D473030F116dDEE9F6B43aC78BA3', service: 'Uniswap Permit2', role: 'permit2' }, // https://docs.uniswap.org/contracts/permit2/overview
  // ── OP Sepolia (11155420) ──
  { chainId: 11155420, address: '0x000000000022D473030F116dDEE9F6B43aC78BA3', service: 'Uniswap Permit2', role: 'permit2' }, // https://docs.uniswap.org/contracts/v3/reference/deployments/optimism-deployments
  // ── Avalanche Fuji (43113) ──
  { chainId: 43113, address: '0x000000000022D473030F116dDEE9F6B43aC78BA3', service: 'Uniswap Permit2', role: 'permit2' }, // https://docs.uniswap.org/contracts/permit2/overview
  // ── Base Sepolia (84532) ──
  { chainId: 84532, address: '0x000000000022D473030F116dDEE9F6B43aC78BA3', service: 'Uniswap Permit2', role: 'permit2' }, // https://docs.uniswap.org/contracts/v4/deployments
] as const

const keyOf = (chainId: number, address: string): string => `${chainId}:${address.toLowerCase()}`
const BY_KEY: ReadonlyMap<string, VerifiedContract> = new Map(VERIFIED_CONTRACTS.map((c) => [keyOf(c.chainId, c.address), c]))

/**
 * The wallet's own contracts (RiskRegistry.internalContracts — its gas-less relayer, say), matched by address on any
 * chain: a deterministic deployment puts the same contract at the same address, and the wider match is the safe one.
 * Only the wallet itself uses them: a site never needs one.
 */
export function isInternalContract(reg: RiskRegistry, address: string | null): boolean {
  if (address === null) return false
  const target = address.toLowerCase()
  return reg.internalContracts.some((a) => a !== '' && a.toLowerCase() === target)
}

/**
 * The verified service at `address` on `chainId`; null when there is none or the chain is unknown. The engine checks the
 * wallet's own contracts first (isInternalContract): one of them is never a verified service.
 */
export function verifiedServiceOf(chainId: number | null, address: string | null): VerifiedService | null {
  if (chainId === null || address === null) return null
  const entry = BY_KEY.get(keyOf(chainId, address))
  return entry === undefined ? null : { service: entry.service, role: entry.role }
}

/**
 * A service's own order forwarder: an order signed for `verifyingContract` may pay `forwarder` instead of
 * the wallet — it takes the order's fees and sends the rest on to a receiver written where the wallet cannot read it (1inch
 * Fusion: the order's extension, which the signature binds only by a hash in its salt). By its address alone it is
 * anyone's: a site can write its own receiver there. Calm only on the service's own app, as the app attests it — its
 * exact hosts, never a subdomain: 1inch.com and 1inch.io carry ~90 names, some run by third parties (a feedback board,
 * newsletters, GitHub Pages, preview deploys), and only 1inch.com serves the app (app.1inch.io, 1inch.io and
 * www.1inch.com redirect to it). Checked 2026-10-25: code at the forwarder on the 7 mainnets (one CREATE3 address); fusion-sdk
 * `FusionOrder` (the receiver is the settlement extension when the order has fees or a surplus share); limit-order-protocol
 * `FeeTaker._postInteraction`.
 */
export type OrderForwarder = Readonly<{ service: string; forwarder: string; verifyingContract: string; chainIds: readonly number[]; hosts: readonly string[] }>

/** The only host serving 1inch's app (app.1inch.io, 1inch.io and www.1inch.com redirect to it). */
export const ONEINCH_APP_HOSTS: readonly string[] = ['1inch.com']

export const ORDER_FORWARDERS: readonly OrderForwarder[] = [
  {
    service: '1inch Fusion',
    forwarder: '0x2Ad5004c60e16E54d5007C80CE329Adde5B51Ef5',
    verifyingContract: '0x111111125421cA6dc452d289314280a0f8842A65',
    chainIds: [1, 10, 56, 137, 8453, 42161, 43114],
    hosts: ONEINCH_APP_HOSTS,
  },
]

/** The service forwarder an order on `verifyingContract` pays as `receiver`, when the site asking is that service's own. */
export function orderForwarderOf(p: Readonly<{ chainId: number; verifyingContract: string | null; receiver: string; attestedHost: string | null }>): OrderForwarder | null {
  const host = p.attestedHost
  if (host === null || p.verifyingContract === null) return null
  const contract = p.verifyingContract.toLowerCase()
  const receiver = p.receiver.toLowerCase()
  return (
    ORDER_FORWARDERS.find(
      (f) =>
        f.chainIds.includes(p.chainId) &&
        f.verifyingContract.toLowerCase() === contract &&
        f.forwarder.toLowerCase() === receiver &&
        f.hosts.includes(host),
    ) ?? null
  )
}

/**
 * A service's own app that asks for orders paying another address: CoW Swap writes there the deposit address
 * of a bridge for a cross-chain swap (NEAR Intents' 1Click — captured from swap.cow.fi 2026-10-29: Arbitrum → Base), or a
 * recipient the user typed. The wallet can tell neither which, nor where a deposit address sends it: a caution on the app's own
 * host as the app attests it, its exact host only; a site anywhere else writes its own address there.
 */
export type OrderSite = Readonly<{ service: string; verifyingContract: string; chainIds: readonly number[]; hosts: readonly string[] }>

export const ORDER_SITES: readonly OrderSite[] = [
  { service: 'CoW Swap', verifyingContract: '0x9008D19f58AAbD9eD0D60971565AA8510560ab41', chainIds: [1, 10, 56, 137, 8453, 42161, 43114], hosts: ['swap.cow.fi'] },
]

/** The service app an order on `verifyingContract` was asked for by, when the attested host is that app's own. */
export function orderSiteOf(p: Readonly<{ chainId: number; verifyingContract: string | null; attestedHost: string | null }>): OrderSite | null {
  const host = p.attestedHost
  if (host === null || p.verifyingContract === null) return null
  const contract = p.verifyingContract.toLowerCase()
  return ORDER_SITES.find((s) => s.chainIds.includes(p.chainId) && s.verifyingContract.toLowerCase() === contract && s.hosts.includes(host)) ?? null
}

/**
 * 1inch Fusion+ (cross-chain): the taker asset its orders sign on the source network stands for what arrives on the
 * other one — the token, the amount and the network are in the order's extension (`TRUE_ERC20`, @1inch/cross-chain-sdk
 * 2.2.4 `deployments.ts`: one address on the 7 mainnets; captured from 1inch.com 2026-10-29).
 */
export const FUSION_PLUS_TAKER_ASSET = '0xda0000d4000015a526378bb6fafc650cea5966f8'
/** Across's own app: the one site that asks for a depositor's speed-up of its own bridge. */
export const ACROSS_APP_HOSTS: readonly string[] = ['app.across.to']
/** 1inch's Limit Order Protocol v4, the verifying contract of its Fusion and Fusion+ orders. */
export const ONEINCH_LOP_V4 = '0x111111125421cA6dc452d289314280a0f8842A65'

/**
 * Velora Delta's Across bridge: the selector a Delta order's `bridge.protocolSelector` names for its current
 * AcrossBridgeModule, `bridgeWithAcross((address,address,address,uint256,bytes32,uint256,address,int8,bytes,bytes))`
 * (Arbitrum module 0xe5fB…c47b9, Sourcify exact match). It deposits to Across for the signed beneficiary, output token
 * and network, with the owner as depositor, less a relayer fee capped by the signed `maxRelayerFee`; with a
 * `multiCallHandler` (ETH and WETH), Across delivers to that handler, which forwards to the beneficiary.
 */
export const DELTA_ACROSS_BRIDGE = '0x2e09f389'

/**
 * Delta's other bridge modules, by their `bridgeWith*(BridgeContext)` selector (Sourcify ABIs of the modules installed
 * on Arbitrum's adapter, 2026-10-29): a bridge the wallet does not read (a caution). Any other selector is delegatecalled on
 * the adapter as well — any function of its 31 modules (fee claims, nonces…) — and is not a bridge.
 */
export const DELTA_OTHER_BRIDGES: ReadonlyMap<string, string> = new Map([
  ['0x01d4f1d4', 'CCTP'],
  ['0x8b64fd5e', 'Celer'],
  ['0x66ad5736', 'Mayan'],
  // bridgeWithRelay(BridgeContext): its module (0xCb20…5957, installed on the adapter) has no verified source.
  ['0xb8829306', 'Relay'],
  ['0x00d8512c', 'Stargate'],
])

/**
 * Across's MulticallHandler, by the network it delivers on: Across's own (deployed-addresses.json) and the earlier one
 * Velora names for WETH (its API, 2026-10-29) — Sourcify "MulticallHandler", one code each, eth_getCode 2026-10-29.
 */
export const ACROSS_MULTICALL_HANDLERS: ReadonlyMap<string, readonly number[]> = new Map([
  ['0x0f7ae28de1c8532170ad4ee566b5801485c13a0e', [1, 10, 56, 137, 8453, 42161]],
  ['0x924a9f036260ddd5808007e1aa95f08ed08aa569', [1, 10, 137, 8453, 42161]],
])

/**
 * The host of a site the app vouches for — the in-app browser's page origin, or a WalletConnect dApp's Verify-attested
 * origin — lowercase, without a port or a trailing dot; null for anything that is not an https URL.
 */
export function attestedHostOf(origin: string | null): string | null {
  if (origin === null || !/^https:\/\//i.test(origin)) return null
  try {
    const host = new URL(origin).hostname.toLowerCase().replace(/\.$/, '')
    return host === '' ? null : host
  } catch {
    return null
  }
}

/** Whether `address` is a Permit2 contract on `chainId` (Uniswap's; PancakeSwap's where listed). */
export function isPermit2Contract(chainId: number | null, address: string | null): boolean {
  return verifiedServiceOf(chainId, address)?.role === 'permit2'
}
