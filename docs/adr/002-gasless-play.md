# ADR 002: players never need Sepolia ETH

**Status:** accepted 2026-11-29; abuse controls revised 2026-12-12. This supersedes the 2026-11-22 proposal (ERC-2771 relayer), which was never built.

**Context.** Sepolia ETH is hard to get: faucets are rate-limited and need accounts. A new player, a judge or a non-crypto tester should start a hunt in one click: no wallet, no faucet, no prompt per turn.

Our own test token cannot pay gas. Only ETH pays gas on Sepolia. Decryption needs no gas: the Sepolia relayer is free and needs no API key.

## Options

| | How | For | Against |
|---|---|---|---|
| A. ERC-2771 meta-transactions | Session key signs EIP-712 requests; our relayer submits them through OpenZeppelin's forwarder | Players never hold ETH | A forwarder, a relayer service with nonce management, `_msgSender()` in the contract, and an extra network hop on every turn |
| B. ERC-4337 with a paymaster | Smart accounts, bundler, sponsorship policy | Industry standard | Most moving parts; a third-party dependency; a bundler hop |
| **C. Guest key + gas drip (chosen)** | The browser makes a throwaway key; a serverless drip sends it gas for a few hunts when it runs low | No contract change; transactions go straight from the browser, so no extra hop; the guest key is also the user-decryption identity | Guests hold a few cents of test ETH; drip abuse must be bounded |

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

## Abuse controls (revised 2026-12-12)

The first version sent ten hunts' worth per top-up, to any address, with a per-connection limit held in memory. Its only
hard bound was that one top-up never exceeded 1/20 of the drip, so scripted requests for fresh addresses could take
about 86% of it within minutes: a top-up kept going out until the drip fell below 20 top-ups' worth. The revision keeps the
guest key and the one-tap start, and adds no accounts, CAPTCHA, database or dependency
([`drip.ts`](../../apps/web/src/server/drip.ts), [tests](../../apps/web/src/server/drip.test.ts), `make test-drip`).

| Control | What it stops | How durable |
|---|---|---|
| **Daily budget:** at most 80 top-ups, and at most a fifth of the drip's balance, in any 24 hours (7,200 blocks) | Draining the drip, however many addresses, connections or server instances are used | Durable. Counted from the drip's own nonce now and 7,200 blocks ago, read from Sepolia: nothing to lose on a restart, the same on every instance |
| **Small top-ups:** three hunts at full gas limits and the highest fee the page offers, sent only when the guest holds less than half of that, and only up to it | Over-funding. A full real hunt uses about 22M gas against 37.6M budgeted, so a top-up still lasts at least four hunts | Onchain balances |
| **Signed requests:** the guest signs `Unseen gas drip: top up <address> at <time>` (no prompt; it is the browser's own key), good for 10 minutes | Using the drip as a faucet for an existing wallet: an address can only be funded by its own key | Stateless |
| **One top-up per guest at a time:** the same guest asking twice (two tabs, a reload before the top-up is mined) shares one top-up for 3 minutes | Paying twice for one guest | In memory: one warm instance |
| **30 top-ups per connection per hour**, for 30 different guests | One script on one connection. Shared Wi-Fi (a classroom, a judging room) stays well inside it | In memory, best effort. The connection is the last `X-Forwarded-For` hop, which Vercel sets; elsewhere it can be forged, and nothing relies on it |
| **No single top-up over 1/20 of the drip** | A fee spike | Onchain balance |

**Measured** (fake chain, today's balance and fees, `drip.test.ts`): 50 connections asking for 400 fresh guests in a day
get at most 80 top-ups and take under a fifth of the drip. Since no day can take more than a fifth of what is left, a week
of it still leaves over a fifth of the drip. One real top-up on Sepolia (2026-12-12) answered in 1.1 s, landed in 14 s, and a second
request from the same guest, at once or after a reload, returned the same transaction.

**What remains possible.** Someone patient can still spend each day's budget on keys they then sweep. Then honest players
see "today's free test ETH has all been given out" until it frees up, with two ways on: practice, which never needs gas,
or sending a little Sepolia ETH to the guest address the page shows. The guided hunt and practice never call the drip,
and the gas is now fetched when a player finishes the guided hunt or places the first square of a getaway, not when they
merely open the page.

## Cost

Measured on Sepolia (HuntArena v3 receipts, 2026-12-12; the game pays a 0.001 gwei tip on a near-zero base fee):

| Transaction | Gas |
|---|---|
| startHunt | 1.09M |
| play | 1.76–2.0M |
| finish | 2.46–3.56M |
| audit | 0.87–1.17M |

A full 8-turn hunt is about 22M gas, about 0.00002 test ETH. One top-up is about 0.00011 test ETH; on 2026-12-12 the drip
held 0.054 ETH, a few hundred top-ups.
