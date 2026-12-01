import type { NextConfig } from 'next';
import { fileURLToPath } from 'node:url';

const config: NextConfig = {
  // The workspace root, so the rules package and deployments/ outside this app are traced into the build.
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  transpilePackages: ['@blackops/rules'],
  // Built with webpack, not Turbopack: the rules package imports its TypeScript as './board.js', which only
  // webpack's extensionAlias maps back to './board.ts'.
  webpack(config: { resolve: { extensionAlias?: Record<string, string[]> } }) {
    config.resolve.extensionAlias = { '.js': ['.ts', '.tsx', '.js'] };
    return config;
  },
  // Cross-origin isolation lets the relayer SDK prove encrypted inputs on every core: 6.3 s → 1.2 s on a 10-core laptop.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
        ],
      },
    ];
  },
};

export default config;
