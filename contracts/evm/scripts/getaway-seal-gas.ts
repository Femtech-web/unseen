// Does a seal's gas depend on the route? Two experiments, each sealing every route several times:
// - fixed: each route is encrypted once and sealed under fresh seats, so only public values change (the seat and
//   the chase ID);
// - fresh: each route is encrypted anew for every seal, so the ciphertexts and the input proof change too.
// A spread within a route is not the route's; the routes are then compared with each other. Every chase is
// closed afterwards, unopened.
//   npx hardhat run scripts/getaway-seal-gas.ts --network sepolia
import type { ContractTransactionResponse } from "ethers";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { ethers, fhevm, network } from "hardhat";
import { resolve } from "path";
import type { GetawayArena } from "../types";
import { liveFees } from "./lib/fees";

const SEATS = 3;
const ENCRYPTIONS = 5;
const ROUTES: Record<string, number[]> = {
  "stay on 36": [36, 36, 36, 36, 36, 36, 36, 36],
  "walk 7 → 4 → 7": [7, 6, 5, 4, 4, 5, 6, 7],
  // The one seal of 2026-12-02 that used 4 gas less (docs/results/getaway-sepolia-2026-12-02.json, "withdrawn").
  "E5 → H8 → G8": [36, 37, 38, 46, 54, 55, 63, 62],
};
type Experiment = "fixed" | "fresh";

function intrinsicGas(data: string): number {
  let gas = 21_000;
  for (let i = 2; i < data.length; i += 2) gas += data.slice(i, i + 2) === "00" ? 4 : 16;
  return gas;
}

async function main() {
  await fhevm.initializeCLIApi();
  const address: string = JSON.parse(readFileSync(resolve(__dirname, `../../../deployments/${network.name}.json`), "utf8")).contracts.GetawayArena
    .address;
  const [hider] = await ethers.getSigners();
  const arena = (await ethers.getContractAt("GetawayArena", address, hider!)) as unknown as GetawayArena;
  const fees = await liveFees();
  let nonce = await ethers.provider.getTransactionCount(hider!.address, "pending");
  const tx = (gasLimit: bigint) => ({ gasLimit, nonce: nonce++, ...fees });
  const mined = async (pending: Promise<ContractTransactionResponse>) => {
    const sent = await pending;
    return { sent, receipt: (await sent.wait())! };
  };

  const encrypt = (values: number[]) => {
    const input = fhevm.createEncryptedInput(address, hider!.address);
    for (const v of values) input.add8(v);
    return input.encrypt();
  };
  const seals: { experiment: Experiment; route: string; seat: string; chaseId: string; executionGas: number; gasUsed: number; tx: string }[] = [];
  const runs: [Experiment, number][] = [
    ["fixed", SEATS],
    ["fresh", ENCRYPTIONS],
  ];
  for (const [experiment, times] of runs)
    for (const [route, values] of Object.entries(ROUTES)) {
      let encrypted = await encrypt(values);
      for (let k = 0; k < times; k++) {
        if (experiment === "fresh" && k > 0) encrypted = await encrypt(values);
        const seat = ethers.Wallet.createRandom().address;
        const { sent, receipt } = await mined(arena.seal(seat, encrypted.handles as never, encrypted.inputProof, tx(8_000_000n)));
        const sealed = receipt.logs.map((l) => arena.interface.parseLog(l)).find((e) => e?.name === "ChaseSealed")!;
        const row = {
          experiment,
          route,
          seat,
          chaseId: sealed.args.chaseId.toString(),
          executionGas: Number(receipt.gasUsed) - intrinsicGas(sent.data),
          gasUsed: Number(receipt.gasUsed),
          tx: sent.hash,
        };
        seals.push(row);
        console.log(`${experiment}, ${route}, seat ${seat}: execution ${row.executionGas}`);
      }
    }
  for (const s of seals) await mined(arena.close(BigInt(s.chaseId), tx(300_000n)));

  const spread = (rows: typeof seals) => Math.max(...rows.map((r) => r.executionGas)) - Math.min(...rows.map((r) => r.executionGas));
  const per = <T>(f: (rows: typeof seals) => T) =>
    Object.fromEntries(
      runs.map(([e]) => [e, Object.fromEntries(Object.keys(ROUTES).map((r) => [r, f(seals.filter((s) => s.experiment === e && s.route === r))]))])
    );
  const byRoute = per((rows) => rows.map((s) => s.executionGas));
  const summary = { withinRoute: per(spread), overall: spread(seals) };
  const out = resolve(__dirname, `../../../docs/results/getaway-seal-gas-sepolia-${new Date().toISOString().slice(0, 10)}.json`);
  mkdirSync(resolve(out, ".."), { recursive: true });
  writeFileSync(out, JSON.stringify({ network: network.name, arena: address, routes: ROUTES, byRoute, summary, seals }, null, 2) + "\n");
  console.log(`\nspread within each route ${JSON.stringify(summary.withinRoute)}, overall ${summary.overall}; all ${seals.length} chases closed`);
  console.log(`wrote ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
