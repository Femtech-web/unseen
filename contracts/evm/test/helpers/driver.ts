import { FhevmType } from "@fhevm/hardhat-plugin";
import {
  ACTION_CODE,
  Belief,
  DISTRICT_ONE,
  LEVELS,
  bit,
  playTurn,
  startHunt,
  type Band,
  type HuntState,
  type HunterPolicy,
  type Level,
  type Rng,
  type TurnRecord,
} from "@blackops/rules";
import { expect } from "chai";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import type { ContractTransactionResponse, TransactionReceipt } from "ethers";
import { ethers, fhevm } from "hardhat";
import type { GlassArena, HuntArena } from "../../types";
import { districtArgs } from "./district";

export type TxKind = "startHunt" | "play:scan" | "play:catch" | "finish" | "audit";

/** HuntArena.Status */
export const STATUS = { active: 1, captured: 2, escaped: 3, abandoned: 4 } as const;

export interface TxSample {
  kind: TxKind;
  gasUsed: number;
  /** gasUsed minus the intrinsic cost (21000 + EIP-2028 calldata pricing): what the contracts executed. */
  executionGas: number;
  globalHCU: number;
  maxHCUDepth: number;
}

function intrinsicGas(data: string): number {
  let gas = 21_000;
  for (let i = 2; i < data.length; i += 2) gas += data.slice(i, i + 2) === "00" ? 4 : 16;
  return gas;
}

export async function deployArena(): Promise<HuntArena> {
  const arena = (await ethers.deployContract("HuntArena", districtArgs())) as unknown as HuntArena;
  await arena.waitForDeployment();
  await fhevm.assertCoprocessorInitialized(arena, "HuntArena");
  return arena;
}

export async function deployGlass(): Promise<GlassArena> {
  const glass = (await ethers.deployContract("GlassArena", districtArgs())) as unknown as GlassArena;
  await glass.waitForDeployment();
  return glass;
}

export class Recorder {
  readonly samples: TxSample[] = [];

  async send(kind: TxKind, pending: Promise<ContractTransactionResponse>): Promise<TransactionReceipt> {
    const tx = await pending;
    const receipt = (await tx.wait())!;
    const hcu = fhevm.computeTransactionHCU(receipt);
    this.samples.push({
      kind,
      gasUsed: Number(receipt.gasUsed),
      executionGas: Number(receipt.gasUsed) - intrinsicGas(tx.data),
      globalHCU: hcu.globalHCU,
      maxHCUDepth: hcu.maxHCUDepth,
    });
    return receipt;
  }
}

/** Mock-only: reads a ciphertext without any ACL right. Tests use it to mirror hidden state; no live path can. */
export const peekHidden = async (type: FhevmType, handle: string): Promise<number> =>
  Number(await fhevm.debugger.decryptEuint(type as never, handle));

/** A turn's public outcome (found or netted) with the KMS proof that settles it onchain. */
export async function publicHit(handle: string): Promise<{ hit: boolean; proof: string }> {
  const decrypted = await fhevm.publicDecrypt([handle]);
  const value = decrypted.clearValues[handle as `0x${string}`];
  return { hit: value === true || value === 1n, proof: decrypted.decryptionProof };
}

export interface PlayedHunt {
  huntId: bigint;
  final: HuntState;
  records: TurnRecord[];
}

/**
 * Plays one hunt end to end the way a client would: user decryption for scan clues, public decryption of each
 * turn's hit, whose proof rides along with the next turn (or with finish). Mirrors it with packages/rules and
 * checks every hidden value against the mirror on every turn, then audits and expects a consistent verdict.
 */
export async function playHunt(
  arena: HuntArena,
  player: HardhatEthersSigner,
  policy: HunterPolicy,
  rng: Rng,
  recorder: Recorder,
  level: Level = LEVELS.courier,
): Promise<PlayedHunt> {
  const arenaAddress = await arena.getAddress();
  await recorder.send("startHunt", arena.connect(player).startHunt(level.code));
  const huntId = await arena.huntCount();

  const [spawnHandle, startHandle] = await arena.transcriptHandles(huntId);
  let state = startHunt(DISTRICT_ONE, await peekHidden(FhevmType.euint8, spawnHandle!), level);
  expect(BigInt(await peekHidden(FhevmType.euint64, startHandle!))).to.equal(bit(state.target));
  const belief = Belief.initial(DISTRICT_ONE);
  const records: TurnRecord[] = [];
  let previousMiss = "0x";

  while (state.status === "active") {
    const { dest, action } = policy.decide(state, belief, rng);
    await recorder.send(`play:${action}`, arena.connect(player).play(huntId, dest, ACTION_CODE[action], previousMiss));
    const log = await arena.turnOf(huntId, state.turn);
    const next = playTurn(state, dest, action, await peekHidden(FhevmType.euint8, log.draw));
    const turn = next.record.turn;
    records.push(next.record);

    const outcome = await publicHit(log.hit);
    expect(outcome.hit, `hit, turn ${turn}`).to.equal(next.record.hit);
    if (action === "scan") {
      const band = Number(await fhevm.userDecryptEuint(FhevmType.euint8, log.result, arenaAddress, player));
      expect(band, `scan band, turn ${turn}`).to.equal(next.record.result);
      if (policy.listens) belief.observeScan(dest, band as Band);
      if (!outcome.hit) belief.observeStepMiss(dest);
    } else {
      expect(await peekHidden(FhevmType.euint8, log.result), `net result, turn ${turn}`).to.equal(next.record.result);
      if (!outcome.hit) belief.observeCatchMiss(dest);
    }
    expect(BigInt(await peekHidden(FhevmType.euint64, log.targetAfter)), `target, turn ${turn}`).to.equal(
      bit(next.record.targetAfter),
    );

    state = next.state;
    if (state.status === "active") {
      belief.advance(DISTRICT_ONE, dest, level);
      previousMiss = outcome.proof;
    } else {
      await recorder.send("finish", arena.finish(huntId, outcome.hit, outcome.proof));
    }
  }

  const onchain = await arena.huntOf(huntId);
  expect(Number(onchain.status)).to.equal(state.status === "captured" ? STATUS.captured : STATUS.escaped);
  expect(Number(onchain.turn)).to.equal(state.turn);

  const transcript = await fhevm.publicDecrypt([...(await arena.transcriptHandles(huntId))]);
  const auditReceipt = await recorder.send(
    "audit",
    arena.audit(huntId, transcript.abiEncodedClearValues, transcript.decryptionProof),
  );
  const audited = auditReceipt.logs
    .map((l) => arena.interface.parseLog(l))
    .find((e) => e?.name === "HuntAudited");
  expect(audited?.args.consistent, "audit verdict").to.equal(true);
  return { huntId, final: state, records };
}
