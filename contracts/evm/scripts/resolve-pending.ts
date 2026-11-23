// Settles a hunt's pending net from its public KMS decryption. Anyone may relay this.
//   HUNT=6 npx hardhat run scripts/resolve-pending.ts --network sepolia
import { readFileSync } from "fs";
import { ethers, fhevm, network } from "hardhat";
import { resolve } from "path";
import { liveFees } from "./lib/fees";

async function main() {
  await fhevm.initializeCLIApi();
  const address = JSON.parse(readFileSync(resolve(__dirname, `../../../deployments/${network.name}.json`), "utf8")).contracts.HuntArena.address;
  const arena = await ethers.getContractAt("HuntArena", address);
  const huntId = BigInt(process.env.HUNT ?? 0);
  const { turn, status } = await arena.huntOf(huntId);
  if (Number(status) !== 2) throw new Error(`hunt ${huntId} has no pending net (status ${status})`);
  const { result } = await arena.turnOf(huntId, Number(turn) - 1);
  const decrypted = await fhevm.publicDecrypt([result]);
  const netted = Number(decrypted.clearValues[result as `0x${string}`]) === 1;
  const receipt = await (await arena.resolveCatch(huntId, netted, decrypted.decryptionProof, { gasLimit: 600_000n, ...(await liveFees()) })).wait();
  console.log(`hunt ${huntId}: net ${netted ? "HIT" : "missed"}, settled in tx ${receipt!.hash}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
