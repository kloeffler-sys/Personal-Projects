import path from 'path';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

import runtimeErrorOverlay from '@replit/vite-plugin-runtime-error-modal';

const onReplit = Boolean(process.env.REPL_ID || process.env.REPLIT_DEPLOYMENT);
const host = onReplit ? '0.0.0.0' : '127.0.0.1';
const development = !onReplit && process.env.NODE_ENV !== 'production';
const tailscale = development && process.env.UFT_TAILSCALE === '1';
const phone = development && !tailscale && process.env.UFT_LAN === '1';
const extraHosts = process.env.UFT_ALLOWED_HOSTS?.split(',').map(host => host.trim()).filter(Boolean) ?? [];
const tailHost = tailscale && process.env.UFT_APP_ORIGIN
  ? new URL(process.env.UFT_APP_ORIGIN).hostname : undefined;
if (tailscale && (!tailHost || !extraHosts.includes(tailHost))) {
  throw new Error('Start Tailscale access with pnpm dev:tailscale.');
}
// Both phone scripts pass the web port separately so Express still runs on 8080.
const port = Number((phone || tailscale ? process.env.UFT_WEB_PORT : undefined) ?? process.env.PORT ?? 5173);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Invalid PORT');
}

// Replit routes /api to Express. Vite provides the same path for local development.
const proxy = onReplit ? undefined : { '/api': 'http://127.0.0.1:8080' };

// Vite copies public/ verbatim. Stamp only the output, never the source files.
function installableApp(): Plugin {
  let base: string;
  return {
    name: 'uft-installable-app',
    configResolved(config) { base = config.base; },
    async writeBundle({ dir }, bundle) {
      if (!dir) return;
      const sw = path.join(dir, 'sw.js');
      const manifestPath = path.join(dir, 'manifest.webmanifest');
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      // Unlike start_url, the manifest ID resolves against the origin.
      manifest.id = new URL(base, 'https://localhost/').pathname;
      await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
      const source = await readFile(sw, 'utf8');
      // Fonts are referenced by the CSS rather than the HTML shell. Include
      // even the weights that aren't used on the first screen online.
      const fonts = Object.keys(bundle).filter(file => /\.woff2?$/.test(file));
      await writeFile(sw, source
        .replace('__UFT_BUILD_ID__', randomUUID())
        .replace('"__UFT_FONTS__"', JSON.stringify(fonts)));
    },
  };
}

export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  // Prebundle lazy readers at startup. Discovering one during an import
  // would make Vite reload the page and discard the draft under review.
  optimizeDeps: {
    include: ['@garmin/fitsdk', 'pdfjs-dist/legacy/build/pdf.mjs', 'tesseract.js'],
  },
  plugins: [
    installableApp(),
    react(),
    tailwindcss(),
    runtimeErrorOverlay(),
    phone && {
      name: 'uft-phone-hint',
      configureServer(server) {
        const printUrls = server.printUrls;
        server.printUrls = () => {
          printUrls();
          server.config.logger.info('On your phone (same Wi-Fi), open the Network URL above.');
        };
      },
    },
    ...(process.env.NODE_ENV !== 'production' &&
    process.env.REPL_ID !== undefined
      ? [
          await import('@replit/vite-plugin-cartographer').then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, '..'),
            }),
          ),
          await import('@replit/vite-plugin-dev-banner').then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@assets': path.resolve(
        import.meta.dirname,
        '..',
        '..',
        'attached_assets',
      ),
    },
    dedupe: ['react', 'react-dom'],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist/public'),
    emptyOutDir: true,
  },
  server: {
    port,
    strictPort: true,
    host: phone ? '0.0.0.0' : host,
    hmr: tailscale ? { protocol: 'wss', host: tailHost, clientPort: 443 } : undefined,
    proxy,
    allowedHosts: onReplit ? true : development ? [...extraHosts, ...(phone ? ['.local'] : [])] : undefined,
    fs: {
      strict: true,
    },
  },
  preview: {
    port,
    host,
    proxy,
    allowedHosts: onReplit ? true : undefined,
  },
});
