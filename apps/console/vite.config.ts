import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin, type ProxyOptions } from 'vite';
// Relative on purpose: the config is bundled before workspace packages can be resolved as TS.
import { brand } from '../../packages/brand/src/index.ts';

/** Fills the %BRAND_*% placeholders in index.html so the product name is never hard-coded. */
function brandHtml(): Plugin {
  const values: Record<string, string> = {
    BRAND_CONSOLE_NAME: brand.consoleName,
    BRAND_THEME_COLOR: brand.themeColor,
  };
  return {
    name: 'fsm-brand-html',
    transformIndexHtml(html) {
      return html.replace(/%(BRAND_[A-Z_]+)%/g, (match, key: string) => values[key] ?? match);
    },
  };
}

/**
 * The console is always hosted under /console/ (the API serves the built files there),
 * so dev, preview and production share one base path.
 */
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
  base: '/console/',
  plugins: [brandHtml(), react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { port: 5174, strictPort: true, proxy: apiProxy },
  preview: { port: 5174, strictPort: true, proxy: apiProxy },
  // No public source maps: the API serves this folder as it is.
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false },
});
