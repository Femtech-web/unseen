import { CELLS, DISTRICT_ONE, RULES, cells, moveTarget, reach, ring, scanBand } from "@blackops/rules";
import { expect } from "chai";
import { ethers } from "hardhat";
import type { RulesHarness } from "../types";

// HuntRules.sol (used by the onchain audit and GlassArena) must agree with packages/rules everywhere.
describe("RulesParity: HuntRules.sol ≡ packages/rules", function () {
  let rules: RulesHarness;
  const streets = cells(DISTRICT_ONE.walk);

  before(async function () {
    rules = (await ethers.deployContract("RulesHarness")) as unknown as RulesHarness;
  });

  it("rings and reach agree for every cell", async function () {
    for (let c = 0; c < CELLS; c++) {
      for (const radius of [RULES.hotRadius, RULES.warmRadius, RULES.coolRadius]) expect(await rules.ring(c, radius)).to.equal(ring(c, radius));
    }
    for (const c of streets) expect(await rules.reach(c, RULES.moveRange, DISTRICT_ONE.walk)).to.equal(reach(c, RULES.moveRange, DISTRICT_ONE.walk));
  });

  it("scan bands and target moves agree for every (target, hunter) street pair and every draw", async function () {
    let checked = 0;
    for (const target of streets) {
      for (const hunter of streets) {
        expect(Number(await rules.scanBand(target, hunter))).to.equal(scanBand(target, hunter));
        const onchain = await rules.moveTargetAllDraws(DISTRICT_ONE.walk, target, hunter);
        for (let draw = 0; draw < RULES.drawBound; draw++) {
          expect(Number(onchain[draw]), `target ${target} hunter ${hunter} draw ${draw}`).to.equal(
            moveTarget(DISTRICT_ONE, target, hunter, draw),
          );
          checked++;
        }
      }
    }
    expect(checked).to.equal(streets.length * streets.length * RULES.drawBound);
  });
});
