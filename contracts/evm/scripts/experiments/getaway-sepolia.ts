// Getaway feasibility on live Sepolia: deploy the GetawaySpike experiment, seal one route, hunt it with a
// separate key, and time every wait a player would see. An experiment, not a deployment of the game.
//   OUT=<file.json> npx hardhat run scripts/experiments/getaway-sepolia.ts --network sepolia
import { FhevmType } from "@fhevm/hardhat-plugin";
import { ACTION_CODE, DISTRICT_ONE, bit, cellAt, scanBand } from "@blackops/rules";
import type { ContractTransactionResponse } from "ethers";
import { writeFileSync } from "fs";
import { ethers, fhevm, network } from "hardhat";
import { districtArgs } from "../../test/helpers/district";
import type { GetawaySpike } from "../../types";
import { liveFees } from "../lib/fees";

// Planned in the browser prototype's QA: E5 F5 G5 G6 G7 H7 H8 H8. The hunt path catches it on turn 6.
const ROUTE = [36, 37, 38, 46, 54, 55, 63, 63];
const PATH = [cellAt(5, 0), cellAt(4, 1), cellAt(4, 3), cellAt(4, 5), cellAt(5, 6), cellAt(6, 7)];

const since = (t: number) => Date.now() - t;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The gateway can lag the chain by a few seconds: retry what this caller is entitled to. */
async function retry<T>(read: () => Promise<T>, attempts = 25): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await read();
    } catch (error) {
      if (i >= attempts) throw error;
      await sleep(2_000);
    }
  }
}

async function refused(read: () => Promise<unknown>): Promise<string> {
  try {
    await read();
    return "ANSWERED (a bug)";
  } catch (error) {
    return (error as Error).message.split("\n")[0]!.slice(0, 120);
  }
}

