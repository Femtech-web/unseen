// Deploys GetawayArena for The Underpass and adds it to deployments/<network>.json, leaving HuntArena and
// GlassArena (and all their evidence) untouched.
//   npx hardhat run scripts/deploy-getaway.ts --network sepolia
import { readFileSync, writeFileSync } from "fs";
import { ethers, network } from "hardhat";
import { resolve } from "path";
import { districtArgs } from "../test/helpers/district";
import { liveFees } from "./lib/fees";

async function main() {
  const out = resolve(__dirname, `../../../deployments/${network.name}.json`);
  const deployments = JSON.parse(readFileSync(out, "utf8"));
  if (deployments.contracts.GetawayArena) throw new Error(`GetawayArena is already deployed at ${deployments.contracts.GetawayArena.address}`);

  const [deployer] = await ethers.getSigners();
  console.log(`network ${network.name}, deployer ${deployer!.address}`);
  // eth_estimateGas on 2026-12-02: 21.3M. Sepolia's blocks hold 200M.
  const contract = await ethers.deployContract("GetawayArena", districtArgs(), { gasLimit: 26_000_000n, ...(await liveFees()) });
  const receipt = await contract.deploymentTransaction()!.wait();
  const address = await contract.getAddress();
  console.log(`GetawayArena ${address} (tx ${receipt!.hash}, gas ${receipt!.gasUsed})`);

  deployments.contracts.GetawayArena = { address, tx: receipt!.hash, block: receipt!.blockNumber, deployedAt: new Date().toISOString() };
  writeFileSync(out, JSON.stringify(deployments, null, 2) + "\n");
  console.log(`wrote ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
