import { FhevmType } from "@fhevm/hardhat-plugin";
import { ACTION_CODE, DISTRICT_ONE, RULES, cellAt, deductionHunter, randomHunter, seededRng } from "@blackops/rules";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import type { HuntArena } from "../types";
import { Recorder, deployArena, peekHidden, playHunt } from "./helpers/driver";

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

  async function start(): Promise<bigint> {
    await (await arena.connect(player).startHunt()).wait();
    return arena.huntCount();
  }

  async function resolveLatest(huntId: bigint): Promise<boolean> {
    const { turn } = await arena.huntOf(huntId);
    const { result } = await arena.turnOf(huntId, Number(turn) - 1);
    const decrypted = await fhevm.publicDecrypt([result]);
    const netted = BigInt(decrypted.clearValues[result as `0x${string}`] as bigint) === 1n;
    await (await arena.resolveCatch(huntId, netted, decrypted.decryptionProof)).wait();
    return netted;
  }

  describe("play: the encrypted hunt matches the plaintext rules turn by turn", function () {
    it("deduction hunters, audited onchain", async function () {
      const rng = seededRng(2026);
      const outcomes = [];
      for (let i = 0; i < 6; i++) outcomes.push(await playHunt(arena, player, deductionHunter(0.5), rng, new Recorder()));
      expect(outcomes.some((o) => o.final.status === "captured")).to.equal(true);
    });

    it("random hunters (exercise misses, escapes and every action mix), audited onchain", async function () {
      const rng = seededRng(7);
      for (let i = 0; i < 6; i++) await playHunt(arena, player, randomHunter, rng, new Recorder());
    });
  });

  describe("confidentiality: who can read what", function () {
    it("no account is on the ACL of the live target, the draws or the spawn; only the arena", async function () {
      const huntId = await start();
      await (await arena.connect(player).play(huntId, HOME, SCAN)).wait();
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
    });

    it("the player cannot decrypt the target, and a stranger cannot decrypt the player's scan", async function () {
      const huntId = await start();
      await (await arena.connect(player).play(huntId, HOME, SCAN)).wait();
      const address = await arena.getAddress();
      await expect(fhevm.userDecryptEuint(FhevmType.euint64, await arena.targetHandle(huntId), address, player)).to.be.rejected;
      const { result } = await arena.turnOf(huntId, 0);
      await expect(fhevm.userDecryptEuint(FhevmType.euint8, result, address, stranger)).to.be.rejected;
      expect(Number(await fhevm.userDecryptEuint(FhevmType.euint8, result, address, player))).to.be.within(0, 3);
    });

    it("the public relayer refuses to decrypt the target while the hunt is live", async function () {
      const huntId = await start();
      await expect(fhevm.publicDecrypt([await arena.targetHandle(huntId)])).to.be.rejected;
    });
  });

  describe("rules enforced onchain", function () {
    it("only the player moves their hunter, within reach, with a known action", async function () {
      const huntId = await start();
      await expect(arena.connect(stranger).play(huntId, HOME, SCAN)).to.be.revertedWithCustomError(arena, "NotPlayer");
      await expect(arena.connect(player).play(huntId, cellAt(7, 3), SCAN)).to.be.revertedWithCustomError(arena, "OutOfReach");
      await expect(arena.connect(player).play(huntId, cellAt(3, 3), SCAN)).to.be.revertedWithCustomError(arena, "OutOfReach");
      await expect(arena.connect(player).play(huntId, HOME, 2)).to.be.revertedWithCustomError(arena, "UnknownAction");
    });

    it("a net must be settled before the next turn, and there are only three nets", async function () {
      const huntId = await start();
      // Spawns are ≥ 6 streets from HOME and the target moves one street per turn: these nets must miss.
      for (let n = 0; n < RULES.nets; n++) {
        await (await arena.connect(player).play(huntId, HOME, CATCH)).wait();
        await expect(arena.connect(player).play(huntId, HOME, SCAN)).to.be.revertedWithCustomError(arena, "WrongStatus");
        expect(await resolveLatest(huntId)).to.equal(false);
      }
      await expect(arena.connect(player).play(huntId, HOME, CATCH)).to.be.revertedWithCustomError(arena, "NoNetsLeft");
    });

    it("a net cannot be settled with a forged outcome or replayed", async function () {
      const huntId = await start();
      await (await arena.connect(player).play(huntId, HOME, CATCH)).wait();
      const { result } = await arena.turnOf(huntId, 0);
      const decrypted = await fhevm.publicDecrypt([result]);
      await expect(arena.resolveCatch(huntId, true, decrypted.decryptionProof)).to.be.reverted;
      await (await arena.resolveCatch(huntId, false, decrypted.decryptionProof)).wait();
      await expect(arena.resolveCatch(huntId, false, decrypted.decryptionProof)).to.be.revertedWithCustomError(arena, "WrongStatus");
    });

    it("the transcript opens only after the hunt, and a tampered transcript fails the KMS check", async function () {
      const huntId = await start();
      await expect(arena.conclude(huntId)).to.be.revertedWithCustomError(arena, "WrongStatus");
      await (await arena.connect(player).play(huntId, HOME, SCAN)).wait();
      await (await arena.connect(player).abandon(huntId)).wait();
      await expect(arena.audit(huntId, "0x", "0x")).to.be.revertedWithCustomError(arena, "NotConcluded");
      await (await arena.conclude(huntId)).wait();

      const transcript = await fhevm.publicDecrypt([...(await arena.transcriptHandles(huntId))]);
      const words = transcript.abiEncodedClearValues.slice(2).match(/.{64}/g)!;
      const forgedTarget = (BigInt("0x" + words[4]!) ^ 1n).toString(16).padStart(64, "0");
      const forged = "0x" + [...words.slice(0, 4), forgedTarget, ...words.slice(5)].join("");
      await expect(arena.audit(huntId, forged, transcript.decryptionProof)).to.be.reverted;

      await (await arena.audit(huntId, transcript.abiEncodedClearValues, transcript.decryptionProof)).wait();
      expect(Number((await arena.huntOf(huntId)).verdict)).to.equal(1);
      await expect(arena.audit(huntId, transcript.abiEncodedClearValues, transcript.decryptionProof)).to.be.revertedWithCustomError(
        arena,
        "AlreadyAudited",
      );
    });

    it("the frozen target stays put after a successful net", async function () {
      const rng = seededRng(11);
      for (let i = 0; i < 4; i++) {
        const played = await playHunt(arena, player, deductionHunter(0.35), rng, new Recorder());
        if (played.final.status !== "captured") continue;
        const last = played.records.at(-1)!;
        expect(last.action).to.equal("catch");
        expect(last.targetAfter).to.equal(last.targetBefore);
        const { targetAfter } = await arena.turnOf(played.huntId, played.records.length - 1);
        expect(BigInt(await peekHidden(FhevmType.euint64, targetAfter))).to.equal(1n << BigInt(last.targetBefore));
        return;
      }
      expect.fail("no capture in 4 hunts");
    });
  });
});
