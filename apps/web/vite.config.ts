import react from '@vitejs/plugin-react';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { topUp } from './api/drip';

const dripKeyFile = fileURLToPath(new URL('../../.secrets/drip.key', import.meta.url));

/** Serves /api/drip in development exactly as Vercel does in production, with the key from .secrets/. */
function devDrip(): Plugin {
  return {
    name: 'dev-drip',
    configureServer(server) {
      server.middlewares.use('/api/drip', (req, res) => {
        let raw = '';
        req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
        req.on('end', async () => {
          const key = process.env.DRIP_KEY ?? (existsSync(dripKeyFile) ? readFileSync(dripKeyFile, 'utf8').trim() : undefined);
          const send = (status: number, body: unknown) => {
            res.statusCode = status;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify(body));
          };
          try {
            const address = (JSON.parse(raw || '{}') as { address?: unknown }).address;
            const result = await topUp(address, req.socket.remoteAddress ?? 'local', key);
            send(result.status, result.body);
          } catch (error) {
            send(502, { error: (error as Error).message });
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), devDrip()],
  server: { port: 5178 },
  // Pre-bundling would move the relayer SDK away from its WASM files and break their relative URLs.
  optimizeDeps: { exclude: ['@zama-fhe/relayer-sdk'] },
  build: {
    target: 'es2022',
    // getaway.html: the Getaway two-player prototype, a separate page that shares no state with the game.
    rollupOptions: { input: { main: fileURLToPath(new URL('index.html', import.meta.url)), getaway: fileURLToPath(new URL('getaway.html', import.meta.url)) } },
  },
});
