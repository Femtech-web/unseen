import type { Action } from '@blackops/rules';

/** One visible step of a turn's round trip, in the order a real client lives through it. */
export interface Stage {
  readonly label: string;
  readonly detail: string;
  readonly ms: number;
}

export type ProfileId = 'instant' | 'optimized' | 'sepolia';

interface Range {
  readonly min: number;
  readonly max: number;
}

interface Profile {
  readonly id: ProfileId;
  readonly name: string;
  readonly blurb: string;
  readonly send: Range;
  readonly block: Range;
  readonly decrypt: Range;
  /** Net settlement onchain before the player sees the result; 0 when the proof is checked in the browser. */
  readonly settle: Range;
}

const zero: Range = { min: 0, max: 0 };

// sepolia: live Sepolia, 2026-11-22 (docs/speed.md): mined 3.5–13 s (p50 5.4 s, slot-aligned), decryption
// 5.3–8.8 s (p50 6.8 s), net settlement transaction 4–9 s.
// optimized: the build's target (docs/speed.md, plan 2–8): same slot, decryption polled every 250 ms with one
// session authorization, net proofs verified client-side with settlement folded into the next turn.
export const PROFILES: Record<ProfileId, Profile> = {
  instant: {
    id: 'instant',
    name: 'Instant',
    blurb: 'No network wait: pure game feel.',
    send: zero,
    block: zero,
    decrypt: zero,
    settle: zero,
  },
  optimized: {
    id: 'optimized',
    name: 'Sepolia, optimized',
    blurb: 'What the finished game targets on Sepolia: about one block per turn.',
    send: { min: 150, max: 400 },
    block: { min: 3_500, max: 12_500 },
    decrypt: { min: 3_500, max: 5_500 },
    settle: zero,
  },
  sepolia: {
    id: 'sepolia',
    name: 'Sepolia, unoptimized',
    blurb: 'Measured live on Sepolia today, wallet prompts excluded.',
    send: { min: 400, max: 1_200 },
    block: { min: 3_500, max: 13_000 },
    decrypt: { min: 5_300, max: 8_800 },
    settle: { min: 4_000, max: 9_000 },
  },
};

const sample = (r: Range): number => Math.round(r.min + Math.random() * (r.max - r.min));

export function stagesFor(profile: ProfileId, action: Action): Stage[] {
  const p = PROFILES[profile];
  const stages: Stage[] = [
    { label: 'Sending your move', detail: 'Your turn goes onchain as a transaction.', ms: sample(p.send) },
    { label: 'Confirmed in a block', detail: 'The contract moves the courier on encrypted data.', ms: sample(p.block) },
  ];
  if (action === 'scan') {
    stages.push({
      label: 'Decrypting your echo',
      detail: 'Only your key can read this answer. Nobody else ever sees it.',
      ms: sample(p.decrypt),
    });
  } else {
    stages.push({
      label: 'Keyholders sign the result',
      detail: 'Zama’s threshold network decrypts hit-or-miss for everyone, with a proof.',
      ms: sample(p.decrypt),
    });
    const settle = sample(p.settle);
    if (settle > 0) stages.push({ label: 'Settling the net onchain', detail: 'The proof is checked by the contract.', ms: settle });
  }
  return stages;
}
