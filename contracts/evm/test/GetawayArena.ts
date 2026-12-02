// GetawayArena on the FHEVM mock, against docs/getaway-spec.md: every case of the verification plan in
// docs/getaway-design.md that the mock can check. Expected clues come from the spec's own tables or from
// packages/rules, never from the contract.
import { FhevmType } from "@fhevm/hardhat-plugin";
import { ACTION_CODE, DIRS, DISTRICT_ONE, bit, cells, has, legalDestinations, netMask, scanBand, seededRng, step, type Cell, type Rng } from "@blackops/rules";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import type { ContractTransactionResponse, HDNodeWallet, TransactionReceipt } from "ethers";
import { ethers, fhevm } from "hardhat";
import type { GetawayArena } from "../types";
import { districtArgs } from "./helpers/district";

const SCAN = ACTION_CODE.scan;
const NET = ACTION_CODE.catch;
const STATUS = { none: 0, sealed: 1, active: 2, caught: 3, escaped: 4, gaveUp: 5, timedOut: 6, closed: 7 } as const;
const JOIN_WINDOW = 7 * 24 * 3600;
const TURN_WINDOW = 24 * 3600;
const map = DISTRICT_ONE;
const HOME = map.hunterStart;
/** E5, a hideout; D5 is next to it, three legal hops from HOME. */
const E5 = 36;
const TO_D5 = [40, 33, 35];
const stay = (cell: number) => new Array<number>(8).fill(cell);
const LIMITS = { hcu: 20_000_000, depth: 5_000_000 };

const neighbours = (c: Cell): Cell[] => DIRS.map((d) => step(c, d, map.walk)).filter((n): n is Cell => n !== null);
const pick = <T>(xs: readonly T[], rng: Rng): T => xs[Math.floor(rng() * xs.length)]!;
function walkRoute(rng: Rng): Cell[] {
  const route = [pick(map.spawns, rng)];
  while (route.length < 8) route.push(pick([route.at(-1)!, ...neighbours(route.at(-1)!)], rng));
  return route;
}

function intrinsicGas(data: string): number {
  let gas = 21_000;
  for (let i = 2; i < data.length; i += 2) gas += data.slice(i, i + 2) === "00" ? 4 : 16;
  return gas;
}

interface Sample {
  kind: string;
  gasUsed: number;
  executionGas: number;
  hcu: number;
  depth: number;
}

interface Chase {
  id: bigint;
  seat: HDNodeWallet;
  route: readonly number[];
  turns: number;
  /** The KMS proof of the last turn's hit bit, or of `legal` before the first turn. */
  proof: string;
  hit: boolean;
}

