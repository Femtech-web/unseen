// Where a Getaway player's waiting goes, on live Sepolia. Splits every wait into: until the transaction is in a
// block, until a node serves the receipt, and until the relayer answers a decryption. Polls the way the app does
// (receipts every 500 ms, decryptions retried at once), against the GetawaySpike already deployed by
// getaway-sepolia.ts, so nothing new is deployed. An experiment, not part of the game.
//   SPIKE=<address> CHASES=2 OUT=<file.json> npx hardhat run scripts/experiments/getaway-latency.ts --network sepolia
import { FhevmType } from "@fhevm/hardhat-plugin";
import { ACTION_CODE, scanBand } from "@blackops/rules";
import type { ContractTransactionResponse } from "ethers";
import { writeFileSync } from "fs";
import { ethers, fhevm, network } from "hardhat";
import type { GetawaySpike } from "../../types";
import { liveFees } from "../lib/fees";

const SPIKE = process.env.SPIKE ?? "0x92e639C1c955EA03dEAc6De70b5680dba8012620";
const CHASES = Number(process.env.CHASES ?? 2);
const ROUTE = [36, 37, 38, 46, 54, 55, 63, 63];
// The hunter paces between A8 and A6 and never meets the route, so every chase runs all eight turns.
const PATH = [40, 56, 40, 56, 40, 56, 40, 56];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

/** Retries at once, like the app; counts the attempts and times the one that answered. */
async function firstAnswer<T>(read: () => Promise<T>, limitMs = 120_000) {
  const t = Date.now();
  for (let attempts = 1; ; attempts++) {
    const a = Date.now();
    try {
      const value = await read();
      return { value, ms: Date.now() - t, attempts, answerMs: Date.now() - a };
    } catch (error) {
      if (Date.now() - t > limitMs) throw error;
      await sleep(300);
    }
  }
}

interface Landed {
  sendMs: number;
  blockLagMs: number;
  receiptMs: number;
  gas: number;
  receipt: Awaited<ReturnType<ContractTransactionResponse["wait"]>> & object;
}

/** Broadcast, then poll for the receipt; the block's own timestamp splits inclusion from node lag. */
async function land(send: () => Promise<ContractTransactionResponse>): Promise<Landed> {
  const t = Date.now();
  const sent = await send();
  const sendMs = Date.now() - t;
  for (;;) {
    const receipt = await ethers.provider.getTransactionReceipt(sent.hash);
    if (receipt) {
      const seen = Date.now();
      // Public nodes can serve a receipt before the block behind it.
      let block = await ethers.provider.getBlock(receipt.blockNumber);
      while (!block) {
        await sleep(500);
        block = await ethers.provider.getBlock(receipt.blockNumber);
      }
      if (receipt.status !== 1) throw new Error(`reverted: ${sent.hash}`);
      return { sendMs, blockLagMs: block.timestamp * 1000 - t, receiptMs: seen - t, gas: Number(receipt.gasUsed), receipt: receipt as never };
    }
    await sleep(500);
  }
}

