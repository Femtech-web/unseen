// Plays real hunts on a live network the way the game client will, and times every phase a player waits on.
// No debug access exists here: scan bands arrive by user decryption, and each turn's public hit by public
// decryption, whose proof rides along with the next turn (or with finish).
// Load-balanced public RPCs lag behind the chain, so nothing is read or estimated after a transaction: results
// come from receipts, nonces are local, and gas limits and fees are set explicitly (no eth_estimateGas, which a
// stale node can wrongly revert; this also removes a round trip per turn).
//   HUNTS=3 npx hardhat run scripts/bench-sepolia.ts --network sepolia     (levels cycle; LEVEL=lookout pins one)
import { FhevmType } from "@fhevm/hardhat-plugin";
import {
  ACTION_CODE,
  Belief,
  DISTRICT_ONE,
  LEVELS,
  LEVEL_ORDER,
  advanceView,
  checkTranscript,
  deductionHunter,
  initialView,
  seededRng,
  type Band,
  type LevelId,
  type TurnInput,
} from "@blackops/rules";
import type { ContractTransactionResponse, LogDescription, TransactionReceipt } from "ethers";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { ethers, fhevm, network } from "hardhat";
import { resolve } from "path";
import { districtArgs } from "../test/helpers/district";
import { liveFees } from "./lib/fees";

const HUNTS = Number(process.env.HUNTS ?? 2);
const DECRYPT_TIMEOUT_MS = 180_000;
// The relayer occasionally never answers (a 300 s HTTP headers timeout was observed): cap each attempt.
const ATTEMPT_TIMEOUT_MS = 20_000;
const STATUS = ["None", "Active", "Captured", "Escaped", "Abandoned"] as const;
// Rules v2 on Sepolia (48 txs, 2026-11-22): startHunt ≤ 1.18M, play ≤ 1.87M, conclude ≤ 3.09M at 8 turns,
// audit ≤ 1.09M; the real host contracts cost 2–4× the mock's gas. v3 adds a KMS check to every turn after
// the first and opens the transcript in finish. Limits carry headroom; unused gas is not charged.
const GAS = { startHunt: 2_000_000n, play: 4_000_000n, finish: 7_000_000n, audit: 2_500_000n } as const;
type Overrides = { nonce: number; gasLimit: bigint; maxFeePerGas: bigint; maxPriorityFeePerGas: bigint };

const now = () => performance.now();
const ms = (t0: number) => Math.round(now() - t0);

async function retry<T>(label: string, fn: () => Promise<T>): Promise<{ value: T; attempts: number }> {
  const deadline = Date.now() + DECRYPT_TIMEOUT_MS;
  for (let attempts = 1; ; attempts++) {
    try {
      const attempt = fn();
      attempt.catch(() => undefined);
      const timeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`${label}: no answer within ${ATTEMPT_TIMEOUT_MS} ms`)), ATTEMPT_TIMEOUT_MS),
      );
      return { value: await Promise.race([attempt, timeout]), attempts };
    } catch (e) {
      if (Date.now() > deadline) throw new Error(`${label}: gave up after ${attempts} attempts: ${(e as Error).message}`);
      await new Promise((r) => setTimeout(r, 1_000));
    }
  }
}

function quantiles(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? NaN;
  return { n: s.length, p50: q(0.5), p90: q(0.9), max: s.at(-1) ?? NaN };
}

