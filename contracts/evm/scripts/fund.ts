// Sends test ETH from the deployer, e.g. to refill the gas drip.
//   TO=0x… ETH=0.02 npx hardhat run scripts/fund.ts --network sepolia
import { ethers } from "hardhat";
import { liveFees } from "./lib/fees";

async function main() {
  const [deployer] = await ethers.getSigners();
  const to = ethers.getAddress(process.env.TO ?? "");
  const value = ethers.parseEther(process.env.ETH ?? "0");
  const receipt = await (await deployer!.sendTransaction({ to, value, ...(await liveFees()) })).wait();
  console.log(`sent ${ethers.formatEther(value)} ETH to ${to} in tx ${receipt!.hash}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
