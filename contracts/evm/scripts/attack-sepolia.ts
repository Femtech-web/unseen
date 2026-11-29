// Real attack attempts against the live HuntArena, recorded as evidence. Each attempt is first simulated to
// read the contract's own refusal, then sent with an explicit gas limit so it is mined as a reverted
// transaction anyone can look up. Confidentiality attempts go to Zama's relayer, which must refuse.
//   npx hardhat run scripts/attack-sepolia.ts --network sepolia
import { FhevmType } from "@fhevm/hardhat-plugin";
import { ACTION_CODE, DISTRICT_ONE, LEVELS, cellAt } from "@blackops/rules";
import type { Contract, ContractTransactionResponse, Signer, TransactionReceipt } from "ethers";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { ethers, fhevm, network } from "hardhat";
import { resolve } from "path";
import { liveFees } from "./lib/fees";

const HOME = DISTRICT_ONE.hunterStart;
const SCAN = ACTION_CODE.scan;
const CATCH = ACTION_CODE.catch;

interface Attempt {
  attack: string;
  expected: string;
  refusal: string;
  tx?: string;
  mined?: "reverted" | "SUCCEEDED (a bug)";
}

async function main() {
  await fhevm.initializeCLIApi();
  const address = JSON.parse(readFileSync(resolve(__dirname, `../../../deployments/${network.name}.json`), "utf8")).contracts.HuntArena.address;
  const [owner] = await ethers.getSigners();
  const arena = await ethers.getContractAt("HuntArena", address, owner);
  const stranger = ethers.Wallet.createRandom().connect(ethers.provider);
  const attempts: Attempt[] = [];

  const fees = await liveFees();
  // Public nodes lag: nonces are counted here, not re-read between transactions.
  const nonces = new Map<string, number>();
  for (const who of [owner!.address, stranger.address]) nonces.set(who, await ethers.provider.getTransactionCount(who, "pending"));
  const next = (who: string) => {
    const n = nonces.get(who)!;
    nonces.set(who, n + 1);
    return n;
  };
  const tx = (gasLimit: bigint, who: string = owner!.address) => ({ gasLimit, nonce: next(who), ...fees });
  // Funding a brand-new account costs ~207k gas on Sepolia (eth_estimateGas, 2026-11-30), not 21k.
  await (await owner!.sendTransaction({ to: stranger.address, value: ethers.parseEther("0.0004"), ...tx(300_000n) })).wait();
  console.log(`stranger ${stranger.address} funded`);

  // Load-balanced nodes lag behind each other, so nothing is read back after a write: results come from
  // receipts, and every simulation is pinned to the newest block this script has seen.
  let lastBlock = 0;
  const ok = async (label: string, send: () => Promise<ContractTransactionResponse>) => {
    const sent = await send();
    const receipt = (await sent.wait())!;
    lastBlock = Math.max(lastBlock, receipt.blockNumber);
    console.log(`  setup: ${label}`);
    return receipt.logs.map((l) => arena.interface.parseLog(l)).filter((e) => e !== null);
  };
  const atLatest = async <T>(read: () => Promise<T>): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await read();
      } catch (error) {
        const lagging = /header not found|unknown block|block not found|missing trie|out-of-bounds/i.test((error as Error).message);
        if (!lagging || attempt > 15) throw error;
        await new Promise((r) => setTimeout(r, 1_500));
      }
    }
  };
  /** A public decryption the script is entitled to: the gateway can lag the chain by a few seconds. */
  const open = async (handles: string[]) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await fhevm.publicDecrypt(handles);
      } catch (error) {
        if (attempt > 20) throw error;
        await new Promise((r) => setTimeout(r, 2_000));
      }
    }
  };
  const outcomeOf = async (hit: string) => {
    const decrypted = await open([hit]);
    const value = decrypted.clearValues[hit as `0x${string}`];
    return { hit: value === true || value === 1n, proof: decrypted.decryptionProof };
  };
  const turnPlayed = (events: Awaited<ReturnType<typeof ok>>) => events.find((e) => e.name === "TurnPlayed")!.args;

  /** Simulate to read the refusal, then send it anyway so the rejection is onchain. */
  const attack = async (name: string, expected: string, who: Signer & { address: string }, method: string, args: unknown[], gasLimit: bigint) => {
    const contract = arena.connect(who) as unknown as Contract;
    let refusal = "none: the call would succeed";
    try {
      await atLatest(() => contract.getFunction(method).staticCall(...args, { blockTag: lastBlock }));
    } catch (error) {
      const data = (error as { data?: string }).data;
      const parsed = data ? arena.interface.parseError(data) : null;
      refusal = parsed ? `${parsed.name}(${parsed.args.join(", ")})` : ((error as Error).message.split("\n")[0] ?? "reverted").slice(0, 140);
    }
    const sent = await contract.getFunction(method).send(...args, tx(gasLimit, who.address));
    let receipt: TransactionReceipt | null;
    try {
      receipt = await sent.wait();
    } catch (error) {
      // ethers throws on a reverted receipt and attaches it: a revert is exactly what this attempt expects.
      receipt = (error as { receipt?: TransactionReceipt }).receipt ?? null;
    }
    lastBlock = Math.max(lastBlock, receipt?.blockNumber ?? 0);
    const mined = receipt?.status === 0 ? "reverted" : "SUCCEEDED (a bug)";
    attempts.push({ attack: name, expected, refusal, tx: sent.hash, mined });
    console.log(`${mined === "reverted" ? "✓" : "✗"} ${name}: ${refusal} (${sent.hash})`);
  };

  // A real hunt to attack: the Package level, so the target is far away and still, and every move from HOME misses.
  const started = await ok("startHunt(Package)", () => arena.startHunt(LEVELS.package.code, tx(2_000_000n)));
  const huntId: bigint = started.find((e) => e.name === "HuntStarted")!.args.huntId;
  console.log(`hunt ${huntId}`);
  const first = turnPlayed(await ok("turn 1: scan from home", () => arena.play(huntId, HOME, SCAN, "0x", tx(4_000_000n))));
  const turn1 = await outcomeOf(first.hit);

  await attack("Play someone else's hunt", "NotPlayer", stranger, "play", [huntId, HOME, SCAN, turn1.proof], 4_000_000n);
  await attack("Move further than 2 streets", "OutOfReach", owner!, "play", [huntId, cellAt(0, 7), SCAN, turn1.proof], 4_000_000n);
  await attack("Use an action that does not exist", "UnknownAction", owner!, "play", [huntId, HOME, 2, turn1.proof], 4_000_000n);
  await attack("Start a level that does not exist", "UnknownLevel", owner!, "startHunt", [3], 2_000_000n);
  await attack("Skip the proof that the last turn missed", "KMS signature check fails", owner!, "play", [huntId, HOME, SCAN, "0x"], 4_000_000n);
  await attack("Claim a capture with a miss's proof", "KMS signature check fails", owner!, "finish", [huntId, true, turn1.proof], 5_000_000n);
  await attack("End the hunt early as an escape", "NotFinalTurn", owner!, "finish", [huntId, false, turn1.proof], 5_000_000n);
  await attack("Audit a hunt that is still running", "WrongStatus", owner!, "audit", [huntId, "0x", "0x"], 2_500_000n);
  await attack("Abandon someone else's hunt", "NotPlayer", stranger, "abandon", [huntId], 500_000n);

  const second = turnPlayed(await ok("turn 2: net from home, with turn 1's proof", () => arena.play(huntId, HOME, CATCH, turn1.proof, tx(4_000_000n))));
  await attack("Replay turn 1's proof for turn 3", "KMS signature check fails", owner!, "play", [huntId, HOME, SCAN, turn1.proof], 4_000_000n);
  const turn2 = await outcomeOf(second.hit);
  const third = turnPlayed(await ok("turn 3: net", () => arena.play(huntId, HOME, CATCH, turn2.proof, tx(4_000_000n))));
  const turn3 = await outcomeOf(third.hit);
  const fourth = turnPlayed(await ok("turn 4: net (the third and last)", () => arena.play(huntId, HOME, CATCH, turn3.proof, tx(4_000_000n))));
  const turn4 = await outcomeOf(fourth.hit);
  await attack("Throw a fourth net", "NoNetsLeft", owner!, "play", [huntId, HOME, CATCH, turn4.proof], 4_000_000n);

  // Confidentiality: the live target and its spawn, asked for in public and by its own player.
  const target = await atLatest(() => arena.targetHandle(huntId, { blockTag: lastBlock }));
  const refused = async (name: string, read: () => Promise<unknown>) => {
    try {
      await read();
      attempts.push({ attack: name, expected: "refused by Zama's relayer/KMS", refusal: "ANSWERED (a bug)" });
      console.log(`✗ ${name}: answered`);
    } catch (error) {
      const why = (error as Error).message.split("\n")[0]!.slice(0, 160);
      attempts.push({ attack: name, expected: "refused by Zama's relayer/KMS", refusal: why });
      console.log(`✓ ${name}: ${why}`);
    }
  };
  await refused("Publicly decrypt the live target", () => fhevm.publicDecrypt([target]));
  await refused("The player decrypts their own hunt's target", () => fhevm.userDecryptEuint(FhevmType.euint64, target, address, owner!));
  await refused("A stranger decrypts the player's clue", async () => {
    return fhevm.userDecryptEuint(FhevmType.euint8, first.result, address, stranger);
  });

  // End it, then try to rewrite history.
  const ended = await ok("abandon", () => arena.abandon(huntId, tx(3_000_000n)));
  await attack("Play after the hunt ended", "WrongStatus", owner!, "play", [huntId, HOME, SCAN, turn4.proof], 4_000_000n);
  const handles: string[] = [...ended.find((e) => e.name === "HuntEnded")!.args.transcript];
  const transcript = await open(handles);
  const words = transcript.abiEncodedClearValues.slice(2).match(/.{64}/g)!;
  const forged = "0x" + [...words.slice(0, 5), (BigInt("0x" + words[5]!) ^ 1n).toString(16).padStart(64, "0"), ...words.slice(6)].join("");
  await attack("Audit with a tampered record (turn 1's position changed)", "KMS signature check fails", owner!, "audit", [huntId, forged, transcript.decryptionProof], 2_500_000n);
  await ok("audit with the true record", () => arena.audit(huntId, transcript.abiEncodedClearValues, transcript.decryptionProof, tx(2_500_000n)));
  await attack("Audit the same hunt twice", "AlreadyAudited", owner!, "audit", [huntId, transcript.abiEncodedClearValues, transcript.decryptionProof], 2_500_000n);

  const out = resolve(__dirname, `../../../docs/results/${network.name}-rejections-${new Date().toISOString().slice(0, 10)}.json`);
  mkdirSync(resolve(out, ".."), { recursive: true });
  writeFileSync(out, JSON.stringify({ network: network.name, arena: address, huntId: huntId.toString(), stranger: stranger.address, attempts }, null, 2) + "\n");
  const bad = attempts.filter((a) => a.mined === "SUCCEEDED (a bug)" || a.refusal.includes("(a bug)"));
  console.log(`\n${attempts.length} attempts, ${bad.length} got through. Wrote ${out}`);
  if (bad.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
