import { DISTRICT_ONE, type DistrictMap } from "@blackops/rules";

export function districtArgs(map: DistrictMap = DISTRICT_ONE): [bigint, number, bigint] {
  const spawns = map.spawns.reduce((acc, cell, k) => acc | (BigInt(cell) << BigInt(8 * k)), 0n);
  return [map.walk, map.hunterStart, spawns];
}
