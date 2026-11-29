import { FhevmType } from "@fhevm/hardhat-plugin";
import {
  ACTION_CODE,
  DISTRICT_ONE,
  LEVELS,
  LEVEL_ORDER,
  RULES,
  cellAt,
  deductionHunter,
  randomHunter,
  seededRng,
} from "@blackops/rules";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import type { HuntArena } from "../types";
import { Recorder, STATUS, deployArena, peekHidden, playHunt, publicHit } from "./helpers/driver";

const SCAN = ACTION_CODE.scan;
const CATCH = ACTION_CODE.catch;
const HOME = DISTRICT_ONE.hunterStart;

describe("HuntArena", function () {
  let arena: HuntArena;
  let player: HardhatEthersSigner;
  let stranger: HardhatEthersSigner;
  let deployer: HardhatEthersSigner;

  before(function () {
    if (!fhevm.isMock) this.skip();
  });

  beforeEach(async function () {
    [deployer, player, stranger] = await ethers.getSigners();
    arena = await deployArena();
  });

  async function start(level = LEVELS.courier): Promise<bigint> {
    await (await arena.connect(player).startHunt(level.code)).wait();
    return arena.huntCount();
  }

  /** Plays one turn from HOME (spawns are ≥ 6 streets away, so it misses) and returns the proof of the miss. */
  async function missFromHome(huntId: bigint, action: number, previousMiss = "0x"): Promise<string> {
    await (await arena.connect(player).play(huntId, HOME, action, previousMiss)).wait();
    const { turn } = await arena.huntOf(huntId);
    const outcome = await publicHit((await arena.turnOf(huntId, Number(turn) - 1)).hit);
    expect(outcome.hit).to.equal(false);
    return outcome.proof;
  }

  describe("play: the encrypted hunt matches the plaintext rules turn by turn, on every level", function () {
    for (const level of LEVEL_ORDER) {
      it(`${level.name}: deduction and random hunters, audited onchain`, async function () {
        const rng = seededRng(2026 + level.code);
        const outcomes = [];
        for (let i = 0; i < 3; i++) outcomes.push(await playHunt(arena, player, deductionHunter(0.5), rng, new Recorder(), level));
        for (let i = 0; i < 2; i++) outcomes.push(await playHunt(arena, player, randomHunter, rng, new Recorder(), level));
        expect(outcomes.some((o) => o.final.status === "captured")).to.equal(true);
        expect(Number((await arena.huntOf(outcomes[0]!.huntId)).level)).to.equal(level.code);
      });
    }
  });

  describe("confidentiality: who can read what", function () {
    it("no account is on the ACL of the live target, the draws or the spawn; only the arena", async function () {
      const huntId = await start();
      await (await arena.connect(player).play(huntId, HOME, SCAN, "0x")).wait();
      const acl = await ethers.getContractAt(
        ["function isAllowed(bytes32,address) view returns (bool)", "function isAllowedForDecryption(bytes32) view returns (bool)"],
        (await fhevm.getCoprocessorConfig(await arena.getAddress())).ACLAddress,
      );
      const log = await arena.turnOf(huntId, 0);
      const [spawnHandle, startHandle] = await arena.transcriptHandles(huntId);
      for (const handle of [await arena.targetHandle(huntId), log.draw, log.targetAfter, spawnHandle!, startHandle!]) {
        expect(await acl.isAllowed(handle, await arena.getAddress())).to.equal(true);
        for (const account of [player, stranger, deployer]) expect(await acl.isAllowed(handle, account.address)).to.equal(false);
        expect(await acl.isAllowedForDecryption(handle)).to.equal(false);
      }
      expect(await acl.isAllowed(log.result, player.address)).to.equal(true);
      expect(await acl.isAllowed(log.result, stranger.address)).to.equal(false);
      expect(await acl.isAllowedForDecryption(log.result)).to.equal(false);
      expect(await acl.isAllowedForDecryption(log.hit), "a turn's hit is public by design").to.equal(true);
    });

    it("the player cannot decrypt the target, and a stranger cannot decrypt the player's scan", async function () {
      const huntId = await start();
      await (await arena.connect(player).play(huntId, HOME, SCAN, "0x")).wait();
      const address = await arena.getAddress();
      await expect(fhevm.userDecryptEuint(FhevmType.euint64, await arena.targetHandle(huntId), address, player)).to.be.rejected;
      const { result } = await arena.turnOf(huntId, 0);
      await expect(fhevm.userDecryptEuint(FhevmType.euint8, result, address, stranger)).to.be.rejected;
      expect(Number(await fhevm.userDecryptEuint(FhevmType.euint8, result, address, player))).to.be.within(0, 3);
    });

    it("the public relayer refuses to decrypt the target or a scan clue while the hunt is live", async function () {
      const huntId = await start();
      await (await arena.connect(player).play(huntId, HOME, SCAN, "0x")).wait();
      await expect(fhevm.publicDecrypt([await arena.targetHandle(huntId)])).to.be.rejected;
      await expect(fhevm.publicDecrypt([(await arena.turnOf(huntId, 0)).result])).to.be.rejected;
    });
  });

  describe("rules enforced onchain", function () {
    it("only known levels; only the player moves their hunter, within reach, with a known action", async function () {
      await expect(arena.connect(player).startHunt(3)).to.be.revertedWithCustomError(arena, "UnknownLevel");
      const huntId = await start();
      await expect(arena.connect(stranger).play(huntId, HOME, SCAN, "0x")).to.be.revertedWithCustomError(arena, "NotPlayer");
      await expect(arena.connect(player).play(huntId, cellAt(7, 3), SCAN, "0x")).to.be.revertedWithCustomError(arena, "OutOfReach");
      await expect(arena.connect(player).play(huntId, cellAt(3, 3), SCAN, "0x")).to.be.revertedWithCustomError(arena, "OutOfReach");
      await expect(arena.connect(player).play(huntId, HOME, 2, "0x")).to.be.revertedWithCustomError(arena, "UnknownAction");
    });

    it("every turn after the first carries the KMS proof that the previous turn missed; three nets only", async function () {
      const huntId = await start();
      let proof = await missFromHome(huntId, CATCH);
      await expect(arena.connect(player).play(huntId, HOME, SCAN, "0x"), "no proof").to.be.reverted;
      for (let n = 1; n < RULES.nets; n++) proof = await missFromHome(huntId, CATCH, proof);
      await expect(arena.connect(player).play(huntId, HOME, CATCH, proof)).to.be.revertedWithCustomError(arena, "NoNetsLeft");
    });

    it("a proof settles only its own turn: an earlier turn's proof cannot be replayed", async function () {
      const huntId = await start(LEVELS.package);
      const first = await missFromHome(huntId, SCAN);
      await missFromHome(huntId, SCAN, first);
      await expect(arena.connect(player).play(huntId, HOME, SCAN, first), "turn 1's proof for turn 2").to.be.reverted;
      await expect(arena.finish(huntId, false, first), "turn 1's proof to end the hunt").to.be.reverted;
    });

    it("nothing moves once a hunt is over: no turns, no second abandon, and only the player abandons", async function () {
      const huntId = await start();
      await missFromHome(huntId, SCAN);
      await expect(arena.connect(stranger).abandon(huntId)).to.be.revertedWithCustomError(arena, "NotPlayer");
      await (await arena.connect(player).abandon(huntId)).wait();
      await expect(arena.connect(player).play(huntId, HOME, SCAN, "0x")).to.be.revertedWithCustomError(arena, "WrongStatus");
      await expect(arena.connect(player).abandon(huntId)).to.be.revertedWithCustomError(arena, "WrongStatus");
    });

    it("finish needs the true outcome, and a miss ends the hunt only on the final turn", async function () {
      const huntId = await start();
      const proof = await missFromHome(huntId, SCAN);
      await expect(arena.finish(huntId, false, proof)).to.be.revertedWithCustomError(arena, "NotFinalTurn");
      await expect(arena.finish(huntId, true, proof), "a forged hit").to.be.reverted;
    });

    it("a far, still package: eight misses escape, a ninth turn is refused, and anyone can finish", async function () {
      const huntId = await start(LEVELS.package);
      let proof = "0x";
      for (let t = 0; t < RULES.maxTurns; t++) proof = await missFromHome(huntId, SCAN, t === 0 ? "0x" : proof);
      await expect(arena.connect(player).play(huntId, HOME, SCAN, proof)).to.be.revertedWithCustomError(arena, "NoTurnsLeft");
      await (await arena.connect(stranger).finish(huntId, false, proof)).wait();
      expect(Number((await arena.huntOf(huntId)).status)).to.equal(STATUS.escaped);
      await expect(arena.finish(huntId, false, proof)).to.be.revertedWithCustomError(arena, "WrongStatus");
    });

    it("the transcript opens only when the hunt ends, and a tampered transcript fails the KMS check", async function () {
      const huntId = await start();
      await expect(arena.audit(huntId, "0x", "0x")).to.be.revertedWithCustomError(arena, "WrongStatus");
      await missFromHome(huntId, SCAN);
      await expect(fhevm.publicDecrypt([(await arena.turnOf(huntId, 0)).targetAfter])).to.be.rejected;
      await (await arena.connect(player).abandon(huntId)).wait();

      const transcript = await fhevm.publicDecrypt([...(await arena.transcriptHandles(huntId))]);
      const words = transcript.abiEncodedClearValues.slice(2).match(/.{64}/g)!;
      // Word 5 is turn 1's targetAfter: spawnIndex, start, then draw, result, hit, targetAfter.
      const forgedTarget = (BigInt("0x" + words[5]!) ^ 1n).toString(16).padStart(64, "0");
      const forged = "0x" + [...words.slice(0, 5), forgedTarget, ...words.slice(6)].join("");
      await expect(arena.audit(huntId, forged, transcript.decryptionProof)).to.be.reverted;

      await (await arena.audit(huntId, transcript.abiEncodedClearValues, transcript.decryptionProof)).wait();
      expect(Number((await arena.huntOf(huntId)).verdict)).to.equal(1);
      await expect(arena.audit(huntId, transcript.abiEncodedClearValues, transcript.decryptionProof)).to.be.revertedWithCustomError(
        arena,
        "AlreadyAudited",
      );
    });

    it("the target stays put on the turn it is found or netted", async function () {
      const rng = seededRng(11);
      for (let i = 0; i < 6; i++) {
        const played = await playHunt(arena, player, deductionHunter(0.35), rng, new Recorder());
        if (played.final.status !== "captured") continue;
        const last = played.records.at(-1)!;
        expect(last.hit).to.equal(true);
        expect(last.targetAfter).to.equal(last.targetBefore);
        const { targetAfter } = await arena.turnOf(played.huntId, played.records.length - 1);
        expect(BigInt(await peekHidden(FhevmType.euint64, targetAfter))).to.equal(1n << BigInt(last.targetBefore));
        return;
      }
      expect.fail("no capture in 6 hunts");
    });
  });
});
