import { FhevmType } from "@fhevm/hardhat-plugin";
import {
  ACTION_CODE,
  Belief,
  DISTRICT_ONE,
  bit,
  playTurn,
  startHunt,
  type Band,
  type HuntState,
  type HunterPolicy,
  type Rng,
  type TurnRecord,
} from "@blackops/rules";
import { expect } from "chai";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import type { ContractTransactionResponse, TransactionReceipt } from "ethers";
import { ethers, fhevm } from "hardhat";
import type { GlassArena, HuntArena } from "../../types";
import { districtArgs } from "./district";

export type TxKind = "startHunt" | "play:scan" | "play:catch" | "resolveCatch" | "conclude" | "audit";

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

export interface PlayedHunt {
  huntId: bigint;
  final: HuntState;
  records: TurnRecord[];
}

/**
 * Plays one hunt end to end the way a client would (user decryption for scans, public decryption plus
 * resolveCatch for nets), mirrors it with packages/rules, and checks every hidden value against the
 * mirror on every turn. Finishes with conclude + audit and expects a consistent onchain verdict.
 */
export async function playHunt(
  arena: HuntArena,
  player: HardhatEthersSigner,
  policy: HunterPolicy,
  rng: Rng,
  recorder: Recorder,
): Promise<PlayedHunt> {
  const arenaAddress = await arena.getAddress();
  await recorder.send("startHunt", arena.connect(player).startHunt());
  const huntId = await arena.huntCount();

  const [spawnHandle, startHandle] = await arena.transcriptHandles(huntId);
  let state = startHunt(DISTRICT_ONE, await peekHidden(FhevmType.euint8, spawnHandle!));
  expect(BigInt(await peekHidden(FhevmType.euint64, startHandle!))).to.equal(bit(state.target));
  const belief = Belief.initial(DISTRICT_ONE);
  const records: TurnRecord[] = [];

  while (state.status === "active") {
    const { dest, action } = policy.decide(state, belief, rng);
    await recorder.send(`play:${action}`, arena.connect(player).play(huntId, dest, ACTION_CODE[action]));
    const log = await arena.turnOf(huntId, state.turn);
    const next = playTurn(state, dest, action, await peekHidden(FhevmType.euint8, log.draw));
    records.push(next.record);

    if (action === "scan") {
      const band = Number(await fhevm.userDecryptEuint(FhevmType.euint8, log.result, arenaAddress, player));
      expect(band, `scan band, turn ${next.record.turn}`).to.equal(next.record.result);
      if (policy.listens) belief.observeScan(dest, band as Band);
    } else {
      const decrypted = await fhevm.publicDecrypt([log.result]);
      const netted = BigInt(decrypted.clearValues[log.result as `0x${string}`] as bigint) === 1n;
      expect(netted ? 1 : 0, `net result, turn ${next.record.turn}`).to.equal(next.record.result);
      await recorder.send("resolveCatch", arena.resolveCatch(huntId, netted, decrypted.decryptionProof));
      if (!netted) belief.observeCatchMiss(dest);
    }

    expect(BigInt(await peekHidden(FhevmType.euint64, log.targetAfter)), `target, turn ${next.record.turn}`).to.equal(
      bit(next.record.targetAfter),
    );
    if (next.state.status === "active") belief.advance(DISTRICT_ONE, dest);
    state = next.state;
  }

  const onchain = await arena.huntOf(huntId);
  expect(Number(onchain.status)).to.equal(state.status === "captured" ? 3 : 4);
  expect(Number(onchain.turn)).to.equal(state.turn);

  await recorder.send("conclude", arena.conclude(huntId));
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
