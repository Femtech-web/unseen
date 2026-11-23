import { ethers } from "hardhat";

/**
 * EIP-1559 fees from the live base fee. Hardhat's defaults pay ~1 gwei per gas on Sepolia, where blocks are far
 * from full and a tip of a few wei lands in the next block (see docs/adr/002-gasless-play.md, "Cost").
 */
export async function liveFees(): Promise<{ maxFeePerGas: bigint; maxPriorityFeePerGas: bigint }> {
  const block = await ethers.provider.getBlock("latest");
  const suggested = BigInt(await ethers.provider.send("eth_maxPriorityFeePerGas", []));
  const tip = suggested > 1_000_000n ? suggested : 1_000_000n;
  return { maxFeePerGas: (block!.baseFeePerGas ?? 0n) * 3n + tip, maxPriorityFeePerGas: tip };
}
