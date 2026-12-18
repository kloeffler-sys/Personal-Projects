import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

import runtimeErrorOverlay from '@replit/vite-plugin-runtime-error-modal';

const onReplit = Boolean(process.env.REPL_ID || process.env.REPLIT_DEPLOYMENT);
const host = onReplit ? '0.0.0.0' : '127.0.0.1';
const development = !onReplit && process.env.NODE_ENV !== 'production';
const phone = development && process.env.UFT_LAN === '1';
const extraHosts = process.env.UFT_ALLOWED_HOSTS?.split(',').map(host => host.trim()).filter(Boolean) ?? [];
// dev:phone passes the requested web port separately so Express still runs on 8080.
const port = Number((phone ? process.env.UFT_WEB_PORT : undefined) ?? process.env.PORT ?? 5173);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Invalid PORT');
}

// Replit routes /api to Express. Vite provides the same path for local development.
const proxy = onReplit ? undefined : { '/api': 'http://127.0.0.1:8080' };

export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  // Prebundle lazy readers at startup. Discovering one during an import
  // would make Vite reload the page and discard the draft under review.
  optimizeDeps: {
    include: ['@garmin/fitsdk', 'pdfjs-dist/legacy/build/pdf.mjs', 'tesseract.js'],
  },
  plugins: [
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
