// Live evidence for GetawayArena's two windows (docs/getaway-design.md, timeouts): a chase whose hunter goes quiet
// is ended by a stranger once TURN_WINDOW has passed (TimedOut, and the record opens), and a chase nobody starts is
// closed by a stranger once JOIN_WINDOW has passed (Closed, and the route stays sealed). Run it once to set both
// up; run it again after a day, and again after a week, to finish them. Each run says what is still pending.
//   npx hardhat run scripts/getaway-timeouts.ts --network sepolia
import { ACTION_CODE, DISTRICT_ONE } from "@blackops/rules";
import type { ContractTransactionResponse } from "ethers";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { ethers, fhevm, network } from "hardhat";
import { resolve } from "path";
import type { GetawayArena } from "../types";
import { liveFees } from "./lib/fees";

const STATUS = ["None", "Sealed", "Active", "Caught", "Escaped", "GaveUp", "TimedOut", "Closed"];
const GAS = { seal: 8_000_000n, play: 4_000_000n, finish: 4_000_000n, audit: 2_500_000n, close: 300_000n };
const ROUTE = [36, 36, 36, 36, 36, 36, 36, 36];

interface Step {
  what: string;
  tx: string;
  at: string;
  result?: string;
}

interface Plan {
  network: string;
  arena: string;
  quiet: { id: string; hunter: string; turnAt: number; endableAt: string; steps: Step[]; done: boolean };
  unstarted: { id: string; sealedAt: number; closableAt: string; steps: Step[]; done: boolean };
}

const sleep = (t: number) => new Promise((r) => setTimeout(r, t));
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

