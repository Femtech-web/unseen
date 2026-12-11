// Does asking for a turn's decryptions a moment after its block make them answer sooner? Plays live Getaway chases on
// the deployed GetawayArena whose turns alternate between asking at once and asking after DELAY_MS, with the same
// relayer calls the browser makes (one user-decryption permit, 20 s per attempt, 800 ms between attempts).
// An experiment, not part of the game.
//   DELAY_MS=1200 CHASES=2 LABEL=raced npx hardhat run scripts/experiments/decrypt-timing.ts --network sepolia
import { ACTION_CODE, DISTRICT_ONE, scanBand } from "@blackops/rules";
import { SepoliaConfig, createInstance } from "@zama-fhe/relayer-sdk/node";
import type { ContractTransactionResponse } from "ethers";
import { readFileSync, writeFileSync } from "fs";
import { ethers, network } from "hardhat";
import { resolve } from "path";
import type { GetawayArena } from "../../types";
import { liveFees } from "../lib/fees";

const DELAY_MS = Number(process.env.DELAY_MS ?? 1200);
const CHASES = Number(process.env.CHASES ?? 2);
const ATTEMPT_MS = 20_000;
const HIDEOUT = 7; // H1, held all 8 turns: the hunter never reaches it, so every chase runs to turn 8.
const PATH = [48, 56]; // A7 and A8 in turn
const GAS = { seal: 8_000_000n, play: 4_000_000n, finish: 4_000_000n };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// The app's RPC nodes, raced for receipts as the app does (apps/web/src/config.ts).
const RPCS = ["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.gateway.tenderly.co"];
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

/** The app's retry loop: each attempt capped, a short pause between attempts. Times from `since`. */
async function answered<T>(since: number, read: () => Promise<T>) {
  const attempts: { ms: number; end: "answer" | "error" | "cut" }[] = [];
  for (;;) {
    const started = Date.now();
    try {
      const value = await Promise.race([read(), sleep(ATTEMPT_MS).then(() => Promise.reject(new Error("cut")))]);
      attempts.push({ ms: Date.now() - started, end: "answer" });
      return { value, ms: Date.now() - since, attempts };
    } catch (error) {
      attempts.push({ ms: Date.now() - started, end: (error as Error).message === "cut" ? "cut" : "error" });
      if (Date.now() - since > 120_000) throw error;
      await sleep(800);
    }
  }
}