async function main() {
  if (network.name !== "hardhat") await fhevm.initializeCLIApi();
  // On the in-process network there is nothing deployed yet: deploy fresh and rehearse the same client path.
  const arena =
    network.name === "hardhat"
      ? await ethers.deployContract("HuntArena", districtArgs())
      : await ethers.getContractAt(
          "HuntArena",
          JSON.parse(readFileSync(resolve(__dirname, `../../../deployments/${network.name}.json`), "utf8")).contracts.HuntArena.address,
        );
  const arenaAddress = await arena.getAddress();
  const [player] = await ethers.getSigners();
  let nonce = await ethers.provider.getTransactionCount(player!.address, "pending");
  let fees = { maxFeePerGas: 0n, maxPriorityFeePerGas: 0n };
  const refreshFees = async () => {
    fees = await liveFees();
  };

  const send = async (kind: keyof typeof GAS, pending: (overrides: Overrides) => Promise<ContractTransactionResponse>) => {
    const t0 = now();
    const tx = await pending({ nonce: nonce++, gasLimit: GAS[kind], ...fees });
    const submittedMs = ms(t0);
    const receipt = (await tx.wait())!;
    const events = new Map<string, LogDescription>();
    for (const log of receipt.logs) {
      const parsed = log.address.toLowerCase() === arenaAddress.toLowerCase() ? arena.interface.parseLog(log) : null;
      if (parsed) events.set(parsed.name, parsed);
    }
    return { receipt: receipt as TransactionReceipt, events, submittedMs, minedMs: ms(t0) };
  };

  const policy = deductionHunter(0.5);
  const rng = seededRng(Date.now() & 0xffff);
  const hunts = [];

  for (let h = 0; h < HUNTS; h++) {
    const level = process.env.LEVEL ? LEVELS[process.env.LEVEL as LevelId] : LEVEL_ORDER[h % LEVEL_ORDER.length]!;
    await refreshFees();
    const started = await send("startHunt", (o) => arena.connect(player).startHunt(level.code, o));
    const huntId: bigint = started.events.get("HuntStarted")!.args.huntId;
    console.log(`hunt ${huntId} (${level.name}): started in ${started.minedMs} ms (tx ${started.receipt.hash})`);

    // The client never learns the spawn; the belief starts uniform over the eight spawns.
    let view = initialView(DISTRICT_ONE, level);
    const belief = Belief.initial(DISTRICT_ONE);
    const inputs: TurnInput[] = [];
    const turns = [];
    let previousMiss = "0x";
    let ended: Awaited<ReturnType<typeof send>> | undefined;

    while (!ended) {
      const { dest, action } = policy.decide(view, belief, rng);
      const played = await send("play", (o) => arena.connect(player).play(huntId, dest, ACTION_CODE[action], previousMiss, o));
      const { result: resultHandle, hit: hitHandle } = played.events.get("TurnPlayed")!.args;
      inputs.push({ dest, action });

      // What the player waits on: their private clue (scans) and the turn's public hit, fetched in parallel.
      const t1 = now();
      const [clue, outcome] = await Promise.all([
        action === "scan"
          ? retry("userDecrypt", async () => Number(await fhevm.userDecryptEuint(FhevmType.euint8, resultHandle, arenaAddress, player!))).then(
              (r) => ({ ...r, ms: ms(t1) }),
            )
          : Promise.resolve(undefined),
        retry("publicDecrypt hit", () => fhevm.publicDecrypt([hitHandle])).then((r) => ({ ...r, ms: ms(t1) })),
      ]);
      const hitValue = outcome.value.clearValues[hitHandle as `0x${string}`];
      const hit = hitValue === true || hitValue === 1n;

      view = advanceView(view, dest, action);
      if (action === "scan") {
        belief.observeScan(dest, clue!.value as Band);
        if (!hit) belief.observeStepMiss(dest);
      } else if (!hit) belief.observeCatchMiss(dest);
      if (hit || view.turn === level.maxTurns) {
        ended = await send("finish", (o) => arena.finish(huntId, hit, outcome.value.decryptionProof, o));
      } else {
        belief.advance(DISTRICT_ONE, dest, level);
        previousMiss = outcome.value.decryptionProof;
      }

      const turn = {
        turn: view.turn,
        action,
        dest,
        clue: clue?.value,
        hit,
        tx: played.receipt.hash,
        block: played.receipt.blockNumber,
        gasUsed: Number(played.receipt.gasUsed),
        submittedMs: played.submittedMs,
        minedMs: played.minedMs,
        clueDecryptMs: clue?.ms,
        hitDecryptMs: outcome.ms,
        decryptAttempts: (clue?.attempts ?? 0) + outcome.attempts,
        playerWaitMs: played.minedMs + Math.max(clue?.ms ?? 0, outcome.ms),
      };
      turns.push(turn);
      console.log(
        `  turn ${turn.turn} ${action}@${dest} → ${action === "scan" ? `band ${clue!.value}` : ""}${hit ? " HIT" : ""}: mined ${turn.minedMs} ms, ` +
          `clue +${turn.clueDecryptMs ?? "-"} ms, hit +${turn.hitDecryptMs} ms`,
      );
    }

    const status = STATUS[Number(ended.events.get("HuntEnded")!.args.status)]!;
    const handles: string[] = [...ended.events.get("HuntEnded")!.args.transcript];
    const t0 = now();
    const { value: transcript } = await retry("publicDecrypt transcript", () => fhevm.publicDecrypt(handles));
    const transcriptDecryptMs = ms(t0);
    const audited = await send("audit", (o) => arena.audit(huntId, transcript.abiEncodedClearValues, transcript.decryptionProof, o));
    const verdict = audited.events.get("HuntAudited")!.args;
    const clear = handles.map((hd) => {
      const v = transcript.clearValues[hd as `0x${string}`];
      return typeof v === "boolean" ? (v ? 1n : 0n) : BigInt(v as bigint);
    });
    const offchain = checkTranscript(DISTRICT_ONE, level, inputs, clear);
    const concluded = ended;

    console.log(`  ${status}; finish ${concluded.minedMs} ms, transcript decrypt ${transcriptDecryptMs} ms, audit ${audited.minedMs} ms`);
    console.log(`  onchain audit: ${verdict.consistent ? "consistent" : "INCONSISTENT"}; offchain replay: ${offchain.consistent ? "consistent" : "INCONSISTENT"}`);
    hunts.push({
      huntId: huntId.toString(),
      level: level.id,
      outcome: status,
      startTx: started.receipt.hash,
      startMs: started.minedMs,
      turns,
      finishTx: concluded.receipt.hash,
      finishMs: concluded.minedMs,
      transcriptDecryptMs,
      auditTx: audited.receipt.hash,
      auditMs: audited.minedMs,
      onchainAudit: verdict.consistent ? "consistent" : `inconsistent at word ${verdict.firstMismatch}`,
      offchainReplay: { consistent: offchain.consistent, firstMismatch: offchain.firstMismatch, path: [DISTRICT_ONE.spawns[offchain.spawnIndex], ...offchain.records.map((r) => r.targetAfter)] },
    });
    writeResults(hunts, arenaAddress, false);
  }

  writeResults(hunts, arenaAddress, true);
}

