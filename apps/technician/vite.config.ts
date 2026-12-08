import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin, type ProxyOptions } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
// Relative on purpose: the config is loaded before workspace packages can be resolved as TS.
import { brand } from '../../packages/brand/src/index.ts';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

/** Fills the %BRAND_*% placeholders in index.html so no customer-facing name is hard-coded. */
function brandHtml(): Plugin {
  const values: Record<string, string> = {
    BRAND_APP_NAME: brand.technicianAppName,
    BRAND_SHORT_NAME: brand.technicianAppShortName,
    BRAND_THEME_COLOR: brand.themeColor,
    BRAND_TAGLINE: brand.tagline,
  };
  return {
    name: 'fsm-brand-html',
    transformIndexHtml(html) {
      return html.replace(/%(BRAND_[A-Z_]+)%/g, (match, key: string) => values[key] ?? match);
    },
  };
}

const apiProxy: Record<string, ProxyOptions> = {
  '/api': {
    target: process.env.VITE_API_PROXY ?? 'http://localhost:4000',
    changeOrigin: true,
    // The realtime stream (GET /api/v1/events) stays open: never time it out.
    timeout: 0,
    proxyTimeout: 0,
    configure(proxy) {
      proxy.on('proxyReq', (proxyReq, req) => {
        // Ask the API for an uncompressed stream so each event is flushed as it is written.
        if (req.headers.accept?.includes('text/event-stream')) {
          proxyReq.setHeader('Accept-Encoding', 'identity');
        }
      });
      proxy.on('proxyRes', (proxyRes, _req, res) => {
        if (proxyRes.headers['content-type']?.includes('text/event-stream')) {
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('X-Accel-Buffering', 'no');
        }
      });
    },
  },
};

export default defineConfig({
  plugins: [
    brandHtml(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: brand.technicianAppName,
        short_name: brand.technicianAppShortName,
        description: brand.tagline,
        theme_color: brand.themeColor,
        background_color: brand.backgroundColor,
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // App shell only. Only the Latin font subset is precached; the rest load on demand.
        globPatterns: ['**/*.{js,css,html,svg,png}', '**/*-latin-wght-normal-*.woff2'],
        navigateFallback: 'index.html',
        // The API and the console (served from the same origin in production) are not ours.
        navigateFallbackDenylist: [/^\/api(\/|$)/, /^\/console(\/|$)/],
        cleanupOutdatedCaches: true,
        // No runtimeCaching on purpose: /api is never cached and never routed through the
        // service worker, so live telemetry is always fresh and the SSE stream is untouched.
      },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  // `host: true` so a phone on the same network can open http://<computer-ip>:5173 (see README).
  server: { port: 5173, strictPort: true, host: true, proxy: apiProxy },
  preview: { port: 5173, strictPort: true, proxy: apiProxy },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // No public source maps: the API serves this folder as it is.
    sourcemap: false,
    rolldownOptions: {
      output: {
        // Libraries change far less often than the app: keep them in their own cached chunk.
        codeSplitting: {
          groups: [{ name: 'vendor', test: /node_modules/ }],
        },
      },
    },
  },
});
