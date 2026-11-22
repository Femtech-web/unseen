// Diagnostic: time one user decryption of a turn's scan result on a live network.
//   HUNT=1 TURN=0 npx hardhat run scripts/probe-decrypt.ts --network sepolia
import { FhevmType } from "@fhevm/hardhat-plugin";
import { readFileSync } from "fs";
import { ethers, fhevm, network } from "hardhat";
import { resolve } from "path";

async function main() {
  await fhevm.initializeCLIApi();
  const address = JSON.parse(readFileSync(resolve(__dirname, `../../../deployments/${network.name}.json`), "utf8")).contracts.HuntArena.address;
  const arena = await ethers.getContractAt("HuntArena", address);
  const [player] = await ethers.getSigners();
  const { result } = await arena.turnOf(BigInt(process.env.HUNT ?? 1), BigInt(process.env.TURN ?? 0));
  console.log(`handle ${result}`);
  const t0 = performance.now();
  const band = await fhevm.userDecryptEuint(FhevmType.euint8, result, address, player!);
  console.log(`band ${band} in ${Math.round(performance.now() - t0)} ms`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
