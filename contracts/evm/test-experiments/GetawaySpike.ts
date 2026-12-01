// Getaway feasibility spike on the FHEVM mock. Not part of `make test`: run it with
//   npx hardhat test test-experiments/GetawaySpike.ts
// It answers one question before any real build: can a sealed route be checked, hunted and revealed within
// Sepolia's FHE limits, with the right people refused?
import { FhevmType } from "@fhevm/hardhat-plugin";
import {
  ACTION_CODE,
  Belief,
  DIRS,
  DISTRICT_ONE,
  LEVELS,
  bit,
  cells,
  deductionHunter,
  has,
  netMask,
  scanBand,
  seededRng,
  step,
  type Band,
  type Cell,
  type Rng,
} from "@blackops/rules";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import type { ContractTransactionResponse } from "ethers";
import { ethers, fhevm } from "hardhat";
import type { GetawaySpike } from "../types";
import { districtArgs } from "../test/helpers/district";

const LIMITS = { hcu: 20_000_000, depth: 5_000_000 };
const map = DISTRICT_ONE;
const level = LEVELS.courier;
const neighbours = (c: Cell): Cell[] => DIRS.map((d) => step(c, d, map.walk)).filter((n): n is Cell => n !== null);
const pick = <T>(xs: readonly T[], rng: Rng): T => xs[Math.floor(rng() * xs.length)]!;

function walkRoute(rng: Rng): Cell[] {
  const route = [pick(map.spawns, rng)];
  while (route.length < level.maxTurns) route.push(pick([route.at(-1)!, ...neighbours(route.at(-1)!)], rng));
  return route;
}

interface Sample {
  kind: string;
  gasUsed: number;
  hcu: number;
  depth: number;
}

