// Generate a fresh Sepolia key into git-ignored .secrets/; prints only the address (fund that address).
//   node scripts/keys/gen-key.mjs .secrets/sepolia-deployer.key
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Wallet } from 'ethers';

const out = process.argv[2];
if (!out) { console.error('usage: gen-key.mjs <path>'); process.exit(1); }
if (existsSync(out)) { console.error(`${out} exists, refusing to overwrite`); process.exit(1); }
mkdirSync(dirname(out), { recursive: true, mode: 0o700 });
const wallet = Wallet.createRandom();
writeFileSync(out, wallet.privateKey + '\n', { mode: 0o600 });
chmodSync(out, 0o600);
console.log('ADDRESS', wallet.address);
