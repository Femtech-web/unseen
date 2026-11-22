# Tools that come later

The first game is deliberately three verbs: **Move, Scan, Net**. A tool enters only after the core loop passes the fun gate (F6), and only one tool per district, so every new thing is learned in a place built to teach it.

Each tool must pass four tests:
- it creates a new decision;
- it can be explained in one sentence on screen;
- it uses a Zama capability for what that capability is actually for;
- it fits the HCU budget. A turn is about 2.2M HCU today, against Sepolia's 20M limit per transaction.

## Tools

| Tool | What the player does | Zama capability | Why it needs FHE | Extra cost (estimate) | Introduce |
|---|---|---|---|---|---|
| **Share** | Hand a teammate one of your scans | ACL delegation: `FHE.allow(scan, teammate)` | The teammate can decrypt the real answer. Chat can lie; a shared ciphertext can't | ~0 HCU (ACL only) | Co-op district |
| **Flare** | Light up which quarter of the map it is in, for everyone | Public decryption with a KMS proof | A public reveal nobody can fake, and nobody could compute early | ~0.3M HCU (masks, compare) | District 2 |
| **Trap** | Hide a trap on a street. If the courier steps on it, it is caught | Encrypted input (`externalEuint8` with input proof) computed against encrypted state | Two secrets meet: the courier can't avoid what it can't see, and other hunters can't see your trap | ~0.4M HCU per active trap per turn, plus ~2–10 s client-side input encryption once | District 3 |
| **Lure** | Drop a scent the courier is drawn to | Encrypted computation changes the courier's preference | It drifts toward the lure while staying hidden | ~0.8M HCU | District 4 |
| **Bounty** | Stake test cUSDT; a catch pays out | ERC-7984 confidential tokens from the official Sepolia registry; shielding is the buy-in, unshielding the cash-out; operator approval for the entry fee | Stakes and winnings stay confidential; the payout goes straight to the encrypted balance with no claim step | Token transfers only | After launch |
| **Daily Courier** | Everyone hunts the same hidden courier today; compare scores | The day's spawn and draws exist once as ciphertexts; each hunt reuses them | A spoiler-proof daily puzzle: even the developers can't know the answer | Same as a hunt | Launch candidate |
| **Bounty race** | Several hunters, private scans, first net wins | Per-player user decryption | Everyone hunts with different private information | Same per turn | Multiplayer |
| **Intel market** | Sell one of your scans to another hunter | Confidential transfer plus `FHE.allow`, in one transaction | The buyer knows the intel is genuine before paying; the seller can't fake it | ~0 HCU plus a transfer | Multiplayer |
| **Human courier** | A player *is* the courier and picks its moves | The direction is an encrypted input; legality is enforced by the same masks | Answers zkTable's one real advantage (a human hider) without anyone else learning the position | ~0.3M HCU on top of a move | PvP mode |
| **Smarter couriers** | Personalities such as "the Planner" (looks 2 steps ahead) | More encrypted computation per move | Its thinking stays hidden too | +2–6M HCU (there is headroom) | Difficulty tiers |

## Districts as the journey

Districts carry the ecosystem as light lore that a gamer never needs to understand. A Zama engineer will recognize each one:

| District | Lore | Tool it introduces |
|---|---|---|
| The Underpass | The first map | Move, Scan, Net |
| Relay Yard | Where messages move | Share |
| Keeper's Hall | The reveal needs the Keepers' signatures, i.e. the threshold KMS | Flare |
| Vault Row | Dead-end vaults | Trap |
| The Gateway | Many exits | Lure |

## Not planned

- **Partner products inside gameplay** (Morpho, Zerion, Yield.xyz): mainnet only, so on Sepolia they would be mocks.
- **Live ecosystem stats driving outcomes:** that needs an oracle we control. At most they are cosmetic.