async function main() {
  await fhevm.initializeCLIApi();
  const address: string = JSON.parse(readFileSync(resolve(__dirname, `../../../deployments/${network.name}.json`), "utf8")).contracts.GetawayArena.address;
  const out = resolve(__dirname, `../../../docs/results/getaway-timeouts-${network.name}.json`);
  const [owner] = await ethers.getSigners();
  const arena = (await ethers.getContractAt("GetawayArena", address, owner!)) as unknown as GetawayArena;
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  const [joinWindow, turnWindow] = (await Promise.all([arena.JOIN_WINDOW(), arena.TURN_WINDOW()])).map(Number);
  const fees = await liveFees();
  const nonces = new Map<string, number>();
  const tx = async (gasLimit: bigint, who: string) => {
    const nonce = nonces.get(who) ?? (await ethers.provider.getTransactionCount(who, "pending"));
    nonces.set(who, nonce + 1);
    return { gasLimit, nonce, ...fees };
  };
  const mined = async (pending: Promise<ContractTransactionResponse>) => {
    const sent = await pending;
    const receipt = (await sent.wait())!;
    return { sent, receipt, events: receipt.logs.map((l) => arena.interface.parseLog(l)).filter((e) => e !== null) };
  };
  const patiently = async <T>(read: () => Promise<T>, tries = 40): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await read();
      } catch (error) {
        if (attempt >= tries) throw error;
        await sleep(2_000);
      }
    }
  };
  const openBool = async (handle: string) => {
    const opened = await patiently(() => fhevm.publicDecrypt([handle]));
    const value = opened.clearValues[handle as `0x${string}`];
    return { value: value === true || value === 1n, proof: opened.decryptionProof };
  };
  const funded = async (value: string) => {
    const wallet = ethers.Wallet.createRandom().connect(ethers.provider);
    await (await owner!.sendTransaction({ to: wallet.address, value: ethers.parseEther(value), ...(await tx(300_000n, owner!.address)) })).wait();
    return wallet;
  };
  const seal = async () => {
    const seat = ethers.Wallet.createRandom();
    const input = fhevm.createEncryptedInput(address, owner!.address);
    for (const v of ROUTE) input.add8(v);
    const encrypted = await input.encrypt();
    const { sent, events } = await mined(arena.seal(seat.address, encrypted.handles as never, encrypted.inputProof, await tx(GAS.seal, owner!.address)));
    const sealed = events.find((e) => e.name === "ChaseSealed")!.args;
    return { seat, id: sealed.chaseId as bigint, legal: sealed.legal as string, tx: sent.hash };
  };
  const now = async () => Number((await ethers.provider.getBlock("latest"))!.timestamp);
  const save = (plan: Plan) => writeFileSync(out, JSON.stringify(plan, null, 2) + "\n");

  if (!existsSync(out)) {
    // ── Set up: one chase played once and then left, one chase never started. ──
    const hunter = await funded("0.0003");
    const quiet = await seal();
    const legal = await openBool(quiet.legal);
    const claim = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["uint256", "address", "uint64", "address"], [chainId, address, quiet.id, hunter.address]));
    const seatSig = await quiet.seat.signMessage(ethers.getBytes(claim));
    const played = await mined(
      arena.connect(hunter).play(quiet.id, DISTRICT_ONE.hunterStart, ACTION_CODE.scan, legal.proof, seatSig, await tx(GAS.play, hunter.address)),
    );
    const turnAt = Number((await ethers.provider.getBlock(played.receipt.blockNumber))!.timestamp);
    const quietSealedAt = Number((await arena.chaseOf(quiet.id)).sealedAt);
    const unstarted = await seal();
    const sealedAt = Number((await arena.chaseOf(unstarted.id)).sealedAt);
    const plan: Plan = {
      network: network.name,
      arena: address,
      quiet: {
        id: quiet.id.toString(),
        hunter: hunter.address,
        turnAt,
        endableAt: iso(turnAt + turnWindow),
        steps: [
          { what: "sealed", tx: quiet.tx, at: iso(quietSealedAt) },
          { what: "turn 1, then the hunter goes quiet", tx: played.sent.hash, at: iso(turnAt) },
        ],
        done: false,
      },
      unstarted: { id: unstarted.id.toString(), sealedAt, closableAt: iso(sealedAt + joinWindow), steps: [{ what: "sealed", tx: unstarted.tx, at: iso(sealedAt) }], done: false },
    };
    save(plan);
    console.log(`quiet chase ${plan.quiet.id}: anyone may end it from ${plan.quiet.endableAt}`);
    console.log(`unstarted chase ${plan.unstarted.id}: anyone may close it from ${plan.unstarted.closableAt}`);
    console.log(`wrote ${out}`);
    return;
  }

  // ── Later runs: finish whatever the clock now allows. ──
  const plan = JSON.parse(readFileSync(out, "utf8")) as Plan;
  const t = await now();
  const stranger = !plan.quiet.done || !plan.unstarted.done ? await funded("0.0002") : null;

  if (!plan.quiet.done) {
    const id = BigInt(plan.quiet.id);
    const info = await arena.chaseOf(id);
    if (t < Number(info.lastTurnAt) + turnWindow) {
      console.log(`quiet chase: ${Number(info.lastTurnAt) + turnWindow - t} s until anyone may end it`);
    } else {
      const [, , , hit] = await arena.turnOf(id, Number(info.turn) - 1);
      const last = await openBool(hit);
      const ended = await mined(arena.connect(stranger!).finish(id, last.value, last.proof, await tx(GAS.finish, stranger!.address)));
      const status = STATUS[Number(ended.events.find((e) => e.name === "ChaseEnded")!.args.status)]!;
      const handles = [...(await arena.recordHandles(id))];
      const record = await patiently(() => fhevm.publicDecrypt(handles));
      const audited = await mined(arena.connect(stranger!).audit(id, record.abiEncodedClearValues, record.decryptionProof, await tx(GAS.audit, stranger!.address)));
      const verdict = audited.events.find((e) => e.name === "ChaseAudited")!.args;
      plan.quiet.steps.push(
        { what: "a stranger ends it after TURN_WINDOW", tx: ended.sent.hash, at: iso(await now()), result: status },
        { what: "the opened record is audited", tx: audited.sent.hash, at: iso(await now()), result: verdict.consistent ? "consistent" : "inconsistent" },
      );
      plan.quiet.done = status === "TimedOut" && verdict.consistent;
      console.log(`quiet chase: ${status}, record ${verdict.consistent ? "consistent" : "INCONSISTENT"}`);
    }
  }

  if (!plan.unstarted.done) {
    const id = BigInt(plan.unstarted.id);
    if (t < plan.unstarted.sealedAt + joinWindow) {
      console.log(`unstarted chase: ${plan.unstarted.sealedAt + joinWindow - t} s until anyone may close it`);
    } else {
      const closed = await mined(arena.connect(stranger!).close(id, await tx(GAS.close, stranger!.address)));
      const status = STATUS[Number((await arena.chaseOf(id, { blockTag: closed.receipt.blockNumber })).status)]!;
      const [route] = await arena.routeHandles(id);
      const refusal = await fhevm.publicDecrypt([route!]).then(
        () => "ANSWERED (a bug)",
        (e: Error) => e.message.split("\n")[0]!.slice(0, 160),
      );
      plan.unstarted.steps.push(
        { what: "a stranger closes it after JOIN_WINDOW", tx: closed.sent.hash, at: iso(await now()), result: status },
        { what: "the closed route stays sealed: public decryption", tx: "", at: iso(await now()), result: refusal },
      );
      plan.unstarted.done = status === "Closed" && !refusal.includes("(a bug)");
      console.log(`unstarted chase: ${status}; public decryption of its route: ${refusal}`);
    }
  }
  save(plan);
  console.log(`wrote ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