describe("GetawayArena", function () {
  let arena: GetawayArena;
  let address: string;
  let hider: HardhatEthersSigner;
  let hunter: HardhatEthersSigner;
  let stranger: HardhatEthersSigner;
  const samples: Sample[] = [];

  before(async function () {
    if (!fhevm.isMock) this.skip();
    [, hider, hunter, stranger] = (await ethers.getSigners()) as HardhatEthersSigner[];
  });

  beforeEach(async function () {
    arena = (await ethers.deployContract("GetawayArena", districtArgs())) as unknown as GetawayArena;
    await arena.waitForDeployment();
    address = await arena.getAddress();
    await fhevm.assertCoprocessorInitialized(arena, "GetawayArena");
  });

  after(function () {
    if (!samples.length) return;
    const rows = new Map<string, Sample[]>();
    for (const s of samples) rows.set(s.kind, [...(rows.get(s.kind) ?? []), s]);
    console.log("\n      tx          gas (max)   HCU (max, % of 20M)   depth (max, % of 5M)");
    for (const [kind, list] of rows) {
      const max = (f: (s: Sample) => number) => Math.max(...list.map(f));
      console.log(
        `      ${kind.padEnd(10)} ${String(max((s) => s.gasUsed)).padStart(10)}   ${String(max((s) => s.hcu)).padStart(10)} (${((100 * max((s) => s.hcu)) / LIMITS.hcu).toFixed(1)}%)   ${String(max((s) => s.depth)).padStart(10)} (${((100 * max((s) => s.depth)) / LIMITS.depth).toFixed(1)}%)   n=${list.length}`,
      );
    }
  });

  const send = async (kind: string, pending: Promise<ContractTransactionResponse>): Promise<TransactionReceipt> => {
    const tx = await pending;
    const receipt = (await tx.wait())!;
    const hcu = fhevm.computeTransactionHCU(receipt);
    samples.push({ kind, gasUsed: Number(receipt.gasUsed), executionGas: Number(receipt.gasUsed) - intrinsicGas(tx.data), hcu: hcu.globalHCU, depth: hcu.maxHCUDepth });
    return receipt;
  };

  const encrypt = async (values: readonly number[], from: HardhatEthersSigner) => {
    const input = fhevm.createEncryptedInput(address, from.address);
    for (const v of values) input.add8(v);
    return input.encrypt();
  };

  async function seal(route: readonly number[], from = hider): Promise<Chase> {
    const seat = ethers.Wallet.createRandom();
    const encrypted = await encrypt(route, from);
    const id = await arena.chaseIdOf(from.address, seat.address);
    await send("seal", arena.connect(from).seal(seat.address, encrypted.handles as never, encrypted.inputProof));
    return { id, seat, route, turns: 0, proof: (await openBool((await arena.chaseOf(id)).legal)).proof, hit: false };
  }

  async function openBool(handle: string): Promise<{ value: boolean; proof: string }> {
    const decrypted = await fhevm.publicDecrypt([handle]);
    const value = decrypted.clearValues[handle as `0x${string}`];
    return { value: value === true || value === 1n, proof: decrypted.decryptionProof };
  }

  const legalOf = async (chase: Chase) => (await openBool((await arena.chaseOf(chase.id)).legal)).value;

  async function seatSig(chase: Chase, who: string, seat = chase.seat, id = chase.id): Promise<string> {
    const claim = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["uint256", "address", "uint64", "address"], [31337, address, id, who]));
    return seat.signMessage(ethers.getBytes(claim));
  }

  /** Plays one turn as a client would and returns its clue (scans only) and public outcome. */
  async function play(chase: Chase, dest: number, action = SCAN, who = hunter): Promise<{ band: number | null; hit: boolean; result: string }> {
    const sig = chase.turns === 0 ? await seatSig(chase, who.address) : "0x";
    await send(action === SCAN ? "play:scan" : "play:net", arena.connect(who).play(chase.id, dest, action, chase.proof, sig));
    const { result, hit } = await arena.turnOf(chase.id, chase.turns);
    const outcome = await openBool(hit);
    chase.turns += 1;
    chase.proof = outcome.proof;
    chase.hit = outcome.value;
    const band = action === SCAN ? Number(await fhevm.userDecryptEuint(FhevmType.euint8, result, address, who)) : null;
    return { band, hit: outcome.value, result };
  }

  async function walk(chase: Chase, dests: readonly number[]): Promise<void> {
    for (const d of dests) expect((await play(chase, d)).hit, `turn ${chase.turns} at ${d}`).to.equal(false);
  }

  /** The opened record, decrypted, checked against the spec's layout. Returns the cleartexts and proof for audit. */
  async function checkRecord(chase: Chase, moves: readonly { dest: number; action: number }[]) {
    const handles = [...(await arena.recordHandles(chase.id))];
    expect(handles.length).to.equal(9 + 2 * chase.turns);
    const decrypted = await fhevm.publicDecrypt(handles);
    const word = (i: number) => BigInt(decrypted.clearValues[handles[i] as `0x${string}`] as bigint | boolean);
    expect(word(0)).to.equal(1n);
    for (let k = 0; k < 8; k++) expect(word(1 + k), `route cell ${k}`).to.equal(bit(chase.route[k]! % 64));
    moves.forEach(({ dest, action }, t) => {
      const target = chase.route[t]! % 64;
      const hit = action === SCAN ? target === dest : has(netMask(dest), target);
      expect(word(9 + 2 * t), `turn ${t + 1} result`).to.equal(BigInt(action === SCAN ? scanBand(target, dest) : Number(hit)));
      expect(word(10 + 2 * t), `turn ${t + 1} hit`).to.equal(BigInt(Number(hit)));
    });
    return decrypted;
  }

  async function auditConsistent(chase: Chase, moves: readonly { dest: number; action: number }[]) {
    const record = await checkRecord(chase, moves);
    await send("audit", arena.audit(chase.id, record.abiEncodedClearValues, record.decryptionProof));
    expect(Number((await arena.chaseOf(chase.id)).verdict), "audit verdict").to.equal(1);
  }

  const statusOf = async (chase: Chase) => Number((await arena.chaseOf(chase.id)).status);
  const scans = (dests: readonly number[]) => dests.map((dest) => ({ dest, action: SCAN }));

  describe("chases: the encrypted chase follows the spec turn by turn", function () {
    it("bands at distance 7 down to 0 (the spec's boundary table), caught on turn 8, record opened by that turn", async function () {
      const chase = await seal(stay(E5));
      const path = [HOME, 48, 40, 41, 33, 34, 35, E5];
      const bands = [];
      for (const dest of path) bands.push((await play(chase, dest)).band);
      expect(bands).to.deep.equal([0, 0, 1, 1, 2, 2, 3, 3]);
      expect(chase.hit).to.equal(true);
      const info = await arena.chaseOf(chase.id);
      expect(info.opened, "the 8th turn opens the record").to.equal(true);
      expect(Number(info.status)).to.equal(STATUS.active);
      await expect(arena.connect(stranger).finish(chase.id, true, chase.proof)).to.emit(arena, "ChaseEnded").withArgs(chase.id, STATUS.caught);
      await auditConsistent(chase, scans(path));
    });

    it("caught by a scan mid-chase; anyone may finish it, and the record opens then", async function () {
      const chase = await seal(stay(E5));
      await walk(chase, TO_D5);
      expect((await play(chase, E5)).hit).to.equal(true);
      expect((await arena.chaseOf(chase.id)).opened).to.equal(false);
      await expect(arena.connect(stranger).finish(chase.id, true, chase.proof)).to.emit(arena, "RecordOpened");
      expect(await statusOf(chase)).to.equal(STATUS.caught);
      await auditConsistent(chase, scans([...TO_D5, E5]));
    });

    it("a net catches the hider on its centre and on each neighbour, and misses at distance 2", async function () {
      // [hider stays on, path, net at]: the hider is the net's centre, its west, east, north and south neighbour.
      const cases: [number, number[], number][] = [
        [E5, TO_D5, E5],
        [E5, TO_D5, 35],
        [E5, TO_D5, 37],
        [E5, TO_D5, 28],
        [30, [...TO_D5, 37], 38],
      ];
      for (const [hideout, path, at] of cases) {
        const chase = await seal(stay(hideout));
        await walk(chase, path);
        expect((await play(chase, at, NET)).hit, `net at ${at}, hider on ${hideout}`).to.equal(true);
        await (await arena.finish(chase.id, true, chase.proof)).wait();
        await auditConsistent(chase, [...scans(path), { dest: at, action: NET }]);
      }
      const miss = await seal(stay(E5));
      await walk(miss, TO_D5);
      expect((await play(miss, 34, NET)).hit, "net two streets away").to.equal(false);
    });

    it("eight misses escape: a ninth turn is refused, and anyone records the escape", async function () {
      const chase = await seal(stay(7));
      for (let t = 0; t < 8; t++) expect((await play(chase, HOME, t % 3 === 0 ? NET : SCAN)).hit).to.equal(false);
      expect((await arena.chaseOf(chase.id)).opened).to.equal(true);
      await expect(arena.connect(hunter).play(chase.id, HOME, SCAN, chase.proof, "0x")).to.be.revertedWithCustomError(arena, "NoTurnsLeft");
      await (await arena.connect(stranger).finish(chase.id, false, chase.proof)).wait();
      expect(await statusOf(chase)).to.equal(STATUS.escaped);
      await auditConsistent(chase, Array.from({ length: 8 }, (_, t) => ({ dest: HOME, action: t % 3 === 0 ? NET : SCAN })));
    });

    for (const seed of [21, 22, 23]) {
      it(`walked route ${seed} against a random hunter: every clue and hit matches the rules, audited`, async function () {
        const rng = seededRng(seed);
        const chase = await seal(walkRoute(rng));
        const moves: { dest: number; action: number }[] = [];
        let at = HOME;
        let nets = 3;
        while (chase.turns < 8 && !chase.hit) {
          const dest = pick(cells(legalDestinations(map, at)), rng);
          const action = nets > 0 && rng() < 0.3 ? NET : SCAN;
          if (action === NET) nets -= 1;
          const target = chase.route[chase.turns]!;
          const { band, hit } = await play(chase, dest, action);
          expect(hit, `turn ${chase.turns} hit`).to.equal(action === SCAN ? target === dest : has(netMask(dest), target));
          if (action === SCAN) expect(band, `turn ${chase.turns} band`).to.equal(scanBand(target, dest));
          moves.push({ dest, action });
          at = dest;
        }
        await (await arena.finish(chase.id, chase.hit, chase.proof)).wait();
        expect(await statusOf(chase)).to.equal(chase.hit ? STATUS.caught : STATUS.escaped);
        await auditConsistent(chase, moves);
      });
    }
  });

  describe("routes: legality is computed under encryption", function () {
    it("every hideout is a legal start; staying, moving every turn and hugging the edge are legal", async function () {
      for (const hideout of map.spawns) expect(await legalOf(await seal(stay(hideout))), `hideout ${hideout}`).to.equal(true);
      expect(await legalOf(await seal([36, 37, 38, 46, 54, 55, 63, 62])), "moves every turn").to.equal(true);
      expect(await legalOf(await seal([0, 1, 2, 2, 1, 0, 8, 16])), "along the top and left edges").to.equal(true);
    });

    it("the spec's illegal routes are sealed as illegal, and no proof can start them", async function () {
      const illegal: [string, number[]][] = [
        ["starts off the hideouts", [37, 37, 37, 37, 37, 37, 37, 37]],
        ["two steps in one turn", [36, 38, 38, 38, 38, 38, 38, 38]],
        ["diagonal", [36, 45, 45, 45, 45, 45, 45, 45]],
        ["into a building", [36, 44, 44, 44, 44, 44, 44, 44]],
        ["east across the row end (7 → 8)", [7, 8, 8, 8, 8, 8, 8, 8]],
        ["west across the row end (8 → 7)", [0, 8, 7, 7, 7, 7, 7, 7]],
        ["a wrapped value that jumps (63 → 71 = 7)", [55, 63, 71, 7, 7, 7, 7, 7]],
        ["legal until the last turn", [36, 37, 38, 46, 54, 55, 63, 0]],
      ];
      for (const [why, route] of illegal) {
        const chase = await seal(route);
        const legal = await openBool((await arena.chaseOf(chase.id)).legal);
        expect(legal.value, why).to.equal(false);
        await expect(arena.connect(hunter).play(chase.id, HOME, SCAN, legal.proof, await seatSig(chase, hunter.address)), `${why}: start it`).to.be.reverted;
      }
    });

    it("a value of 64 or more stands for its cell mod 64 (100 is E5)", async function () {
      const chase = await seal([100, 37, 38, 46, 54, 55, 63, 63]);
      expect(await legalOf(chase)).to.equal(true);
      const path = [40, 33, 35, 37, 46, 55];
      for (const dest of path.slice(0, 5)) await play(chase, dest);
      expect((await play(chase, 55)).hit, "the spec's worked example: caught on turn 6").to.equal(true);
      await (await arena.finish(chase.id, true, chase.proof)).wait();
      await auditConsistent(chase, scans(path));
    });
  });

  describe("the seat", function () {
    it("the seat signature is EIP-191 over (chainId, arena, chaseId, hunter)", async function () {
      const chase = await seal(stay(E5));
      const claim = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["uint256", "address", "uint64", "address"], [31337, address, chase.id, hunter.address]));
      expect(await arena.seatDigest(chase.id, hunter.address)).to.equal(ethers.hashMessage(ethers.getBytes(claim)));
    });

    it("refuses a bad signature, one made for another address or chase, a malleable twin, and the sender", async function () {
      const chase = await seal(stay(E5));
      const other = await seal(stay(E5));
      const forHunter = await seatSig(chase, hunter.address);
      const attempt = (who: HardhatEthersSigner, sig: string) => arena.connect(who).play(chase.id, HOME, SCAN, chase.proof, sig);
      await expect(attempt(hunter, "0x"), "no signature").to.be.revertedWithCustomError(arena, "BadSeatSignature");
      await expect(attempt(hunter, await seatSig(chase, hunter.address, ethers.Wallet.createRandom())), "another key").to.be.revertedWithCustomError(arena, "BadSeatSignature");
      await expect(attempt(stranger, forHunter), "copied from the hunter's pending transaction").to.be.revertedWithCustomError(arena, "BadSeatSignature");
      await expect(attempt(hunter, await seatSig(chase, hunter.address, chase.seat, other.id)), "made for another chase").to.be.revertedWithCustomError(arena, "BadSeatSignature");

      const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
      const sig = ethers.Signature.from(forHunter);
      const twin = ethers.concat([sig.r, ethers.toBeHex(N - BigInt(sig.s), 32), ethers.toBeHex(sig.v === 27 ? 28 : 27, 1)]);
      await expect(attempt(hunter, twin), "the high-s twin of a valid signature").to.be.revertedWithCustomError(arena, "BadSeatSignature");
      await expect(attempt(hider, await seatSig(chase, hider.address)), "the sender on their own chase").to.be.revertedWithCustomError(arena, "SelfChase");

      await (await attempt(hunter, forHunter)).wait();
      expect((await arena.chaseOf(chase.id)).hunter).to.equal(hunter.address);
      const proof = (await openBool((await arena.turnOf(chase.id, 0)).hit)).proof;
      await expect(arena.connect(stranger).play(chase.id, HOME, SCAN, proof, await seatSig(chase, stranger.address)), "a second claim with the key").to.be.revertedWithCustomError(arena, "NotHunter");
    });
  });

  describe("confidentiality: who can read what", function () {
    it("only the arena may use the route; the clue is the hunter's alone; legal and hit bits are public", async function () {
      const chase = await seal(stay(E5));
      await play(chase, 40);
      await play(chase, 41, NET);
      const acl = await ethers.getContractAt(
        ["function isAllowed(bytes32,address) view returns (bool)", "function isAllowedForDecryption(bytes32) view returns (bool)"],
        (await fhevm.getCoprocessorConfig(address)).ACLAddress,
      );
      for (const handle of await arena.routeHandles(chase.id)) {
        expect(await acl.isAllowed(handle, address)).to.equal(true);
        for (const who of [hider, hunter, stranger]) expect(await acl.isAllowed(handle, who.address)).to.equal(false);
        expect(await acl.isAllowedForDecryption(handle)).to.equal(false);
      }
      const scan = await arena.turnOf(chase.id, 0);
      expect(await acl.isAllowed(scan.result, hunter.address)).to.equal(true);
      for (const who of [hider, stranger]) expect(await acl.isAllowed(scan.result, who.address)).to.equal(false);
      expect(await acl.isAllowedForDecryption(scan.result)).to.equal(false);
      const net = await arena.turnOf(chase.id, 1);
      expect(await acl.isAllowed(net.result, hunter.address), "a net's result is its public hit bit").to.equal(false);
      expect(await acl.isAllowedForDecryption(scan.hit)).to.equal(true);
      expect(await acl.isAllowedForDecryption((await arena.chaseOf(chase.id)).legal)).to.equal(true);
    });

    it("nobody decrypts the route mid-chase, not even the sender; nobody else reads the hunter's clue", async function () {
      const chase = await seal(stay(E5));
      const { result } = await play(chase, 40);
      const [first] = await arena.routeHandles(chase.id);
      for (const who of [hider, hunter, stranger]) {
        await expect(fhevm.userDecryptEuint(FhevmType.euint64, first!, address, who), `${who.address} reads the route`).to.be.rejected;
      }
      await expect(fhevm.publicDecrypt([first!]), "the public reads the route").to.be.rejected;
      for (const who of [hider, stranger]) await expect(fhevm.userDecryptEuint(FhevmType.euint8, result, address, who)).to.be.rejected;
      await expect(fhevm.publicDecrypt([result])).to.be.rejected;
    });

    it("another account cannot clone a sealed route: the input proof is bound to its sender", async function () {
      const encrypted = await encrypt(stay(E5), hider);
      await (await arena.connect(hider).seal(ethers.Wallet.createRandom().address, encrypted.handles as never, encrypted.inputProof)).wait();
      await expect(arena.connect(stranger).seal(ethers.Wallet.createRandom().address, encrypted.handles as never, encrypted.inputProof)).to.be.reverted;
    });

    it("a closed chase stays sealed for good", async function () {
      const chase = await seal(stay(E5));
      await expect(arena.connect(hider).close(chase.id)).to.emit(arena, "ChaseEnded").withArgs(chase.id, STATUS.closed);
      await expect(fhevm.publicDecrypt([(await arena.routeHandles(chase.id))[0]!])).to.be.rejected;
      await expect(arena.audit(chase.id, "0x", "0x")).to.be.revertedWithCustomError(arena, "NotOpen");
    });
  });

  describe("replays and finalization", function () {
    it("a proof settles only its own value: no legality proof on turn 2, no old or foreign miss proof", async function () {
      const chase = await seal(stay(E5));
      const legalProof = chase.proof;
      await play(chase, 40);
      const turn1 = chase.proof;
      await play(chase, 41);
      const other = await seal(stay(7));
      await play(other, 48);
      await expect(arena.connect(hunter).play(chase.id, 33, SCAN, legalProof, "0x"), "the legality proof").to.be.reverted;
      await expect(arena.connect(hunter).play(chase.id, 33, SCAN, turn1, "0x"), "turn 1's proof on turn 3").to.be.reverted;
      await expect(arena.connect(hunter).play(chase.id, 33, SCAN, other.proof, "0x"), "another chase's proof").to.be.reverted;
      await expect(arena.connect(hunter).finish(chase.id, true, chase.proof), "a miss proof claiming a capture").to.be.reverted;
    });

    it("one chase per sender and seat; the seat cannot be zero", async function () {
      const encrypted = await encrypt(stay(E5), hider);
      const seat = ethers.Wallet.createRandom().address;
      await (await arena.connect(hider).seal(seat, encrypted.handles as never, encrypted.inputProof)).wait();
      await expect(arena.connect(hider).seal(seat, encrypted.handles as never, encrypted.inputProof)).to.be.revertedWithCustomError(arena, "ChaseExists");
      await expect(arena.connect(hider).seal(ethers.ZeroAddress, encrypted.handles as never, encrypted.inputProof)).to.be.revertedWithCustomError(arena, "ZeroSeat");
    });

    it("ends once: no second finish, no early escape, one audit, and no close after the first turn", async function () {
      const chase = await seal(stay(E5));
      await expect(arena.audit(chase.id, "0x", "0x")).to.be.revertedWithCustomError(arena, "NotOpen");
      await play(chase, 40);
      await expect(arena.connect(hider).close(chase.id)).to.be.revertedWithCustomError(arena, "WrongStatus");
      await expect(arena.connect(stranger).finish(chase.id, false, chase.proof), "an escape on turn 1").to.be.revertedWithCustomError(arena, "TooEarly");
      await expect(arena.connect(hider).finish(chase.id, false, chase.proof), "the sender ending it").to.be.revertedWithCustomError(arena, "TooEarly");
      await (await arena.connect(hunter).finish(chase.id, false, chase.proof)).wait();
      await expect(arena.connect(hunter).finish(chase.id, false, chase.proof)).to.be.revertedWithCustomError(arena, "WrongStatus");

      const record = await fhevm.publicDecrypt([...(await arena.recordHandles(chase.id))]);
      const words = record.abiEncodedClearValues.slice(2).match(/.{64}/g)!;
      const forged = "0x" + words.map((w, i) => (i === 9 ? (BigInt("0x" + w) ^ 1n).toString(16).padStart(64, "0") : w)).join("");
      await expect(arena.audit(chase.id, forged, record.decryptionProof), "a tampered clue").to.be.reverted;
      await (await arena.audit(chase.id, record.abiEncodedClearValues, record.decryptionProof)).wait();
      await expect(arena.audit(chase.id, record.abiEncodedClearValues, record.decryptionProof)).to.be.revertedWithCustomError(arena, "AlreadyAudited");
    });
  });

  describe("moves", function () {
    it("only legal destinations, known actions, three nets, the hunter alone, and nothing after the end", async function () {
      const chase = await seal(stay(7));
      const sig = await seatSig(chase, hunter.address);
      await expect(arena.connect(hunter).play(chase.id, 33, SCAN, chase.proof, sig), "beyond 2 streets").to.be.revertedWithCustomError(arena, "OutOfReach");
      await expect(arena.connect(hunter).play(chase.id, 50, SCAN, chase.proof, sig), "into a building").to.be.revertedWithCustomError(arena, "OutOfReach");
      await expect(arena.connect(hunter).play(chase.id, HOME, 2, chase.proof, sig)).to.be.revertedWithCustomError(arena, "UnknownAction");
      await expect(arena.connect(hunter).play(12345n, HOME, SCAN, chase.proof, sig), "no such chase").to.be.revertedWithCustomError(arena, "WrongStatus");
      for (let n = 0; n < 3; n++) await play(chase, HOME, NET);
      await expect(arena.connect(hunter).play(chase.id, HOME, NET, chase.proof, "0x")).to.be.revertedWithCustomError(arena, "NoNetsLeft");
      await expect(arena.connect(stranger).play(chase.id, HOME, SCAN, chase.proof, "0x")).to.be.revertedWithCustomError(arena, "NotHunter");
      await (await arena.connect(hunter).finish(chase.id, false, chase.proof)).wait();
      expect(await statusOf(chase)).to.equal(STATUS.gaveUp);
      await expect(arena.connect(hunter).play(chase.id, HOME, SCAN, chase.proof, "0x")).to.be.revertedWithCustomError(arena, "WrongStatus");
    });
  });

  describe("time: nobody has to come back", function () {
    it("giving up opens the record", async function () {
      const chase = await seal(stay(E5));
      await walk(chase, [40, 33]);
      await expect(arena.connect(hunter).finish(chase.id, false, chase.proof)).to.emit(arena, "RecordOpened");
      expect(await statusOf(chase)).to.equal(STATUS.gaveUp);
      await auditConsistent(chase, scans([40, 33]));
    });

    it("TURN_WINDOW after the last turn: anyone may time the chase out, and the hunter may no longer play", async function () {
      const gas = { gasLimit: 3_000_000 };
      const chase = await seal(stay(E5));
      await play(chase, 40);
      const deadline = Number((await arena.chaseOf(chase.id)).lastTurnAt) + TURN_WINDOW;
      await time.setNextBlockTimestamp(deadline - 1);
      await expect(arena.connect(stranger).finish(chase.id, false, chase.proof, gas), "a second early").to.be.revertedWithCustomError(arena, "TooEarly");
      await time.setNextBlockTimestamp(deadline);
      await expect(arena.connect(stranger).finish(chase.id, false, chase.proof, gas)).to.emit(arena, "ChaseEnded").withArgs(chase.id, STATUS.timedOut);
      expect((await arena.chaseOf(chase.id)).opened).to.equal(true);

      const late = await seal(stay(E5));
      await play(late, 40);
      await time.setNextBlockTimestamp(Number((await arena.chaseOf(late.id)).lastTurnAt) + TURN_WINDOW);
      await expect(arena.connect(hunter).play(late.id, 41, SCAN, late.proof, "0x", gas), "a turn at the deadline").to.be.revertedWithCustomError(arena, "TooLate");
    });

    it("JOIN_WINDOW after the seal: anyone may close an unstarted chase, and nobody may start it", async function () {
      const gas = { gasLimit: 3_000_000 };
      const chase = await seal(stay(E5));
      const deadline = Number((await arena.chaseOf(chase.id)).sealedAt) + JOIN_WINDOW;
      await time.setNextBlockTimestamp(deadline - 1);
      await expect(arena.connect(stranger).close(chase.id, gas), "a second early").to.be.revertedWithCustomError(arena, "TooEarly");
      await time.setNextBlockTimestamp(deadline);
      await expect(arena.connect(hunter).play(chase.id, HOME, SCAN, chase.proof, await seatSig(chase, hunter.address), gas)).to.be.revertedWithCustomError(arena, "TooLate");
      await (await arena.connect(stranger).close(chase.id, gas)).wait();
      expect(await statusOf(chase)).to.equal(STATUS.closed);
      await expect(fhevm.publicDecrypt([(await arena.routeHandles(chase.id))[0]!])).to.be.rejected;
    });
  });

  describe("side channels: cost never depends on the route", function () {
    it("sealing three different routes executes the same gas and HCU", async function () {
      const routes = [stay(E5), [36, 37, 38, 46, 54, 55, 63, 62], [37, 0, 63, 9, 9, 100, 255, 1]];
      const before = samples.length;
      for (const route of routes) await seal(route);
      const sealed = samples.slice(before).filter((s) => s.kind === "seal");
      expect(new Set(sealed.map((s) => s.executionGas)).size, `execution gas ${sealed.map((s) => s.executionGas)}`).to.equal(1);
      expect(new Set(sealed.map((s) => s.hcu)).size).to.equal(1);
    });

    it("the same move against different hidden positions executes the same gas and HCU", async function () {
      const chases = [await seal(stay(E5)), await seal(stay(7)), await seal(walkRoute(seededRng(5)))];
      const before = samples.length;
      for (const chase of chases) await play(chase, 40);
      for (const chase of chases) await play(chase, 41, NET);
      const turns = samples.slice(before);
      for (const kind of ["play:scan", "play:net"]) {
        const list = turns.filter((s) => s.kind === kind);
        expect(new Set(list.map((s) => s.executionGas)).size, `${kind} execution gas ${list.map((s) => s.executionGas)}`).to.equal(1);
        expect(new Set(list.map((s) => s.hcu)).size).to.equal(1);
      }
    });
  });
});
