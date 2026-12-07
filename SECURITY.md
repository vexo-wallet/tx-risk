# Security policy

This library decides how loudly a wallet warns before a user signs. A finding that is wrong, missing or calmer than
it should be can cost someone their funds, so we treat such bugs as security issues.

## Reporting a vulnerability

Please report vulnerabilities **privately** to **security@vexowallet.com**. Do **not** open a public GitHub issue,
discussion or pull request for a vulnerability.

Include, if you can:

- the request that is misread (calldata, EIP-712 JSON or serialized Solana transaction — synthetic data is fine);
- what the engine returns and what it should return;
- the version or commit you tested.

We will acknowledge your report, keep you informed while we work on a fix, and credit you when it ships unless you
prefer to stay anonymous.

## Scope

In scope: anything in this repository that makes a dangerous request read as calm (a lower level than it deserves, a
missing finding, a misleading amount, spender or recipient), an input that makes the engine throw instead of returning
`unassessed`, and wrong entries in the verified contract list.

Out of scope: the wording of findings, and issues in dependencies that do not affect this library's results (report
those upstream).