async function main() {
  if (network.name !== "sepolia") throw new Error("run with --network sepolia");
  await fhevm.initializeCLIApi();
  const [hider] = await ethers.getSigners();
  const hunter = ethers.Wallet.createRandom().connect(ethers.provider);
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
  const mined = async (pending: Promise<ContractTransactionResponse>) => {
    const t = Date.now();
    const receipt = (await (await pending).wait())!;
    return { receipt, ms: since(t), gas: Number(receipt.gasUsed) };
  };

  // Sepolia now prices new state far higher: ~207k gas to fund a new account, ~16M to deploy this contract.
  await (await hider!.sendTransaction({ to: hunter.address, value: ethers.parseEther("0.002"), ...tx(300_000n, hider!.address) })).wait();
  const factory = await ethers.getContractFactory("GetawaySpike", hider);
  const deployed = await factory.deploy(...districtArgs(), tx(20_000_000n, hider!.address));
  await deployed.waitForDeployment();
  const spike = deployed as unknown as GetawaySpike;
  const address = await spike.getAddress();
  console.log(`GetawaySpike ${address}; hunter ${hunter.address}`);

  // Seal: encrypt in the client, then one transaction.
  let t = Date.now();
  const input = fhevm.createEncryptedInput(address, hider!.address);
  for (const c of ROUTE) input.add8(c);
  const encrypted = await input.encrypt();
  const encryptMs = since(t);
  const sealed = await mined(spike.seal(hunter.address, encrypted.handles as never, encrypted.inputProof, tx(12_000_000n, hider!.address)));
  const chaseId = await retry(() => spike.chaseCount({ blockTag: sealed.receipt.blockNumber }));
  const legalHandle = sealed.receipt.logs.map((l) => spike.interface.parseLog(l)).find((e) => e?.name === "Sealed")!.args.legal as string;
  t = Date.now();
  const legal = await retry(() => fhevm.publicDecrypt([legalHandle]));
  const legalMs = since(t);
  console.log(`sealed chase ${chaseId}: encrypt ${encryptMs} ms, seal ${sealed.ms} ms (${sealed.gas} gas), legal=${legal.clearValues[legalHandle as `0x${string}`]} after ${legalMs} ms`);

  // Who can read the sealed route while the chase runs.
  const handles = await retry(() => spike.routeHandles(chaseId, { blockTag: sealed.receipt.blockNumber }));
  const hiderReads = await retry(() => fhevm.userDecryptEuint(FhevmType.euint64, handles[3], address, hider!));
  const acl = {
    hiderReadsOwnRoute: hiderReads === bit(ROUTE[3]!),
    hunterReadsRoute: await refused(() => fhevm.userDecryptEuint(FhevmType.euint64, handles[3], address, hunter)),
    publicReadsRoute: await refused(() => fhevm.publicDecrypt([handles[3]])),
  };
  console.log("acl", acl);

  // The hunt: what the hunter waits for each turn is the transaction plus its own clue.
  let proof = legal.decryptionProof;
  const turns: { turn: number; dest: number; sendMs: number; clueMs: number; hitMs: number; waitMs: number; gas: number; clueTrue: boolean; hit: boolean }[] = [];
  let hit = false;
  for (const [i, dest] of PATH.entries()) {
    const played = await mined(spike.connect(hunter).play(chaseId, dest, ACTION_CODE.scan, proof, tx(3_000_000n, hunter.address)));
    const event = played.receipt.logs.map((l) => spike.interface.parseLog(l)).find((e) => e?.name === "TurnPlayed")!.args;
    t = Date.now();
    const [band, opened] = await Promise.all([
      retry(() => fhevm.userDecryptEuint(FhevmType.euint8, event.result, address, hunter)).then((b) => ({ b, ms: since(t) })),
      retry(() => fhevm.publicDecrypt([event.hit])).then((o) => ({ o, ms: since(t) })),
    ]);
    hit = opened.o.clearValues[event.hit as `0x${string}`] === true;
    proof = opened.o.decryptionProof;
    const turn = { turn: i + 1, dest, sendMs: played.ms, clueMs: band.ms, hitMs: opened.ms, waitMs: played.ms + Math.max(band.ms, opened.ms), gas: played.gas, clueTrue: Number(band.b) === scanBand(ROUTE[i]!, dest), hit };
    turns.push(turn);
    console.log(`turn ${turn.turn}: wait ${turn.waitMs} ms (tx ${turn.sendMs}, clue ${turn.clueMs}, hit ${turn.hitMs}), ${turn.gas} gas, clue true ${turn.clueTrue}, hit ${hit}`);
    if (hit) break;
  }

  // The end: one transaction opens the route, then anyone can replay it.
  const finished = await mined(spike.connect(hunter).finish(chaseId, hit, proof, tx(4_000_000n, hunter.address)));
  const opened: string[] = [...finished.receipt.logs.map((l) => spike.interface.parseLog(l)).find((e) => e?.name === "Ended")!.args.route];
  t = Date.now();
  const reveal = await retry(() => fhevm.publicDecrypt(opened));
  const revealMs = since(t);
  const revealed = opened.slice(0, ROUTE.length).map((h) => Math.log2(Number(reveal.clearValues[h as `0x${string}`])));
  const replayMatches = JSON.stringify(revealed) === JSON.stringify(ROUTE);
  console.log(`finish ${finished.ms} ms (${finished.gas} gas), reveal ${revealMs} ms, route replay matches: ${replayMatches}`);

  const sorted = turns.map((x) => x.waitMs).sort((a, b) => a - b);
  const result = {
    network: network.name,
    spike: address,
    chaseId: chaseId.toString(),
    hunter: hunter.address,
    seal: { encryptMs, ms: sealed.ms, gas: sealed.gas, legalMs, tx: sealed.receipt.hash },
    acl,
    turns,
    turnWaitP50Ms: sorted[Math.floor(sorted.length / 2)],
    finish: { ms: finished.ms, gas: finished.gas, revealMs, replayMatches, tx: finished.receipt.hash },
  };
  if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(result, null, 2) + "\n");
  console.log(`\nturn wait p50 ${result.turnWaitP50Ms} ms over ${turns.length} turns`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
