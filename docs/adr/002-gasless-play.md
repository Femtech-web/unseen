# ADR 002: players never need Sepolia ETH

**Status:** proposed 2026-11-22 (implementation in the full build).

**Context.** Sepolia ETH is hard to get: faucets are rate-limited and need accounts. A new player, a judge or a non-crypto tester should start a hunt in one click: no wallet, no faucet, no prompt per turn.

Our own test token cannot pay gas. Only ETH pays gas on Sepolia. A token paymaster still needs ETH behind it, so the answer is to sponsor gas, not to swap tokens.

Decryption needs no gas: the Sepolia relayer is free and needs no API key.

## Options

| | How | For | Against |
|---|---|---|---|
| **A. ERC-2771 meta-transactions (chosen)** | The browser holds a session key. It signs EIP-712 requests to OpenZeppelin's `ERC2771Forwarder`. Our relayer submits them and pays gas. `HuntArena` reads `_msgSender()` | Audited OpenZeppelin contracts; one extra HTTP hop; no third-party API key. The relayer can't forge moves (signatures) or see the courier | We run the relayer and its budget |
| B. ERC-4337 with a paymaster (Pimlico, Alchemy) | Smart accounts plus bundler plus sponsorship policy | Industry standard | More moving parts, account deployment, a third-party dependency, an extra bundler hop |
| C. EIP-7702 | Delegate an externally owned account to smart-account code | Keeps one address | Still needs a sponsor or bundler |
| D. Faucet to session keys | Drip ETH to each new key | Simplest | Sybil drain; players hold ETH |

## Decision: A

- **Guests:** a fresh session key in the browser is the player. It signs both the forward requests and the EIP-712 for user decryption, so there are **zero prompts**.
- **Wallet users:** delegate to a session key once, so there is one prompt per session.
- **Fallback:** anyone with Sepolia ETH can still call `HuntArena` directly. The relayer is a convenience, never a gate.

## Abuse controls (relayer)

- Forward only to `HuntArena` and its five entry points.
- A gas cap per request.
- Per-key and per-IP rate limits.
- A daily budget with an alert.
- The relayer key is separate from the deployer.

## Cost

Measured 2026-11-22: the Sepolia base fee is ~17 wei and the node-suggested tip is a few wei. A hunt is ~16M gas ([receipts](../results/sepolia-gas-2026-11-22.json)).

**The relayer must set fees itself.** Our first live run used Hardhat's default fees, paid ~1 gwei per gas (about 50,000× the needed price), and spent ~0.09 ETH on six hunts.

With an explicit base fee ×3 plus a 0.001 gwei tip, a hunt costs about 0.00002 ETH. At a congested 10 gwei it would be ~0.16 ETH per hunt; the daily budget and rate limits bound that.

## Trust

The relayer can only censor, and players can bypass it. Everything it submits is signed by the player and verified by the forwarder.
