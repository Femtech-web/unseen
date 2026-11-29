// Finishes and audits a hunt from public data alone, for hunts a player left open. Anyone may relay this.
//   HUNT=6 npx hardhat run scripts/settle.ts --network sepolia
import { readFileSync } from "fs";
import { ethers, fhevm, network } from "hardhat";
import { resolve } from "path";
import { liveFees } from "./lib/fees";

const ACTIVE = 1n;
const MAX_TURNS = 8n;

async function main() {
  await fhevm.initializeCLIApi();
  const address = JSON.parse(readFileSync(resolve(__dirname, `../../../deployments/${network.name}.json`), "utf8")).contracts.HuntArena.address;
  const arena = await ethers.getContractAt("HuntArena", address);
  const huntId = BigInt(process.env.HUNT ?? 0);
  const { turn, status, verdict } = await arena.huntOf(huntId);

  if (status === ACTIVE) {
    if (turn === 0n) throw new Error(`hunt ${huntId} has no turns to settle`);
    const { hit: handle } = await arena.turnOf(huntId, turn - 1n);
    const decrypted = await fhevm.publicDecrypt([handle]);
    const value = decrypted.clearValues[handle as `0x${string}`];
    const hit = value === true || value === 1n;
    if (!hit && turn < MAX_TURNS) throw new Error(`hunt ${huntId} is still in play (turn ${turn}, last turn missed)`);
    const receipt = await (await arena.finish(huntId, hit, decrypted.decryptionProof, { gasLimit: 7_000_000n, ...(await liveFees()) })).wait();
    console.log(`hunt ${huntId}: finished (${hit ? "captured" : "escaped"}) in tx ${receipt!.hash}`);
  }
  if (verdict === 0n) {
    const transcript = await fhevm.publicDecrypt([...(await arena.transcriptHandles(huntId))]);
    const receipt = await (
      await arena.audit(huntId, transcript.abiEncodedClearValues, transcript.decryptionProof, { gasLimit: 2_500_000n, ...(await liveFees()) })
    ).wait();
    console.log(`hunt ${huntId}: audited in tx ${receipt!.hash}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
