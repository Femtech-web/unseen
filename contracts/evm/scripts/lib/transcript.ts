import { DISTRICT_ONE, bit, replayHunt, type TurnInput } from "@blackops/rules";

export interface TranscriptCheck {
  consistent: boolean;
  /** First mismatching transcript word (spawn, start, then draw/result/targetAfter per turn), if any. */
  firstMismatch?: { index: number; expected: string; actual: string };
  /** The courier's true trail: spawn cell, then its cell after each turn. */
  path: number[];
}

/**
 * Independent offchain verifier: re-executes packages/rules over the public moves and a KMS-decrypted
 * transcript. It shares no code with HuntArena's onchain audit.
 */
export function checkTranscript(inputs: readonly TurnInput[], clear: readonly bigint[]): TranscriptCheck {
  const spawnIndex = Number(clear[0]);
  const draws = inputs.map((_, t) => Number(clear[2 + 3 * t]));
  const { records } = replayHunt(DISTRICT_ONE, spawnIndex, inputs, draws);
  const expected: bigint[] = [BigInt(spawnIndex), bit(DISTRICT_ONE.spawns[spawnIndex]!)];
  for (const r of records) expected.push(BigInt(r.draw), BigInt(r.result), bit(r.targetAfter));

  const path = [DISTRICT_ONE.spawns[spawnIndex]!, ...records.map((r) => r.targetAfter)];
  const index = expected.findIndex((v, i) => v !== clear[i]);
  if (index === -1 && expected.length === clear.length) return { consistent: true, path };
  const at = index === -1 ? Math.min(expected.length, clear.length) : index;
  return {
    consistent: false,
    firstMismatch: { index: at, expected: String(expected[at] ?? "none"), actual: String(clear[at] ?? "none") },
    path,
  };
}