async function main() {
  const rpc = (network.config as { url: string }).url;
  const address: string = JSON.parse(readFileSync(resolve(__dirname, `../../../../deployments/${network.name}.json`), "utf8")).contracts.GetawayArena.address;
  const fhe = await createInstance({ ...SepoliaConfig, network: rpc });
  const [hider] = await ethers.getSigners();
  const hunter = ethers.Wallet.createRandom().connect(ethers.provider);
  const arena = (await ethers.getContractAt("GetawayArena", address, hider!)) as unknown as GetawayArena;
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  const fees = await liveFees();
  const nonces = new Map<string, number>();
  const tx = async (gasLimit: bigint, who: string) => {
    const nonce = nonces.get(who) ?? (await ethers.provider.getTransactionCount(who, "pending"));
    nonces.set(who, nonce + 1);
    return { gasLimit, nonce, ...fees };
  };
  // Receipts polled every second from whichever node has them first, like the app (ethers' wait() polls every 4 s).
  const nodes = RPCS.map((url) => new ethers.JsonRpcProvider(url, chainId, { staticNetwork: true }));
  const mined = async (pending: Promise<ContractTransactionResponse>) => {
    const { hash } = await pending;
    for (;;) {
      const receipt = await Promise.any(nodes.map((n) => n.getTransactionReceipt(hash).then((r) => r ?? Promise.reject(new Error("pending"))))).catch(() => null);
      if (receipt) {
        if (receipt.status !== 1) throw new Error(`reverted: ${hash}`);
        return { receipt, events: receipt.logs.map((l) => arena.interface.parseLog(l)).filter((e) => e !== null) };
      }
      await sleep(1_000);
    }
  };
  await (await hider!.sendTransaction({ to: hunter.address, value: ethers.parseEther("0.0006"), ...(await tx(300_000n, hider!.address)) })).wait();

  // One permit for the hunter's clues, as the app keeps one per day.
  const { publicKey, privateKey } = fhe.generateKeypair();
  const start = Math.floor(Date.now() / 1000);
  const typed = fhe.createEIP712(publicKey, [address], start, 1);
  const signature = await hunter.signTypedData(typed.domain, { UserDecryptRequestVerification: [...typed.types.UserDecryptRequestVerification] }, typed.message);
  const readClue = (handle: string) =>
    fhe.userDecrypt([{ handle, contractAddress: address }], privateKey, publicKey, signature.replace(/^0x/, ""), [address], hunter.address, start, 1);
  console.log(`arena ${address}; hunter ${hunter.address}; delayed turns wait ${DELAY_MS} ms`);

  const turns: Record<string, unknown>[] = [];
  for (let c = 0; c < CHASES; c++) {
    const seat = ethers.Wallet.createRandom();
    const input = fhe.createEncryptedInput(address, hider!.address);
    for (let k = 0; k < 8; k++) input.add8(HIDEOUT);
    const encrypted = await input.encrypt();
    const { events } = await mined(arena.seal(seat.address, encrypted.handles as never, encrypted.inputProof, await tx(GAS.seal, hider!.address)));
    const sealed = events.find((e) => e.name === "ChaseSealed")!.args;
    const id = sealed.chaseId as bigint;
    let proof = (await answered(Date.now(), () => fhe.publicDecrypt([sealed.legal]))).value.decryptionProof;
    console.log(`\nchase ${id}`);
    for (let t = 0; t < 8; t++) {
      const dest = PATH[t % 2]!;
      const sig =
        t === 0
          ? await seat.signMessage(ethers.getBytes(ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["uint256", "address", "uint64", "address"], [chainId, address, id, hunter.address]))))
          : "0x";
      const sent = Date.now();
      const { receipt, events: logs } = await mined(arena.connect(hunter).play(id, dest, ACTION_CODE.scan, proof, sig, await tx(GAS.play, hunter.address)));
      const landed = Date.now();
      const played = logs.find((e) => e.name === "TurnPlayed")!.args;
      const delayed = t % 2 === 0;
      if (delayed) await sleep(DELAY_MS);
      const [clue, hit] = await Promise.all([answered(landed, () => readClue(played.result)), answered(landed, () => fhe.publicDecrypt([played.hit]))]);
      proof = hit.value.decryptionProof;
      const band = Number((clue.value as Record<string, unknown>)[played.result]);
      const row = {
        chase: id.toString(),
        turn: t + 1,
        delayed,
        txMs: landed - sent,
        clueMs: clue.ms,
        proofMs: hit.ms,
        clueAttempts: clue.attempts,
        proofAttempts: hit.attempts,
        clueTrue: band === scanBand(HIDEOUT, dest),
        tx: receipt.hash,
      };
      turns.push(row);
      console.log(`turn ${t + 1} ${delayed ? "delayed  " : "immediate"} tx ${row.txMs} ms, receipt→clue ${row.clueMs} ms (${clue.attempts.length}), receipt→proof ${row.proofMs} ms (${hit.attempts.length})`);
    }
    await mined(arena.connect(hunter).finish(id, false, proof, await tx(GAS.finish, hunter.address)));
  }

  const pick = (delayed: boolean, key: "clueMs" | "proofMs") => turns.filter((r) => r.delayed === delayed).map((r) => r[key] as number);
  const summary = {
    delayMs: DELAY_MS,
    turns: turns.length,
    allCluesTrue: turns.every((r) => r.clueTrue),
    medianMs: {
      immediateClue: median(pick(false, "clueMs")),
      delayedClue: median(pick(true, "clueMs")),
      immediateProof: median(pick(false, "proofMs")),
      delayedProof: median(pick(true, "proofMs")),
    },
  };
  console.log(`\n${JSON.stringify(summary, null, 2)}`);
  const out = resolve(__dirname, `../../../../docs/results/decrypt-timing-${network.name}-${new Date().toISOString().slice(0, 10)}${process.env.LABEL ? `-${process.env.LABEL}` : ""}.json`);
  writeFileSync(out, JSON.stringify({ network: network.name, arena: address, hunter: hunter.address, summary, turns }, null, 2) + "\n");
  console.log(`wrote ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
