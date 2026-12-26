import { defineConfig } from 'vitest/config';
import { loadEnv, type Plugin } from 'vite';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import react from '@vitejs/plugin-react';

const API_ROUTES = ['chat', 'speech', 'status', 'style', 'voice'];

/**
 * Vite's dev server doesn't run the `api/` functions that the host executes in
 * production, so `npm run dev` would otherwise 404 on every chat request and
 * silently drop the app into demo mode. This mounts the same handlers in dev,
 * meaning local development exercises the real proxy rather than a stub.
 */
function apiDevServer(): Plugin {
  return {
    name: 'api-dev-server',
    apply: 'serve',
    configureServer(server) {
      // Vite only exposes VITE_-prefixed variables, and only to the client.
      // Server keys in .env have to be handed to the functions explicitly.
      const env = loadEnv(server.config.mode, server.config.root, '');
      for (const [key, value] of Object.entries(env)) process.env[key] ??= value;
      // Lets api/_lib/owner.ts know that only this machine can reach the server.
      // With --host, others on the network can too, and the passcode applies.
      const { host } = server.config.server;
      const localOnly = !host || host === 'localhost' || host === '127.0.0.1';
      process.env.JARVIS_LOCAL_DEV = localOnly ? '1' : '';

      for (const route of API_ROUTES) {
        server.middlewares.use(`/api/${route}`, async (req, res) => {
          const abort = new AbortController();
          res.on('close', () => abort.abort());
          try {
            const { default: handler } = await server.ssrLoadModule(`/api/${route}.ts`);

            const chunks: Buffer[] = [];
            for await (const chunk of req) chunks.push(chunk as Buffer);
            const body = Buffer.concat(chunks);

            const request = new Request(`http://localhost${req.url ?? '/'}`, {
              method: req.method,
              headers: req.headers as HeadersInit,
              body: body.length > 0 ? body : undefined,
              signal: abort.signal,
            });

            const response: Response = await handler(request);
            res.statusCode = response.status;
            response.headers.forEach((value, key) => res.setHeader(key, value));
            // Piped rather than buffered, so streamed speech really streams.
            if (response.body) {
              await pipeline(Readable.fromWeb(response.body as NodeReadableStream), res);
            } else {
              res.end();
            }
          } catch (error) {
            if (abort.signal.aborted) return;
            console.error(`[api-dev-server] /api/${route} failed:`, error);
            if (!res.headersSent) {
              res.statusCode = 500;
              res.setHeader('content-type', 'application/json');
            }
            res.end(JSON.stringify({ error: 'internal_error' }));
          }
        });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), apiDevServer()],
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
  build: {
    rollupOptions: {
      output: {
        // Three.js and its helpers dominate the bundle and change far less
        // often than app code, so splitting them lets browsers keep them cached
        // across deploys instead of re-downloading ~700kB each time.
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return;
          if (id.includes('/three/') || id.includes('@react-three') || id.includes('/postprocessing/')) return 'three';
          if (id.includes('framer-motion')) return 'motion';
        },
      },
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.ts', 'api/**/*.test.ts'],
  },
});
