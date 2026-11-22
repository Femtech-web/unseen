import { FhevmType } from "@fhevm/hardhat-plugin";
import { ACTION_CODE, DISTRICT_ONE, cellAt, deductionHunter, seededRng } from "@blackops/rules";
import { expect } from "chai";
import { mkdirSync, writeFileSync } from "fs";
import { ethers, fhevm } from "hardhat";
import { resolve } from "path";
import type { HuntArena } from "../types";
import { Recorder, deployArena, peekHidden, playHunt, type TxKind, type TxSample } from "./helpers/driver";

// Live Sepolia HCULimit v0.5.0, read 2026-11-22 (getMaxHCUPerTx / getMaxHCUDepthPerTx).
const SEPOLIA_MAX_HCU_PER_TX = 20_000_000;
const SEPOLIA_MAX_HCU_DEPTH_PER_TX = 5_000_000;
const RESULTS = resolve(__dirname, "../../../docs/results/hcu-local.json");

// The same public moves for every hunt: legal from HOME regardless of where the target hides, and the
// nets at HOME/one step out cannot reach a target spawned ≥ 6 streets away within two turns.
const HOME = DISTRICT_ONE.hunterStart;
const SCRIPT: [number, number][] = [
  [HOME, ACTION_CODE.catch],
  [cellAt(7, 2), ACTION_CODE.scan],
  [cellAt(6, 3), ACTION_CODE.scan],
  [cellAt(5, 3), ACTION_CODE.scan],
];

describe("Measurements", function () {
  let arena: HuntArena;

  before(async function () {
    if (!fhevm.isMock) this.skip();
    arena = await deployArena();
  });

  // Calldata pricing makes total gas vary with the zero bytes of public KMS signatures (resolveCatch), so the
  // claim is about execution: what the contracts and the FHE executor do must not vary with hidden values.
  it("execution gas and HCU never depend on hidden values (same public moves ⇒ identical cost)", async function () {
    const [, player] = await ethers.getSigners();
    const profiles: TxSample[][] = [];
    const hidden = new Set<string>();
    for (let h = 0; h < 6; h++) {
      const recorder = new Recorder();
      await recorder.send("startHunt", arena.connect(player).startHunt());
      const huntId = await arena.huntCount();
      for (const [dest, action] of SCRIPT) {
        await recorder.send(action === ACTION_CODE.scan ? "play:scan" : "play:catch", arena.connect(player).play(huntId, dest, action));
        if (action === ACTION_CODE.catch) {
          const { result } = await arena.turnOf(huntId, Number((await arena.huntOf(huntId)).turn) - 1);
          const decrypted = await fhevm.publicDecrypt([result]);
          await recorder.send("resolveCatch", arena.resolveCatch(huntId, false, decrypted.decryptionProof));
        }
      }
      const path = [];
      for (let t = 0; t < SCRIPT.length; t++) path.push(await peekHidden(FhevmType.euint64, (await arena.turnOf(huntId, t)).targetAfter));
      hidden.add(path.join(","));
      profiles.push(recorder.samples);
    }
    expect(hidden.size, "hunts must differ in what they hide").to.be.greaterThan(1);
    // Hunt 1 pays first-write gas for huntCount; compare hunts 2..n.
    const [reference, ...rest] = profiles.slice(1);
    for (const profile of rest) {
      profile.forEach((s, i) => {
        expect(s.kind).to.equal(reference![i]!.kind);
        expect(s.executionGas, `${s.kind} #${i} execution gas`).to.equal(reference![i]!.executionGas);
        if (s.kind !== "resolveCatch") expect(s.gasUsed, `${s.kind} #${i} gas`).to.equal(reference![i]!.gasUsed);
        expect(s.globalHCU, `${s.kind} #${i} HCU`).to.equal(reference![i]!.globalHCU);
        expect(s.maxHCUDepth, `${s.kind} #${i} depth`).to.equal(reference![i]!.maxHCUDepth);
      });
    }
  });

  it("cost profile per transaction, against live Sepolia limits", async function () {
    const [, player] = await ethers.getSigners();
    const recorder = new Recorder();
    const rng = seededRng(5);
    for (let i = 0; i < 5; i++) await playHunt(arena, player, deductionHunter(0.5), rng, recorder);

    const kinds: TxKind[] = ["startHunt", "play:scan", "play:catch", "resolveCatch", "conclude", "audit"];
    const profile = Object.fromEntries(
      kinds
        .map((kind) => [kind, recorder.samples.filter((s) => s.kind === kind)] as const)
        .filter(([, xs]) => xs.length > 0)
        .map(([kind, xs]) => {
          const max = (f: (s: TxSample) => number) => Math.max(...xs.map(f));
          return [
            kind,
            {
              samples: xs.length,
              gasMax: max((s) => s.gasUsed),
              hcuMax: max((s) => s.globalHCU),
              hcuDepthMax: max((s) => s.maxHCUDepth),
              hcuShareOfSepoliaTxLimit: +(max((s) => s.globalHCU) / SEPOLIA_MAX_HCU_PER_TX).toFixed(4),
              depthShareOfSepoliaLimit: +(max((s) => s.maxHCUDepth) / SEPOLIA_MAX_HCU_DEPTH_PER_TX).toFixed(4),
            },
          ];
        }),
    );
    console.table(profile);
    for (const [kind, p] of Object.entries(profile)) {
      expect(p.hcuMax, `${kind} HCU`).to.be.below(SEPOLIA_MAX_HCU_PER_TX / 2);
      expect(p.hcuDepthMax, `${kind} depth`).to.be.below(SEPOLIA_MAX_HCU_DEPTH_PER_TX / 2);
    }

    mkdirSync(resolve(RESULTS, ".."), { recursive: true });
    writeFileSync(
      RESULTS,
      JSON.stringify(
        {
          measuredAt: new Date().toISOString(),
          environment: "hardhat + @fhevm/hardhat-plugin 0.4.2 mock (host-contracts 0.10.0), @fhevm/solidity 0.11.1",
          caveat: "HCU prices come from the mock's HCULimit; Sepolia runs HCULimit v0.5.0 and confirms on deployment.",
          sepoliaLimits: { maxHCUPerTx: SEPOLIA_MAX_HCU_PER_TX, maxHCUDepthPerTx: SEPOLIA_MAX_HCU_DEPTH_PER_TX },
          profile,
        },
        null,
        2,
      ) + "\n",
    );
  });
});