const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, "");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function writeResults(hunts: any[], arenaAddress: string, final: boolean) {
  const allTurns = hunts.flatMap((h) => h.turns);
  const summary = {
    scanWaitMs: quantiles(allTurns.filter((t) => t.action === "scan").map((t) => t.playerWaitMs)),
    netWaitMs: quantiles(allTurns.filter((t) => t.action === "catch").map((t) => t.playerWaitMs)),
    minedMs: quantiles(allTurns.map((t) => t.minedMs)),
    clueDecryptMs: quantiles(allTurns.filter((t) => t.clueDecryptMs !== undefined).map((t) => t.clueDecryptMs)),
    hitDecryptMs: quantiles(allTurns.map((t) => t.hitDecryptMs)),
    finishMs: quantiles(hunts.map((h) => h.finishMs)),
    transcriptDecryptMs: quantiles(hunts.map((h) => h.transcriptDecryptMs)),
  };
  if (final) console.table(summary);
  const out = resolve(__dirname, `../../../docs/results/${network.name}-latency-${stamp}.json`);
  mkdirSync(resolve(out, ".."), { recursive: true });
  writeFileSync(
    out,
    JSON.stringify({ network: network.name, arena: arenaAddress, measuredAt: new Date().toISOString(), complete: final, summary, hunts }, null, 2) + "\n",
  );
  if (final) console.log(`wrote ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
