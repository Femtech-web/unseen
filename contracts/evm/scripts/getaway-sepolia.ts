// Live evidence for GetawayArena (docs/getaway-design.md, verification plan): real chases on Sepolia, every
// clue checked against the rules, every record opened and audited, Zama's relayer asked to break the ACL, and
// every attack attempted against the deployed contract. Attacks are first simulated to read the refusal, then
// sent anyway so each rejection is a mined transaction anyone can look up.
//   npx hardhat run scripts/getaway-sepolia.ts --network sepolia
import { FhevmType } from "@fhevm/hardhat-plugin";
import { ACTION_CODE, DISTRICT_ONE, has, netMask, scanBand } from "@blackops/rules";
import type { Contract, ContractTransactionResponse, HDNodeWallet, Signer, TransactionReceipt, Wallet } from "ethers";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { ethers, fhevm, network } from "hardhat";
import { resolve } from "path";
import type { GetawayArena } from "../types";
import { liveFees } from "./lib/fees";

const HOME = DISTRICT_ONE.hunterStart;
const SCAN = ACTION_CODE.scan;
const NET = ACTION_CODE.catch;
const STATUS = ["None", "Sealed", "Active", "Caught", "Escaped", "GaveUp", "TimedOut", "Closed"];
const GAS = { seal: 8_000_000n, play: 4_000_000n, finish: 4_000_000n, audit: 2_500_000n, close: 300_000n };

type Account = Signer & { address: string };

interface Attempt {
  attack: string;
  expected: string;
  refusal: string;
  tx?: string;
  mined?: "reverted" | "SUCCEEDED (a bug)";
}

interface TurnRow {
  turn: number;
  dest: number;
  action: "scan" | "net";
  band: number | null;
  expectedBand: number | null;
  hit: boolean;
  expectedHit: boolean;
  sendMs: number;
  clueMs: number;
  gasUsed: number;
  executionGas: number;
  tx: string;
}

const ms = (since: number) => Date.now() - since;
const sleep = (t: number) => new Promise((r) => setTimeout(r, t));

function intrinsicGas(data: string): number {
  let gas = 21_000;
  for (let i = 2; i < data.length; i += 2) gas += data.slice(i, i + 2) === "00" ? 4 : 16;
  return gas;
}

