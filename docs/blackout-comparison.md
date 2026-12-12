# Prior art: zkTable's Blackout

[zkTable](https://github.com/freedanjeremiah/zktable) (Stellar, last commit 2026-07-04, MIT) ships **Blackout**: a hidden-movement manhunt with Noir/UltraHonk proofs verified by a Soroban referee. Hidden-movement pursuit onchain is **not new**, and we must never claim it is. This page records what each design actually does, read from their code (`third_party/zktable`, git-ignored), and where each one is stronger.

| | Blackout (ZK, Stellar) | BLACKOPS (FHE, Sepolia) |
|---|---|---|
| Who knows the hider's position | Its controller: the human's browser, or the server for the AI phantom ("the AI Phantom still proves server-side with its OWN secret", `docs/limitations.md` §4) | Nobody. No account is on the ciphertext's ACL; only the threshold KMS can decrypt, and only after the hunt (tested) |
| Who decides the hider's moves | Its controller, which proves each move legal (`move_along` proof) | The contract, from the encrypted position and an encrypted random draw. Legal by construction; nothing is submitted |
| When capture is detected | Only at reveal rounds 3, 8, 13, 18, 24 ("capture is resolved only at `reveal`", referee `submit_public_move`) | On every net, against the hidden position, with no cooperation needed; the KMS-signed result is verified onchain |
| Stalling | Referee has no timeout; a phantom that never calls `reveal` stalls the match | Nothing to stall: no player holds the secret, and anyone can relay a net's proof |
| Private information per player | None. Everyone sees the same ticket feed and reveals | Each scan is computed from the shared secret and readable only by the scanner |
| Randomness | None in Blackout (start positions are configured) | Encrypted draws for the spawn and every move; unpredictable until opened, verified in the audit |
| Hunter move legality | Enforced off-chain ("v1 simplification", referee comment) | Enforced onchain (`OutOfReach`) |
| Post-game verification | Reveals at fixed rounds | Whole transcript opened, KMS signatures checked onchain, rules re-executed by the contract (`HuntAudited`) and independently offchain |
| Trust assumption | Proof soundness; the hider's own device | Zama's threshold KMS (privacy, decryption) and coprocessors (computation, re-checked by the audit) |
| Turn speed | Their docs give ~1 s per proof in Node; Stellar ledgers are ~5 s | Sepolia blocks (12 s) plus decryption: a step takes p50 16.8 s from tap to clue (measured 2026-11-29, [speed.md](speed.md)) |

## Where Blackout is stronger

- **A human can be the hider:** asymmetric player-vs-player, with the secret never leaving their browser.
- **No external trust:** no threshold network to trust.
- **Probably faster turns.**
- **Breadth:** a general SDK running three games, with 234 TS and 84 Rust tests.

## Is an autonomous encrypted hider a meaningful advantage?

Yes, for the experience this game sells. These five capabilities are what we claim:

1. **Solo play without a trusted server.** A ZK hider needs someone to hold its secret. For a solo player that someone is the operator, who could leak it or play a confederate.
2. **Private sensing of a shared secret.** A ZK hider would have to compute and prove every hunter's private answer interactively, while online. An AI hider's server would learn every query.
3. **Capture every turn, and no stalling.**
4. **Draws that nobody can bias,** including the hider's own logic.
5. **A full audited trail** after every hunt.

What we must not claim:
- that hidden-movement pursuit is new;
- that we beat ZK on trust minimization;
- anything about speed until Sepolia measurements exist.
