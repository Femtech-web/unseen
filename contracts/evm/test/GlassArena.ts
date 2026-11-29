import { ACTION_CODE, DISTRICT_ONE, LEVELS, RULES, caught, cells, has, legalDestinations, reach, type Cell } from "@blackops/rules";
import { expect } from "chai";
import { ethers } from "hardhat";
import { deployGlass } from "./helpers/driver";

// Street distance from `to` to every cell (walls block), by growing the reachable set one step at a time.
function streetDistances(to: Cell): Map<Cell, number> {
  const distances = new Map<Cell, number>();
  for (let steps = 0; distances.size < cells(DISTRICT_ONE.walk).length; steps++) {
    for (const c of cells(reach(to, steps, DISTRICT_ONE.walk))) if (!distances.has(c)) distances.set(c, steps);
  }
  return distances;
}

// The baseline: the identical game with plaintext state. A bot that only reads public storage wins.
describe("GlassArena (transparent baseline)", function () {
  it("a storage-reading peeker catches the target in every hunt", async function () {
    const [, player] = await ethers.getSigners();
    const glass = await deployGlass();
    const turnsToCapture: number[] = [];

    for (let h = 0; h < 25; h++) {
      await (await glass.connect(player).startHunt(LEVELS.courier.code)).wait();
      const huntId = await glass.huntCount();
      for (;;) {
        const hunt = await glass.hunts(huntId);
        if (hunt.over) {
          expect(hunt.captured, `hunt ${huntId}`).to.equal(true);
          turnsToCapture.push(Number(hunt.turn));
          break;
        }
        const target = Number(hunt.target);
        const options = cells(legalDestinations(DISTRICT_ONE, Number(hunt.hunter))).filter((c) => has(DISTRICT_ONE.walk, c));
        // Step onto it if it is in reach, net it if a net covers it, otherwise close in by street distance.
        const netting = Number(hunt.netsUsed) < RULES.nets ? options.find((c) => caught(target, c)) : undefined;
        const distance = streetDistances(target);
        const closest = options.reduce((a: Cell, b: Cell) => (distance.get(b)! < distance.get(a)! ? b : a));
        const dest = options.includes(target) ? target : (netting ?? closest);
        const action = dest === netting && dest !== target ? ACTION_CODE.catch : ACTION_CODE.scan;
        await (await glass.connect(player).play(huntId, dest, action)).wait();
      }
    }
    const mean = turnsToCapture.reduce((a, b) => a + b, 0) / turnsToCapture.length;
    console.log(`      glass peeker: 25/25 captured, mean ${mean.toFixed(2)} turns, max ${Math.max(...turnsToCapture)}`);
  });
});
