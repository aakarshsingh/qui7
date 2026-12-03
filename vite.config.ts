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
    ['kit', 'ui/kit.html'],
    ['rules', 'rules/index.html'],
    ['game', 'game/index.html'],
    ['admin', 'admin/index.html'],
  ]
    .map(([name, file]) => [name!, resolve(root, file!)] as const)
    .filter(([, file]) => existsSync(file)),
);

/**
 * The rules page is plain HTML with its own styles; this gives it the
 * bundled fonts (via the shared tokens) without editing the page.
 */
const rulesFonts = (): Plugin => ({
  name: 'qui7-rules-fonts',
  transformIndexHtml: {
    order: 'pre',
    handler(html, ctx) {
      if (!ctx.filename.replace(/\\/g, '/').endsWith('/rules/index.html')) return html;
      return html.replace('</head>', '<link rel="stylesheet" href="/styles/tokens.css">\n</head>');
    },
  },
});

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
  plugins: [preact(), rulesFonts(), kitUrl()],
  server: { host: '127.0.0.1', strictPort: false },
  build: {
    outDir: resolve(here, 'dist'),
    emptyOutDir: true,
    rollupOptions: { input: pages },
  },
});
