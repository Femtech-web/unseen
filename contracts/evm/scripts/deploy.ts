// Deploys HuntArena and its transparent baseline, GlassArena, for The Underpass; records addresses.
//   npx hardhat run scripts/deploy.ts --network sepolia
import { mkdirSync, writeFileSync } from "fs";
import { ethers, network } from "hardhat";
import { resolve } from "path";
import { districtArgs } from "../test/helpers/district";
import { liveFees } from "./lib/fees";

async function main() {
  const [deployer] = await ethers.getSigners();
  const args = districtArgs();
  console.log(`network ${network.name}, deployer ${deployer!.address}`);

  const deployments: Record<string, unknown> = {};
  for (const name of ["HuntArena", "GlassArena"]) {
    const contract = await ethers.deployContract(name, args, await liveFees());
    const receipt = await contract.deploymentTransaction()!.wait();
    deployments[name] = { address: await contract.getAddress(), tx: receipt!.hash, block: receipt!.blockNumber };
    console.log(`${name} ${await contract.getAddress()} (tx ${receipt!.hash})`);
  }

  const out = resolve(__dirname, `../../../deployments/${network.name}.json`);
  mkdirSync(resolve(out, ".."), { recursive: true });
  writeFileSync(
    out,
    JSON.stringify(
      {
        chainId: Number((await ethers.provider.getNetwork()).chainId),
        deployer: deployer!.address,
        deployedAt: new Date().toISOString(),
        district: { walk: args[0].toString(), hunterStart: args[1], spawns: args[2].toString() },
        contracts: deployments,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`wrote ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
