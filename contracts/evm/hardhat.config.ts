import "@fhevm/hardhat-plugin";
import "@nomicfoundation/hardhat-chai-matchers";
import "@nomicfoundation/hardhat-ethers";
import "@typechain/hardhat";
import { readFileSync, existsSync } from "fs";
import { resolve } from "path";
import type { HardhatUserConfig } from "hardhat/config";

// Testnet keys live in git-ignored .secrets/ (scripts/keys/gen-key.mjs); only addresses are ever printed.
const keyFile = resolve(__dirname, "../../.secrets/sepolia-deployer.key");
const sepoliaAccounts = existsSync(keyFile) ? [readFileSync(keyFile, "utf8").trim()] : [];

const config: HardhatUserConfig = {
  defaultNetwork: "hardhat",
  networks: {
    hardhat: { chainId: 31337 },
    sepolia: {
      chainId: 11155111,
      url: process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com",
      accounts: sepoliaAccounts,
    },
  },
  solidity: {
    version: "0.8.27",
    settings: {
      metadata: { bytecodeHash: "none" },
      optimizer: { enabled: true, runs: 800 },
      evmVersion: "cancun",
    },
  },
  typechain: { outDir: "types", target: "ethers-v6" },
  mocha: { timeout: 600_000 },
};

export default config;
