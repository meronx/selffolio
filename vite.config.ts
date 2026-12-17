import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';

export default defineConfig({
  plugins: [solid()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: true,
    allowedHosts: true,
  },
  worker: {
    format: 'es',
  },
  css: {
    modules: {
      localsConvention: 'camelCase',
    },
  },
  build: {
    assetsInlineLimit: 0,
  },
});
