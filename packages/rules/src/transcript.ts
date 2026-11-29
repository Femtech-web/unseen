import { bit } from './board.js';
import type { DistrictMap } from './map.js';
import { replayHunt, type Level, type TurnInput, type TurnRecord } from './rules.js';

/** Words per turn in HuntArena's transcript: draw, result, hit, targetAfter (after spawnIndex and start). */
export const TRANSCRIPT_WORDS_PER_TURN = 4;

export interface TranscriptCheck {
  consistent: boolean;
  /** First mismatching transcript word (spawn, start, then draw/result/hit/targetAfter per turn), if any. */
  firstMismatch?: { index: number; expected: string; actual: string };
  /** The hunt as the opened transcript says it happened. */
  records: TurnRecord[];
  spawnIndex: number;
}

/**
 * Independent offchain verifier: re-executes these rules over the public moves and a KMS-decrypted
 * transcript. It shares no code with HuntArena's onchain audit.
 */
export function checkTranscript(map: DistrictMap, level: Level, inputs: readonly TurnInput[], clear: readonly bigint[]): TranscriptCheck {
  const spawnIndex = Number(clear[0]);
  const draws = inputs.map((_, t) => Number(clear[2 + TRANSCRIPT_WORDS_PER_TURN * t]));
  const { records } = replayHunt(map, spawnIndex, inputs, draws, level);
  const expected: bigint[] = [BigInt(spawnIndex), bit(map.spawns[spawnIndex]!)];
  for (const r of records) expected.push(BigInt(r.draw), BigInt(r.result), r.hit ? 1n : 0n, bit(r.targetAfter));

  const index = expected.findIndex((v, i) => v !== clear[i]);
  if (index === -1 && expected.length === clear.length) return { consistent: true, records, spawnIndex };
  const at = index === -1 ? Math.min(expected.length, clear.length) : index;
  return {
    consistent: false,
    firstMismatch: { index: at, expected: String(expected[at] ?? 'none'), actual: String(clear[at] ?? 'none') },
    records,
    spawnIndex,
  };
}