describe("GetawaySpike (experiment)", function () {
  let spike: GetawaySpike;
  let address: string;
  let hider: HardhatEthersSigner;
  let hunter: HardhatEthersSigner;
  let stranger: HardhatEthersSigner;
  const samples: Sample[] = [];

  const send = async (kind: string, pending: Promise<ContractTransactionResponse>) => {
    const receipt = (await (await pending).wait())!;
    const hcu = fhevm.computeTransactionHCU(receipt);
    samples.push({ kind, gasUsed: Number(receipt.gasUsed), hcu: hcu.globalHCU, depth: hcu.maxHCUDepth });
    return receipt;
  };

  const seal = async (route: Cell[]) => {
    const input = fhevm.createEncryptedInput(address, hider.address);
    for (const c of route) input.add8(c);
    const encrypted = await input.encrypt();
    await send("seal", spike.connect(hider).seal(hunter.address, encrypted.handles as never, encrypted.inputProof));
    return spike.chaseCount();
  };

  const publicBool = async (handle: string) => {
    const decrypted = await fhevm.publicDecrypt([handle]);
    const value = decrypted.clearValues[handle as `0x${string}`];
    return { value: value === true || value === 1n, proof: decrypted.decryptionProof };
  };

  before(async function () {
    if (!fhevm.isMock) this.skip();
    [, hider, hunter, stranger] = (await ethers.getSigners()) as HardhatEthersSigner[];
    spike = (await ethers.deployContract("GetawaySpike", districtArgs())) as unknown as GetawaySpike;
    await spike.waitForDeployment();
    address = await spike.getAddress();
    await fhevm.assertCoprocessorInitialized(spike, "GetawaySpike");
    // The first chase pays the zero-to-nonzero write of chaseCount; measure from the second.
    await seal(walkRoute(seededRng(1)));
    samples.length = 0;
  });

  after(function () {
    if (!samples.length) return;
    const rows = new Map<string, Sample[]>();
    for (const s of samples) rows.set(s.kind, [...(rows.get(s.kind) ?? []), s]);
    console.log("\n      tx            gas (max)   HCU (max, % of 20M)   depth (max, % of 5M)");
    for (const [kind, list] of rows) {
      const max = (f: (s: Sample) => number) => Math.max(...list.map(f));
      console.log(
        `      ${kind.padEnd(12)} ${String(max((s) => s.gasUsed)).padStart(10)}   ${String(max((s) => s.hcu)).padStart(10)} (${((100 * max((s) => s.hcu)) / LIMITS.hcu).toFixed(1)}%)   ${String(max((s) => s.depth)).padStart(10)} (${((100 * max((s) => s.depth)) / LIMITS.depth).toFixed(1)}%)   n=${list.length}`
      );
    }
  });

  for (const seed of [7, 8, 9]) {
    it(`route ${seed}: sealed legal, hunted with private clues, refused to everyone else, revealed and replayed`, async function () {
      const route = walkRoute(seededRng(seed));
      const chaseId = await seal(route);
      const [, , , , , legalHandle] = await spike.chaseOf(chaseId);
      const legal = await publicBool(legalHandle);
      expect(legal.value, "a walked route is legal").to.equal(true);

      // While sealed: only the hider reads the route.
      const handles = await spike.routeHandles(chaseId);
      expect(Number(await fhevm.userDecryptEuint(FhevmType.euint64, handles[3], address, hider))).to.equal(Number(bit(route[3]!)));
      await expect(fhevm.userDecryptEuint(FhevmType.euint64, handles[3], address, hunter), "the hunter reads the route").to.be.rejected;
      await expect(fhevm.userDecryptEuint(FhevmType.euint64, handles[3], address, stranger), "a stranger reads the route").to.be.rejected;
      await expect(fhevm.publicDecrypt([handles[3]]), "the public reads the route").to.be.rejected;
      await expect(spike.connect(stranger).play(chaseId, map.hunterStart, ACTION_CODE.scan, legal.proof)).to.be.revertedWithCustomError(spike, "NotHunter");

      // A careful hunter who assumes any walker, with its clues decrypted for it alone.
      const rng = seededRng(seed);
      const policy = deductionHunter(0.5);
      const belief = Belief.initial(map);
      let at = map.hunterStart;
      let netsLeft = level.nets;
      let proof = legal.proof;
      let caught = false;
      for (let turn = 0; turn < level.maxTurns && !caught; turn++) {
        const { dest, action } = policy.decide({ map, level, hunter: at, turn, netsLeft }, belief, rng);
        const receipt = await send(`play:${action}`, spike.connect(hunter).play(chaseId, dest, ACTION_CODE[action], proof));
        const played = receipt.logs.map((l) => spike.interface.parseLog(l)).find((e) => e?.name === "TurnPlayed")!.args;
        const target = route[turn]!;
        const outcome = await publicBool(played.hit);
        if (action === "scan") {
          const band = Number(await fhevm.userDecryptEuint(FhevmType.euint8, played.result, address, hunter));
          expect(band, `turn ${turn + 1} clue`).to.equal(scanBand(target, dest));
          await expect(fhevm.userDecryptEuint(FhevmType.euint8, played.result, address, hider), "the hider reads the hunter's clue").to.be.rejected;
          expect(outcome.value).to.equal(target === dest);
          if (!outcome.value) {
            belief.observeScan(dest, band as Band);
            belief.observeStepMiss(dest);
          }
        } else {
          netsLeft--;
          expect(outcome.value).to.equal(has(netMask(dest), target));
          if (!outcome.value) belief.observeCatchMiss(dest);
        }
        caught = outcome.value;
        proof = outcome.proof;
        at = dest;
        if (!caught) {
          const p = (belief as unknown as { p: Float64Array }).p;
          const next = new Float64Array(p.length);
          for (const c of cells(map.walk)) {
            if (p[c] === 0) continue;
            const options = [c, ...neighbours(c)];
            for (const o of options) next[o]! += p[c]! / options.length;
          }
          p.set(next);
        }
      }
      const ended = await send("finish", spike.finish(chaseId, caught, proof));
      const opened: string[] = [...ended.logs.map((l) => spike.interface.parseLog(l)).find((e) => e?.name === "Ended")!.args.route];

      // Independent replay from the public reveal alone.
      const revealed = await fhevm.publicDecrypt(opened);
      const value = (h: string) => Number(revealed.clearValues[h as `0x${string}`]);
      const cellsOf = opened.slice(0, level.maxTurns).map((h) => Math.log2(value(h)));
      expect(cellsOf, "the revealed route is the sealed one").to.deep.equal(route);
      expect(map.spawns).to.include(cellsOf[0]);
      for (let k = 1; k < cellsOf.length; k++) expect([cellsOf[k - 1], ...neighbours(cellsOf[k - 1]!)]).to.include(cellsOf[k]);
      console.log(`      route ${seed}: ${caught ? "caught" : "escaped"} after ${opened.length - level.maxTurns} turns`);
    });
  }

  it("an illegal route (a teleport) is sealed as illegal, and no proof can start it", async function () {
    const route = walkRoute(seededRng(3));
    route[4] = route[3] === 0 ? 63 : 0; // jump across the map
    const chaseId = await seal(route);
    const [, , , , , legalHandle] = await spike.chaseOf(chaseId);
    const legal = await publicBool(legalHandle);
    expect(legal.value).to.equal(false);
    await expect(spike.connect(hunter).play(chaseId, map.hunterStart, ACTION_CODE.scan, legal.proof), "start with the 'illegal' proof").to.be.reverted;
  });

  it("a route that starts off the spawns, or on a building, is illegal", async function () {
    for (const start of [map.hunterStart, 11 /* a building */]) {
      const route = new Array<Cell>(level.maxTurns).fill(start);
      const chaseId = await seal(route);
      const [, , , , , legalHandle] = await spike.chaseOf(chaseId);
      expect((await publicBool(legalHandle)).value, `start ${start}`).to.equal(false);
    }
  });
});