async function main() {
  if (network.name !== "sepolia") throw new Error("run with --network sepolia");
  await fhevm.initializeCLIApi();
  const [hider] = await ethers.getSigners();
  const hunter = ethers.Wallet.createRandom().connect(ethers.provider);
  const spike = (await ethers.getContractAt("GetawaySpike", SPIKE, hider)) as unknown as GetawaySpike;
  const fees = await liveFees();
  const nonces = new Map<string, number>([
    [hider!.address, await ethers.provider.getTransactionCount(hider!.address, "pending")],
    [hunter.address, 0],
  ]);
  const tx = (gasLimit: bigint, who: string) => {
    const nonce = nonces.get(who)!;
    nonces.set(who, nonce + 1);
    return { gasLimit, nonce, ...fees };
  };
  await (await hider!.sendTransaction({ to: hunter.address, value: ethers.parseEther("0.002"), ...tx(300_000n, hider!.address) })).wait();
  console.log(`spike ${SPIKE}; hunter ${hunter.address}`);

  const seals: object[] = [];
  const turns: { chase: string; turn: number; sendMs: number; blockLagMs: number; receiptMs: number; clueMs: number; clueAttempts: number; clueAnswerMs: number; hitMs: number; hitAttempts: number; waitMs: number; clueTrue: boolean }[] = [];

  for (let c = 0; c < CHASES; c++) {
    let t = Date.now();
    const input = fhevm.createEncryptedInput(SPIKE, hider!.address);
    for (const cell of ROUTE) input.add8(cell);
    const encrypted = await input.encrypt();
    const encryptMs = Date.now() - t;
    const sealed = await land(() => spike.seal(hunter.address, encrypted.handles as never, encrypted.inputProof, tx(12_000_000n, hider!.address)));
    const event = sealed.receipt.logs.map((l) => spike.interface.parseLog(l)).find((e) => e?.name === "Sealed")!.args;
    const chaseId = event.chaseId as bigint;
    const legal = await firstAnswer(() => fhevm.publicDecrypt([event.legal as string]));
    const seal = { chase: chaseId.toString(), encryptMs, sendMs: sealed.sendMs, blockLagMs: sealed.blockLagMs, receiptMs: sealed.receiptMs, legalMs: legal.ms, legalAttempts: legal.attempts, legalAnswerMs: legal.answerMs, gas: sealed.gas };
    seals.push(seal);
    console.log("seal", seal);

    let proof = legal.value.decryptionProof;
    for (const [i, dest] of PATH.entries()) {
      const played = await land(() => spike.connect(hunter).play(chaseId, dest, ACTION_CODE.scan, proof, tx(3_000_000n, hunter.address)));
      const e = played.receipt.logs.map((l) => spike.interface.parseLog(l)).find((x) => x?.name === "TurnPlayed")!.args;
      const [clue, hit] = await Promise.all([
        firstAnswer(() => fhevm.userDecryptEuint(FhevmType.euint8, e.result as string, SPIKE, hunter)),
        firstAnswer(() => fhevm.publicDecrypt([e.hit as string])),
      ]);
      proof = hit.value.decryptionProof;
      const turn = {
        chase: chaseId.toString(),
        turn: i + 1,
        sendMs: played.sendMs,
        blockLagMs: played.blockLagMs,
        receiptMs: played.receiptMs,
        clueMs: clue.ms,
        clueAttempts: clue.attempts,
        clueAnswerMs: clue.answerMs,
        hitMs: hit.ms,
        hitAttempts: hit.attempts,
        waitMs: played.receiptMs + clue.ms,
        clueTrue: Number(clue.value) === scanBand(ROUTE[i]!, dest),
      };
      turns.push(turn);
      console.log("turn", JSON.stringify(turn));
    }
    t = Date.now();
    await land(() => spike.connect(hunter).finish(chaseId, false, proof, tx(4_000_000n, hunter.address)));
    console.log(`finished chase ${chaseId} in ${Date.now() - t} ms`);
  }

  const col = (k: keyof (typeof turns)[number]) => turns.map((x) => Number(x[k]));
  const summary = {
    turns: turns.length,
    allCluesTrue: turns.every((x) => x.clueTrue),
    medianMs: {
      broadcast: median(col("sendMs")),
      untilBlockTimestamp: median(col("blockLagMs")),
      untilReceiptSeen: median(col("receiptMs")),
      clueAfterReceipt: median(col("clueMs")),
      clueSingleAnswer: median(col("clueAnswerMs")),
      hitAfterReceipt: median(col("hitMs")),
      turnWait: median(col("waitMs")),
    },
    clueAttemptsMedian: median(col("clueAttempts")),
    turnWaitRangeMs: [Math.min(...col("waitMs")), Math.max(...col("waitMs"))],
  };
  console.log("\nsummary", JSON.stringify(summary, null, 2));
  if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ network: network.name, spike: SPIKE, hunter: hunter.address, seals, turns, summary }, null, 2) + "\n");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
