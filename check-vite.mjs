import { createServer } from 'vite';

export function createCheckServer(logLevel = 'error') {
  return createServer({ cacheDir: 'node_modules/.vite-checks',
    server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel });
}
