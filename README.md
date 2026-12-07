# @vexowallet/tx-risk

Tell the user what a dApp request really grants **before** they sign it — and how worried to be.

`@vexowallet/tx-risk` reads an EVM `eth_sendTransaction`, an EIP-712 typed-data signature or a serialized Solana
transaction the way the signer will sign it, and returns a risk level (`info`, `caution`, `critical`) with findings
written for people: who gets the power to move which funds, how much, until when, and whether that someone is a
verified service. It is the engine behind the approval screens of [Vexo Wallet](https://vexowallet.com) on desktop and
mobile (WalletConnect and the in-app dApp browser).

## Why it matters

Most wallet drains do not steal a key. The user signs something:

- an `approve` for an unlimited amount to a contract that is not the service it claims to be;
- `setApprovalForAll` over a whole NFT collection;
- a **signature** — Permit, Permit2, a Seaport listing, a swap order — that costs no gas, shows no transaction, and is
  enough for the attacker to take the funds later;
- a "claim" that sends ETH to an unknown contract, a Safe transaction that swaps its owners, a batch that hides an
  operator grant in its 33rd call, a Solana instruction that hands over a token account.

Wallets usually show raw hex or a decoded function name. This library turns the request into the sentence the user
needs ("Lets 0x…dEaD move ALL your USDC from your wallet, with no end date") and a level the screen can act on (red,
a confirm box, a delay before Approve).

## Install

```sh
npm install @vexowallet/tx-risk
```

ESM only, Node.js 18 or later, browsers and React Native. Runtime dependencies: `ethers` v6, `zod` v4, `bs58` v5. No
network calls: everything is computed from the request and the data you pass in.

## Usage

The engine knows only what your wallet tells it: you implement a small `RiskRegistry` over your own network and
token lists. Return only tokens your wallet ships — never one a user added from an airdrop, whose symbol and price id
its creator chose.

```js
import { assessEvmRequest } from '@vexowallet/tx-risk'

// Your wallet's own registry: only the networks and tokens it ships.
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'
const registry = {
  // How the findings name your wallet: "Acme Wallet does not recognise this contract".
  walletName: 'Acme Wallet',
  evmNetwork: (chainId) =>
    chainId === 1 ? { name: 'Ethereum', testnet: false, nativeSymbol: 'ETH', nativeCoingeckoId: 'ethereum' } : null,
  evmToken: (chainId, address) =>
    chainId === 1 && address.toLowerCase() === USDC.toLowerCase()
      ? { symbol: 'USDC', decimals: 6, stablecoin: true, coingeckoId: 'usd-coin' }
      : null,
  solanaToken: () => null,
  internalContracts: [],
}

const WALLET = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94'
const UNKNOWN_SPENDER = '0x000000000000000000000000000000000000dEaD'
const word = (hex) => hex.replace(/^0x/, '').toLowerCase().padStart(64, '0')
const request = { chainId: 1, walletAddress: WALLET, prices: {}, origin: [], attestedHost: null, registry }

// 1. eth_sendTransaction: USDC.approve(UNKNOWN_SPENDER, 2^256 - 1)
const approval = assessEvmRequest({
  ...request,
  method: 'eth_sendTransaction',
  params: [{ from: WALLET, to: USDC, data: '0x095ea7b3' + word(UNKNOWN_SPENDER) + 'f'.repeat(64) }],
})
console.log(JSON.stringify(approval, null, 2))

// 2. eth_signTypedData_v4: a Permit2 PermitSingle for all of your USDC, forever, to Uniswap's Universal Router
const permit2 = {
  domain: { name: 'Permit2', chainId: 1, verifyingContract: '0x000000000022D473030F116dDEE9F6B43aC78BA3' },
  primaryType: 'PermitSingle',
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
  message: {
    details: { token: USDC, amount: ((1n << 160n) - 1n).toString(), expiration: ((1n << 48n) - 1n).toString(), nonce: '0' },
    spender: '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af',
    sigDeadline: '1893456000',
  },
}
const signature = assessEvmRequest({ ...request, method: 'eth_signTypedData_v4', params: [WALLET, JSON.stringify(permit2)] })
console.log(JSON.stringify(signature, null, 2))
```

The unlimited ERC-20 approval to a contract no list knows:

```json
{
  "level": "critical",
  "findings": [
    {
      "code": "unverified_grant",
      "level": "critical",
      "headline": "HIGH RISK — Acme Wallet does not recognise this contract",
      "body": [
        "Lets 0x000000000000000000000000000000000000dEaD move ALL your USDC from your wallet, with no end date.",
        "Whoever controls this contract can use it.",
        "Only continue if you trust this site completely."
      ],
      "confirm": "I understand this contract can take all my USDC",
      "dialogLine": "HIGH RISK: unknown spender, unlimited USDC"
    }
  ],
  "counterparty": null
}
```

The Permit2 signature to a verified service — calmer, but still a caution because it never lapses:

```json
{
  "level": "caution",
  "findings": [
    {
      "code": "verified_unlimited_grant",
      "level": "caution",
      "headline": "CAUTION — Uniswap Universal Router (verified service)",
      "body": [
        "Lets Uniswap Universal Router (0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af) move ALL your USDC from your wallet, with no end date.",
        "The signature can be submitted until 2030-01-01 00:00 UTC.",
        "This is a signature: its amount and expiry cannot be changed here. Reject it if you do not want this.",
        "It is a real service, but if you will not use it again, revoke it afterwards."
      ],
      "confirm": null,
      "dialogLine": "CAUTION: unlimited USDC for Uniswap Universal Router"
    }
  ],
  "counterparty": null
}
```

How a screen uses the result: draw the panel in the colour of `level`; show the first finding's `headline` as the title
and every `body` line below it; for `critical`, require the user to tick `confirm` (and, as Vexo Wallet does, wait a few seconds,
`CRITICAL_CONFIRM_DELAY_MS`); `dialogLine` is a one-line, printable-ASCII version (at most 53 characters) for a native
OS confirmation dialog.

## What it detects

**EVM transactions** (`eth_sendTransaction`)

- `approve`, `increaseAllowance`, `increaseApproval`, `approveAndCall` — unlimited or bounded, to a verified service or
  not; `approve(x, 0)` on a contract that may be an NFT collection (it gives NFT #0 away, it revokes nothing).
- `setApprovalForAll` (NFT operators), ERC-777 / Comet / Morpho / Balancer / Maker operators, Aave credit delegation,
  Permit2's on-chain `approve`.
- `transferFrom` and token transfers under other names (DAI `push`/`move`, stETH `transferShares`, ERC-677, ERC-777,
  ERC-4626 `withdraw`/`redeem`), coin sent to an unknown contract (the "claim" scam), unknown functions.
- Self-call batches (`multicall`) read call by call, up to a depth and size; past that, "cannot read every call".
- Calls to the wallet's own internal contracts (`RiskRegistry.internalContracts`): a site never needs them.

**EIP-712 signatures** (`eth_signTypedData_v4`)

- EIP-2612 Permit, DAI permit, Permit2 (`PermitSingle`, `PermitBatch`, signature transfers and witness transfers),
  checked against the real Permit2 contract on that chain.
- EIP-3009 `TransferWithAuthorization` / `ReceiveWithAuthorization` — a signature that sends money.
- Compound III `allowBySig`, Aave `delegationWithSig`, Polygon meta-transactions, Safe `SafeTx` (owner changes,
  delegatecalls, MultiSend batches, gas refunds).
- Swap and marketplace orders — Seaport, CoW, 1inch (Fusion, Fusion+), 0x, Velora Delta: who receives what the order
  pays, whether it pays nothing, dust or under half of what it takes (with the prices you pass), partner fees, and
  bridges to another network.
- CoW Shed `ExecuteHooks` and CoW's Across and Bungee bridge hooks, read whole; Across `UpdateDepositDetails`.
- Signatures valid on every network (no chain binding), shapes the engine cannot read, and a site that is not who it
  claims (`origin` flags from your phishing list or WalletConnect Verify).

**Solana transactions** (legacy and v0)

- SPL Token / Token-2022 `SetAuthority` (owner, close authority, others), `Approve` / `ApproveChecked` delegates,
  transfers, `CloseAccount` into another account; System `Assign` and SOL transfers; Stake authority changes and
  withdrawals. Many instructions of one kind are merged, the largest transfers named first.

## API

| Export | What it does |
| --- | --- |
| `assessEvmRequest(input): RiskAssessment` | The risk of an EVM request (`eth_sendTransaction`, `eth_signTypedData`, `eth_signTypedData_v4`; any other method is `info`). Never throws: an internal error is `unassessed`, critical. |
| `assessSolanaTransaction(bytes, walletPubkey, registry): RiskAssessment` | The risk of a serialized Solana transaction for the wallet's 32-byte public key. Never throws. |
| `withOriginFlags(assessment, flags)`, `riskDialogLines(assessment)` | Raise an assessment for a suspicious site; the (at most two) OS-dialog lines. |
| `decodeTxCalldata(data): DecodedIntent \| null` | A one-line summary of common ERC-20/721/1155 calls; unreadable calldata is a warning. |
| `editableAllowanceOf`, `applyAllowanceEdit`, `effectiveAllowanceParams`, `parseTokenAmount` … | Let the user lower an approval transaction's amount (and a Permit2 expiry) before signing, re-encoding the calldata. |
| `VERIFIED_CONTRACTS`, `verifiedServiceOf(chainId, address)`, `isPermit2Contract`, `attestedHostOf` | The bundled list of verified third-party contracts, and lookups. |
| `readGrantCall`, `readTransferCall`, `multicallOf`, `readTypedGrant`, `solanaInstructionsOf` | The readers the engine uses, for your own screens. |
| `RiskRegistry`, `RiskAssessment`, `RiskFinding`, `RiskLevel`, `RiskCode` … | Types. `RISK_CODES` lists every finding code. |

`EvmRiskInput`:

| Field | Meaning |
| --- | --- |
| `method`, `params` | The JSON-RPC request as the dApp sent it. |
| `chainId` | The request's EVM chain (`null` when unknown: nothing is verified, typed data is not assessed). |
| `walletAddress` | The wallet's own account — never trust the dApp's `from` or first param for this. |
| `prices` | `{ [coingeckoId]: { price } }` in USD, to value what an order pays; `{}` values stablecoins only. |
| `origin` | `[{ kind: 'looks_like', matched }]` or `[{ kind: 'verify_invalid' }]`; `[]` when nothing is known. |
| `attestedHost` | The site's host when your app vouches for it (in-app browser origin, or WalletConnect Verify `VALID`), via `attestedHostOf`; else `null`. A few findings read calmer only on a service's own site. |
| `registry` | Your `RiskRegistry`. |

## Limitations and security notes

- **Advisory, not a guarantee.** The assessment explains what a request grants as far as the engine can read it. It
  does not simulate execution, read chain state or know what a contract will do; a calm result is not a promise that
  a request is safe.
- **Unknown is never safe.** Calldata, signatures or batches the engine cannot decode are reported as a warning
  (`unknown_function`, `unknown_signature`, `unreadable_batch`, `unreadable_permit`, …) — never as nothing. Any internal
  error returns `unassessed` at `critical`.
- **"Verified" means the address is that service's, not that the service is safe.** An unlimited grant to a verified
  router still reads as a caution. The list (`src/verified-contracts.ts`) covers Ethereum, Polygon, Arbitrum, BNB Smart
  Chain, Optimism, Avalanche and Base (Permit2 on their testnets), each entry with its official source; it changes
  only by a reviewed code change. A missing entry only makes a request read louder.
- **Your registry is part of the trust boundary.** Tokens and networks come only from your `RiskRegistry`. Never
  return a user-added token, and keep mainnet and testnet addresses apart.
- **Prices are yours.** Order checks ("pays under half", "pays dust") use the `prices` you pass; with none, only
  stablecoins are valued and the rest is reported as "cannot value".
- **Wording.** Findings are English sentences written for a wallet's approval screens; they name your wallet by
  `RiskRegistry.walletName` ("Acme Wallet does not recognise this contract"). Use `code`, `level` and the structured
  readers if you need your own words or another language.
- **Scope.** EVM and Solana only; Solana covers the System, SPL Token, Token-2022 and Stake programs.

Found a way to make a dangerous request read as calm? Please report it privately — see [SECURITY.md](./SECURITY.md).

## Development

```sh
npm ci
npm run typecheck
npm test
npm run build
```

---

Maintained by Vexo Wallet — https://vexowallet.com

License: [MIT](./LICENSE) © 2026 Vexo International LLC
