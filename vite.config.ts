import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import preact from '@preact/preset-vite';
import { defineConfig, type Plugin } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, 'src');

/** Pages that exist so far; admin and game join as their phases add them. */
const pages = Object.fromEntries(
  [
    ['home', 'index.html'],
    ['kit', 'ui/kit.html'],
    ['rules', 'rules/index.html'],
    ['write', 'write/index.html'],
    ['game', 'game/index.html'],
    ['admin', 'admin/index.html'],
    ['guest', 'guest/index.html'],
  ]
    .map(([name, file]) => [name!, resolve(root, file!)] as const)
    .filter(([, file]) => existsSync(file)),
);

/** Prints the kit page's address when the dev server starts. */
const kitUrl = (): Plugin => ({
  name: 'qui7-kit-url',
  configureServer(server) {
    server.httpServer?.once('listening', () => {
      const url = server.resolvedUrls?.local[0];
      if (url) setTimeout(() => console.log(`  Kit:   ${url}ui/kit.html\n  Rules: ${url}rules/`), 50);
    });
  },
});

export default defineConfig({
  root,
  plugins: [preact(), kitUrl()],
  server: { host: '127.0.0.1', strictPort: false },
  build: {
    outDir: resolve(here, 'dist'),
    emptyOutDir: true,
    rollupOptions: { input: pages },
  },
});
