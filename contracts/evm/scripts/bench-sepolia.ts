// Plays real hunts on a live network the way the game client will, and times every phase a player waits on.
// No debug access exists here: scan bands arrive by user decryption, nets by public decryption + proof.
// Load-balanced public RPCs lag behind the chain, so nothing is read or estimated after a transaction: results
// come from receipts, nonces are local, and gas limits and fees are set explicitly (no eth_estimateGas, which a
// stale node can wrongly revert; this also removes a round trip per turn).
//   HUNTS=5 npx hardhat run scripts/bench-sepolia.ts --network sepolia
import { FhevmType } from "@fhevm/hardhat-plugin";
import { ACTION_CODE, Belief, DISTRICT_ONE, advanceView, deductionHunter, initialView, seededRng, type Band, type TurnInput } from "@blackops/rules";
import type { ContractTransactionResponse, LogDescription, TransactionReceipt } from "ethers";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { ethers, fhevm, network } from "hardhat";
import { resolve } from "path";
import { districtArgs } from "../test/helpers/district";
import { checkTranscript } from "./lib/transcript";

const HUNTS = Number(process.env.HUNTS ?? 2);
const DECRYPT_TIMEOUT_MS = 180_000;
// The relayer occasionally never answers (a 300 s HTTP headers timeout was observed): cap each attempt.
const ATTEMPT_TIMEOUT_MS = 20_000;
const STATUS = ["None", "Active", "PendingCatch", "Captured", "Escaped", "Abandoned"] as const;
// Sepolia receipts (48 txs, 2026-11-22): startHunt ≤ 1.18M, play ≤ 1.87M, resolveCatch ≤ 0.37M,
// conclude 1.27M at 3 turns → 3.09M at 8 (≈ 3.8M at 10), audit ≤ 1.09M. The real host contracts cost 2–4× the
// mock's gas. Limits carry headroom; unused gas is not charged.
const GAS = { startHunt: 1_700_000n, play: 2_600_000n, resolveCatch: 600_000n, conclude: 5_500_000n, audit: 2_000_000n } as const;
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
    // Sepolia blocks are far from full: the node's suggested tip (a few wei) lands in the next block.
    const block = await ethers.provider.getBlock("latest");
    const suggested = BigInt(await ethers.provider.send("eth_maxPriorityFeePerGas", []));
    const tip = suggested > 1_000_000n ? suggested : 1_000_000n;
    fees = { maxFeePerGas: (block!.baseFeePerGas ?? 0n) * 3n + tip, maxPriorityFeePerGas: tip };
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
    await refreshFees();
    const started = await send("startHunt", (o) => arena.connect(player).startHunt(o));
    const huntId: bigint = started.events.get("HuntStarted")!.args.huntId;
    console.log(`hunt ${huntId}: started in ${started.minedMs} ms (tx ${started.receipt.hash})`);

    // The client never learns the spawn; the belief starts uniform over the eight spawns.
    let view = initialView(DISTRICT_ONE);
    const belief = Belief.initial(DISTRICT_ONE);
    const inputs: TurnInput[] = [];
    const turns = [];
    let status = "Active";

    while (status === "Active") {
      const { dest, action } = policy.decide(view, belief, rng);
      const played = await send("play", (o) => arena.connect(player).play(huntId, dest, ACTION_CODE[action], o));
      const resultHandle: string = played.events.get("TurnPlayed")!.args.result;
      inputs.push({ dest, action });

      let result: number;
      let attempts: number;
      let resolved: Awaited<ReturnType<typeof send>> | undefined;
      const t1 = now();
      if (action === "scan") {
        ({ value: result, attempts } = await retry("userDecrypt", async () =>
          Number(await fhevm.userDecryptEuint(FhevmType.euint8, resultHandle, arenaAddress, player!)),
        ));
      } else {
        const { value: decrypted, attempts: a } = await retry("publicDecrypt", () => fhevm.publicDecrypt([resultHandle]));
        attempts = a;
        result = Number(decrypted.clearValues[resultHandle as `0x${string}`]);
        resolved = await send("resolveCatch", (o) => arena.resolveCatch(huntId, result === 1, decrypted.decryptionProof, o));
      }
      const decryptMs = Math.round(now() - t1 - (resolved?.minedMs ?? 0));

      view = advanceView(view, dest, action);
      if (action === "scan") belief.observeScan(dest, result as Band);
      else if (result === 0) belief.observeCatchMiss(dest);
      const ended = played.events.get("HuntEnded") ?? resolved?.events.get("HuntEnded");
      status = ended ? STATUS[Number(ended.args.status)]! : "Active";
      if (status === "Active") belief.advance(DISTRICT_ONE, dest);

      const turn = {
        turn: view.turn,
        action,
        dest,
        result,
        tx: played.receipt.hash,
        block: played.receipt.blockNumber,
        gasUsed: Number(played.receipt.gasUsed),
        submittedMs: played.submittedMs,
        minedMs: played.minedMs,
        decryptMs,
        decryptAttempts: attempts,
        resolveTx: resolved?.receipt.hash,
        resolveMs: resolved?.minedMs,
        playerWaitMs: played.minedMs + decryptMs,
      };
      turns.push(turn);
      console.log(
        `  turn ${turn.turn} ${action}@${dest} → ${result}: mined ${turn.minedMs} ms, decrypted +${decryptMs} ms (${attempts} tries)` +
          (resolved ? `, resolved +${resolved.minedMs} ms` : ""),
      );
    }

    const concluded = await send("conclude", (o) => arena.conclude(huntId, o));
    const handles: string[] = [...concluded.events.get("HuntConcluded")!.args.transcript];
    const t0 = now();
    const { value: transcript } = await retry("publicDecrypt transcript", () => fhevm.publicDecrypt(handles));
    const transcriptDecryptMs = ms(t0);
    const audited = await send("audit", (o) => arena.audit(huntId, transcript.abiEncodedClearValues, transcript.decryptionProof, o));
    const verdict = audited.events.get("HuntAudited")!.args;
    const clear = handles.map((hd) => BigInt(transcript.clearValues[hd as `0x${string}`] as bigint | boolean));
    const offchain = checkTranscript(inputs, clear);

    console.log(`  ${status}; conclude ${concluded.minedMs} ms, transcript decrypt ${transcriptDecryptMs} ms, audit ${audited.minedMs} ms`);
    console.log(`  onchain audit: ${verdict.consistent ? "consistent" : "INCONSISTENT"}; offchain replay: ${offchain.consistent ? "consistent" : "INCONSISTENT"}`);
    hunts.push({
      huntId: huntId.toString(),
      outcome: status,
      startTx: started.receipt.hash,
      startMs: started.minedMs,
      turns,
      concludeTx: concluded.receipt.hash,
      concludeMs: concluded.minedMs,
      transcriptDecryptMs,
      auditTx: audited.receipt.hash,
      auditMs: audited.minedMs,
      onchainAudit: verdict.consistent ? "consistent" : `inconsistent at word ${verdict.firstMismatch}`,
      offchainReplay: offchain,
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
    netWaitMs: quantiles(allTurns.filter((t) => t.action === "catch").map((t) => t.playerWaitMs + (t.resolveMs ?? 0))),
    minedMs: quantiles(allTurns.map((t) => t.minedMs)),
    decryptMs: quantiles(allTurns.map((t) => t.decryptMs)),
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