async function main() {
  await fhevm.initializeCLIApi();
  const address: string = JSON.parse(readFileSync(resolve(__dirname, `../../../deployments/${network.name}.json`), "utf8")).contracts.GetawayArena.address;
  const [owner] = await ethers.getSigners();
  const hider = owner!;
  const hunter = ethers.Wallet.createRandom().connect(ethers.provider);
  const stranger = ethers.Wallet.createRandom().connect(ethers.provider);
  const arena = (await ethers.getContractAt("GetawayArena", address, hider)) as unknown as GetawayArena;
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  const attempts: Attempt[] = [];
  const refusals: Attempt[] = [];

  const fees = await liveFees();
  // Public nodes lag: nonces are counted here, not re-read between transactions.
  const nonces = new Map<string, number>();
  for (const who of [hider.address, hunter.address, stranger.address]) nonces.set(who, await ethers.provider.getTransactionCount(who, "pending"));
  const next = (who: string) => {
    const n = nonces.get(who)!;
    nonces.set(who, n + 1);
    return n;
  };
  const tx = (gasLimit: bigint, who: string) => ({ gasLimit, nonce: next(who), ...fees });
  // Funding a brand-new account costs ~207k gas on Sepolia, not 21k.
  for (const w of [hunter, stranger]) await (await hider.sendTransaction({ to: w.address, value: ethers.parseEther("0.0005"), ...tx(300_000n, hider.address) })).wait();
  console.log(`arena ${address}\nhider ${hider.address}\nhunter ${hunter.address}\nstranger ${stranger.address}`);

  let lastBlock = 0;
  const mined = async (pending: Promise<ContractTransactionResponse>) => {
    const sent = await pending;
    const receipt = (await sent.wait())!;
    lastBlock = Math.max(lastBlock, receipt.blockNumber);
    return { sent, receipt, events: receipt.logs.map((l) => arena.interface.parseLog(l)).filter((e) => e !== null) };
  };
  const atLatest = async <T>(read: () => Promise<T>): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await read();
      } catch (error) {
        const lagging = /header not found|unknown block|block not found|missing trie|out-of-bounds/i.test((error as Error).message);
        if (!lagging || attempt > 15) throw error;
        await sleep(1_500);
      }
    }
  };
  /** Decryptions the script is entitled to: the coprocessors and the relayer can lag the chain. */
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
  const open = (handles: string[]) => patiently(() => fhevm.publicDecrypt(handles));
  const openBool = async (handle: string) => {
    const decrypted = await open([handle]);
    const value = decrypted.clearValues[handle as `0x${string}`];
    return { value: value === true || value === 1n, proof: decrypted.decryptionProof };
  };

  const seatSig = (seat: HDNodeWallet, id: bigint, who: string) =>
    seat.signMessage(ethers.getBytes(ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["uint256", "address", "uint64", "address"], [chainId, address, id, who]))));
  const chaseIdOf = (from: string, seat: string) => BigInt(ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "address"], [from, seat]))) >> 192n;

  /** Simulate to read the refusal, then send it anyway so the rejection is onchain. */
  const attack = async (name: string, expected: string, who: Account, method: string, args: unknown[], gasLimit: bigint) => {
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
    const outcome = receipt?.status === 0 ? "reverted" : "SUCCEEDED (a bug)";
    attempts.push({ attack: name, expected, refusal, tx: sent.hash, mined: outcome });
    console.log(`${outcome === "reverted" ? "✓" : "✗"} ${name}: ${refusal} (${sent.hash})`);
  };

  const refused = async (name: string, read: () => Promise<unknown>) => {
    try {
      await read();
      refusals.push({ attack: name, expected: "refused by Zama's relayer/KMS", refusal: "ANSWERED (a bug)" });
      console.log(`✗ ${name}: answered`);
    } catch (error) {
      const why = (error as Error).message.split("\n")[0]!.slice(0, 160);
      refusals.push({ attack: name, expected: "refused by Zama's relayer/KMS", refusal: why });
      console.log(`✓ ${name}: ${why}`);
    }
  };

  interface Live {
    name: string;
    id: bigint;
    seat: HDNodeWallet;
    values: number[];
    encrypted: { handles: Uint8Array[]; inputProof: Uint8Array };
    proof: string;
    legal: boolean;
    turns: TurnRow[];
    timings: Record<string, number>;
    seal: { tx: string; gasUsed: number; executionGas: number };
  }

  const seal = async (name: string, values: number[]): Promise<Live> => {
    const seat = ethers.Wallet.createRandom();
    const id = chaseIdOf(hider.address, seat.address);
    let t = Date.now();
    const input = fhevm.createEncryptedInput(address, hider.address);
    for (const v of values) input.add8(v);
    const encrypted = await input.encrypt();
    const encryptMs = ms(t);
    t = Date.now();
    const { sent, receipt, events } = await mined(arena.seal(seat.address, encrypted.handles as never, encrypted.inputProof, tx(GAS.seal, hider.address)));
    const sealMs = ms(t);
    const sealed = events.find((e) => e.name === "ChaseSealed")!.args;
    if (sealed.chaseId !== id) throw new Error(`chase ID ${sealed.chaseId} is not the one computed before broadcast (${id})`);
    t = Date.now();
    const legal = await openBool(sealed.legal);
    const legalMs = ms(t);
    console.log(`\n${name}: chase ${id}, legal ${legal.value} (encrypt ${encryptMs} ms, seal ${sealMs} ms, legal ${legalMs} ms)`);
    return {
      name,
      id,
      seat,
      values,
      encrypted,
      proof: legal.proof,
      legal: legal.value,
      turns: [],
      timings: { encryptMs, sealMs, legalMs },
      seal: { tx: sent.hash, gasUsed: Number(receipt.gasUsed), executionGas: Number(receipt.gasUsed) - intrinsicGas(sent.data) },
    };
  };

  const play = async (chase: Live, dest: number, action: number) => {
    const sig = chase.turns.length === 0 ? await seatSig(chase.seat, chase.id, hunter.address) : "0x";
    let t = Date.now();
    const { sent, receipt, events } = await mined(arena.connect(hunter).play(chase.id, dest, action, chase.proof, sig, tx(GAS.play, hunter.address)));
    const sendMs = ms(t);
    const played = events.find((e) => e.name === "TurnPlayed")!.args;
    t = Date.now();
    const target = chase.values[chase.turns.length]! % 64;
    const [outcome, band] = await Promise.all([
      openBool(played.hit),
      action === SCAN ? patiently(() => fhevm.userDecryptEuint(FhevmType.euint8, played.result, address, hunter as unknown as Wallet)).then(Number) : Promise.resolve(null),
    ]);
    const row: TurnRow = {
      turn: Number(played.turn),
      dest,
      action: action === SCAN ? "scan" : "net",
      band,
      expectedBand: action === SCAN ? scanBand(target, dest) : null,
      hit: outcome.value,
      expectedHit: action === SCAN ? target === dest : has(netMask(dest), target),
      sendMs,
      clueMs: ms(t),
      gasUsed: Number(receipt.gasUsed),
      executionGas: Number(receipt.gasUsed) - intrinsicGas(sent.data),
      tx: sent.hash,
    };
    chase.turns.push(row);
    chase.proof = outcome.proof;
    const ok = row.band === row.expectedBand && row.hit === row.expectedHit;
    console.log(`  ${ok ? "✓" : "✗"} turn ${row.turn}: ${row.action} at ${dest} → ${row.band ?? "-"} (spec ${row.expectedBand ?? "-"}), hit ${row.hit} (${sendMs} + ${row.clueMs} ms)`);
    return { row, events, played };
  };

  const finishAndAudit = async (chase: Live, who: Account, hit: boolean, beforeAudit?: (record: Awaited<ReturnType<typeof open>>) => Promise<void>) => {
    let t = Date.now();
    const { sent, events } = await mined(arena.connect(who).finish(chase.id, hit, chase.proof, tx(GAS.finish, who.address)));
    chase.timings.finishMs = ms(t);
    const status = STATUS[Number(events.find((e) => e.name === "ChaseEnded")!.args.status)]!;
    t = Date.now();
    const handles = [...(await atLatest(() => arena.recordHandles(chase.id, { blockTag: lastBlock })))];
    const record = await open(handles);
    chase.timings.revealMs = ms(t);
    const words = record.abiEncodedClearValues.slice(2).match(/.{64}/g)!.map((w) => BigInt("0x" + w));
    const routeOk = chase.values.every((v, k) => words[1 + k] === 1n << BigInt(v % 64));
    await beforeAudit?.(record);
    t = Date.now();
    const audited = await mined(arena.audit(chase.id, record.abiEncodedClearValues, record.decryptionProof, tx(GAS.audit, hider.address)));
    chase.timings.auditMs = ms(t);
    const verdict = audited.events.find((e) => e.name === "ChaseAudited")!.args;
    console.log(`  ${status}; record route ${routeOk ? "matches" : "DIFFERS FROM"} the sealed values; audit ${verdict.consistent ? "consistent" : `inconsistent at word ${verdict.firstMismatch}`}`);
    return { status, finishTx: sent.hash, auditTx: audited.sent.hash, consistent: verdict.consistent as boolean, routeOk, opened: record };
  };

  const chases: Record<string, unknown>[] = [];
  const summary = (chase: Live, end: Record<string, unknown>) => {
    const { encrypted: _e, seat: _s, proof: _p, ...rest } = chase;
    const { opened: _o, ...kept } = end;
    chases.push({ ...rest, id: chase.id.toString(), ...kept });
  };

  // ── 1. The spec's worked example, sealed with 100 for E5: confirms the mod-64 reading on Sepolia. ──
  const example = await seal("worked example (100 = E5)", [100, 37, 38, 46, 54, 55, 63, 63]);
  if (!example.legal) throw new Error("100 was not read as E5: the spec's mod-64 assumption fails on Sepolia");
  const first = await play(example, 40, SCAN);
  const [routeHandle] = await atLatest(() => arena.routeHandles(example.id, { blockTag: lastBlock }));
  await refused("The sender decrypts their own sealed route", () => fhevm.userDecryptEuint(FhevmType.euint64, routeHandle!, address, hider));
  await refused("The hunter decrypts the route", () => fhevm.userDecryptEuint(FhevmType.euint64, routeHandle!, address, hunter as unknown as Wallet));
  await refused("Publicly decrypt the live route", () => fhevm.publicDecrypt([routeHandle!]));
  await refused("A stranger decrypts the hunter's clue", () => fhevm.userDecryptEuint(FhevmType.euint8, first.played.result, address, stranger as unknown as Wallet));
  await refused("The sender decrypts the hunter's clue", () => fhevm.userDecryptEuint(FhevmType.euint8, first.played.result, address, hider));
  const exampleTurn1Proof = example.proof;
  for (const dest of [33, 35, 37, 46, 55]) await play(example, dest, SCAN);
  summary(example, await finishAndAudit(example, stranger, true));

  // ── 2. An escape: a far route, eight misses with all three nets; the 8th turn opens the record. ──
  const escape = await seal("escape", [7, 6, 5, 4, 4, 5, 6, 7]);
  for (let t = 0; t < 8; t++) {
    const { events } = await play(escape, HOME, t % 3 === 1 ? NET : SCAN);
    if (t === 7 && !events.some((e) => e.name === "RecordOpened")) throw new Error("the 8th turn did not open the record");
  }
  await attack("A ninth turn", "NoTurnsLeft", hunter, "play", [escape.id, HOME, SCAN, escape.proof, "0x"], GAS.play);
  summary(escape, await finishAndAudit(escape, stranger, false));

  // ── 3. A chase to attack, given up by its hunter. ──
  const target = await seal("attacked, then given up", [36, 36, 36, 36, 36, 36, 36, 36]);
  const legalProof = target.proof;
  await attack("Clone the sealed route into another chase", "input proof bound to its sender", stranger, "seal", [ethers.Wallet.createRandom().address, target.encrypted.handles, target.encrypted.inputProof], GAS.seal);
  await attack("Seal the same chase ID twice", "ChaseExists", hider, "seal", [target.seat.address, target.encrypted.handles, target.encrypted.inputProof], GAS.seal);
  await attack("Take the seat without its key", "BadSeatSignature", stranger, "play", [target.id, HOME, SCAN, legalProof, await seatSig(ethers.Wallet.createRandom(), target.id, stranger.address)], GAS.play);
  await attack("Copy the hunter's seat signature (front-run)", "BadSeatSignature", stranger, "play", [target.id, HOME, SCAN, legalProof, await seatSig(target.seat, target.id, hunter.address)], GAS.play);
  await attack("A seat signature made for another chase", "BadSeatSignature", hunter, "play", [target.id, HOME, SCAN, legalProof, await seatSig(target.seat, example.id, hunter.address)], GAS.play);
  await attack("The sender takes their own seat", "SelfChase", hider, "play", [target.id, HOME, SCAN, legalProof, await seatSig(target.seat, target.id, hider.address)], GAS.play);
  await attack("A stranger closes an unstarted chase early", "TooEarly", stranger, "close", [target.id], GAS.close);
  await attack("Audit before the record opens", "NotOpen", stranger, "audit", [target.id, "0x", "0x"], GAS.audit);
  await play(target, 40, SCAN);
  const turn1Proof = target.proof;
  await attack("A second claim with the seat key", "NotHunter", stranger, "play", [target.id, 41, SCAN, turn1Proof, await seatSig(target.seat, target.id, stranger.address)], GAS.play);
  await attack("The legality proof on turn 2", "KMS signature check fails", hunter, "play", [target.id, 41, SCAN, legalProof, "0x"], GAS.play);
  await attack("Another chase's miss proof", "KMS signature check fails", hunter, "play", [target.id, 41, SCAN, exampleTurn1Proof, "0x"], GAS.play);
  await attack("Move further than 2 streets", "OutOfReach", hunter, "play", [target.id, 35, SCAN, turn1Proof, "0x"], GAS.play);
  await attack("An action that does not exist", "UnknownAction", hunter, "play", [target.id, 41, 2, turn1Proof, "0x"], GAS.play);
  await attack("A stranger ends it as an escape on turn 1", "TooEarly", stranger, "finish", [target.id, false, turn1Proof], GAS.finish);
  await attack("Claim a capture with a miss's proof", "KMS signature check fails", stranger, "finish", [target.id, true, turn1Proof], GAS.finish);
  await attack("The sender closes a started chase", "WrongStatus", hider, "close", [target.id], GAS.close);
  for (const dest of [41, 41, 41]) await play(target, dest, NET);
  await attack("A fourth net", "NoNetsLeft", hunter, "play", [target.id, 41, NET, target.proof, "0x"], GAS.play);
  await attack("Replay turn 1's proof on turn 5", "KMS signature check fails", hunter, "play", [target.id, 41, SCAN, turn1Proof, "0x"], GAS.play);
  // The forged audit goes in while the record is open and unaudited, so only the KMS proof check can refuse it.
  const gaveUp = await finishAndAudit(target, hunter, false, async (record) => {
    const words = record.abiEncodedClearValues.slice(2).match(/.{64}/g)!;
    const forged = "0x" + words.map((w, i) => (i === 9 ? (BigInt("0x" + w) ^ 1n).toString(16).padStart(64, "0") : w)).join("");
    await attack("Audit with a tampered record (turn 1's clue)", "KMS signature check fails", stranger, "audit", [target.id, forged, record.decryptionProof], GAS.audit);
  });
  await attack("Play after the chase ended", "WrongStatus", hunter, "play", [target.id, 41, SCAN, target.proof, "0x"], GAS.play);
  await attack("Finish twice", "WrongStatus", stranger, "finish", [target.id, false, target.proof], GAS.finish);
  await attack("Audit twice", "AlreadyAudited", stranger, "audit", [target.id, gaveUp.opened.abiEncodedClearValues, gaveUp.opened.decryptionProof], GAS.audit);
  summary(target, gaveUp);

  // ── 4. An illegal route (7 → 8 crosses a row end): sealed as illegal, and it cannot be started. ──
  const illegal = await seal("illegal (7 → 8)", [7, 8, 8, 8, 8, 8, 8, 8]);
  if (illegal.legal) throw new Error("7 → 8 was sealed as legal");
  await attack("Start an illegal route with its own proof", "KMS signature check fails", hunter, "play", [illegal.id, HOME, SCAN, illegal.proof, await seatSig(illegal.seat, illegal.id, hunter.address)], GAS.play);
  await mined(arena.close(illegal.id, tx(GAS.close, hider.address)));
  summary(illegal, { status: "Closed" });

  // ── 5. A chase withdrawn before anyone started it stays sealed. ──
  const withdrawn = await seal("withdrawn", [36, 37, 38, 46, 54, 55, 63, 62]);
  await mined(arena.close(withdrawn.id, tx(GAS.close, hider.address)));
  const [closedRoute] = await atLatest(() => arena.routeHandles(withdrawn.id, { blockTag: lastBlock }));
  await refused("Publicly decrypt a closed chase's route", () => fhevm.publicDecrypt([closedRoute!]));
  await attack("Start a closed chase", "WrongStatus", hunter, "play", [withdrawn.id, HOME, SCAN, withdrawn.proof, await seatSig(withdrawn.seat, withdrawn.id, hunter.address)], GAS.play);
  summary(withdrawn, { status: "Closed" });

  // Side channels: the same work whatever the hidden values (calldata, which differs, is excluded).
  const sealExecution = [example, escape, target, illegal, withdrawn].map((c) => c.seal.executionGas);
  const firstScanAt40 = [example, target].map((c) => c.turns[0]!.executionGas);

  const all = [example, escape, target].flatMap((c) => c.turns);
  const wrong = all.filter((r) => r.band !== r.expectedBand || r.hit !== r.expectedHit);
  const bad = [...attempts, ...refusals].filter((a) => a.mined === "SUCCEEDED (a bug)" || a.refusal.includes("(a bug)"));
  const out = resolve(__dirname, `../../../docs/results/getaway-sepolia-${new Date().toISOString().slice(0, 10)}.json`);
  mkdirSync(resolve(out, ".."), { recursive: true });
  writeFileSync(
    out,
    JSON.stringify(
      {
        network: network.name,
        arena: address,
        accounts: { hider: hider.address, hunter: hunter.address, stranger: stranger.address },
        summary: { liveTurns: all.length, wrongClues: wrong.length, attempts: attempts.length, refusals: refusals.length, gotThrough: bad.length, sealExecution, firstScanAt40 },
        chases,
        attempts,
        refusals,
      },
      (_, v) => (typeof v === "bigint" ? v.toString() : v),
      2,
    ) + "\n",
  );
  console.log(`\n${all.length} live turns, ${wrong.length} wrong; ${attempts.length} attacks + ${refusals.length} decryption attempts, ${bad.length} got through.`);
  console.log(`seal execution gas ${sealExecution.join(", ")}; first scan at 40 ${firstScanAt40.join(", ")}`);
  console.log(`wrote ${out}`);
  if (wrong.length || bad.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
