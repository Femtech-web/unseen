# ADR 002: players never need Sepolia ETH

**Status:** accepted 2026-11-29. This supersedes the 2026-11-22 proposal (ERC-2771 relayer), which was never built.

**Context.** Sepolia ETH is hard to get: faucets are rate-limited and need accounts. A new player, a judge or a non-crypto tester should start a hunt in one click: no wallet, no faucet, no prompt per turn.

Our own test token cannot pay gas. Only ETH pays gas on Sepolia. Decryption needs no gas: the Sepolia relayer is free and needs no API key.

## Options

| | How | For | Against |
|---|---|---|---|
| A. ERC-2771 meta-transactions | Session key signs EIP-712 requests; our relayer submits them through OpenZeppelin's forwarder | Players never hold ETH | A forwarder, a relayer service with nonce management, `_msgSender()` in the contract, and an extra network hop on every turn |
| B. ERC-4337 with a paymaster | Smart accounts, bundler, sponsorship policy | Industry standard | Most moving parts; a third-party dependency; a bundler hop |
| **C. Guest key + gas drip (chosen)** | The browser makes a throwaway key; a serverless drip sends it gas for ten hunts when it runs low | No contract change; transactions go straight from the browser, so no extra hop; the guest key is also the user-decryption identity | Guests hold a few cents of test ETH; drip abuse must be bounded |

## Decision: C

The gap review of 2026-11-29 found a shipped competitor running the same pattern, and it fits our deadline and our latency goals better than A. The deciding facts:
- `HuntArena` needs no change: `msg.sender` is the guest key, which is also who the ACL allows to read the clue.
- Every turn is one transaction sent directly to Sepolia, with explicit gas and fees and a local nonce. There is no relayer queue in the path.
- One EIP-712 signature per day lets the guest key read its own clues, with zero prompts.

## Implementation

- Guest key: `apps/web/src/engine/live/wallet.ts`. It is stored in `localStorage`, and in memory only when storage is blocked.
- Drip: `apps/web/src/server/drip.ts`, served at `/api/drip` by a Next.js route handler (`apps/web/src/app/api/drip/route.ts`), locally and on Vercel.
  - Its key is `DRIP_KEY`, a testnet-only wallet: `.secrets/drip.key` locally, a Vercel environment variable in production.
  - It is refilled from the deployer with `contracts/evm/scripts/fund.ts`.
- **Fallback:** if the drip cannot help, the app shows the guest address to fund. Anyone with Sepolia ETH can also call `HuntArena` directly.

## Abuse controls

- A top-up only happens when the guest cannot afford a whole hunt. It sends exactly ten hunts' worth at live fees.
- One top-up is never more than 1/20 of the drip's balance, so a fee spike or a flood of requests cannot empty it in one go.
- Five top-ups per caller per hour. This is held in memory, so it is best effort; the 1/20 rule is the hard bound.
- The drip key is separate from the deployer and holds only what it is given.

## Cost

Measured on Sepolia for rules v3 (2026-11-29), at the fees the game pays (0.001 gwei tip on a near-zero base fee):

| Transaction | Gas |
|---|---|
| startHunt | 1.09M |
| play | 1.7–2.7M |
| finish | 1.7–2.8M |
| audit | 0.76–1.0M |

A full hunt is about 0.00003 test ETH. The 0.02 ETH drip therefore covers hundreds of hunts at today's fees.
