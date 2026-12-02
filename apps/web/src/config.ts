import deployment from '../../../deployments/sepolia.json';

/** Working title: one place to rename the game. */
export const GAME = {
  name: 'Unseen',
  tagline: 'Something is hiding in the city. Nobody can see it, not even us.',
} as const;

export const SEPOLIA = {
  chainId: 11155111,
  explorer: 'https://sepolia.etherscan.io',
  /** Load-balanced public nodes lag; every read and every broadcast races them all. */
  rpcUrls: ['https://ethereum-sepolia-rpc.publicnode.com', 'https://sepolia.gateway.tenderly.co'],
  arena: deployment.contracts.HuntArena.address,
  glass: deployment.contracts.GlassArena.address,
  getaway: deployment.contracts.GetawayArena.address,
} as const;

export const txUrl = (hash: string): string => `${SEPOLIA.explorer}/tx/${hash}`;
export const addressUrl = (address: string): string => `${SEPOLIA.explorer}/address/${address}`;

export const REPO_URL = 'https://github.com/Femtech-web/unseen';
export const docUrl = (path: string): string => `${REPO_URL}/blob/main/${path}`;
