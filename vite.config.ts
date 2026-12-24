import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  base: './',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
    proxy: {
      '/stock-cache': 'http://127.0.0.1:18765',
      '/stock-snapshots': 'http://127.0.0.1:18765',
      '/api/stock-snapshot': 'http://127.0.0.1:18765',
      '/wp3-apps': 'http://127.0.0.1:18765',
      '/sound-studio': 'http://127.0.0.1:18765',
      '/api/sound-studio/bank': 'http://127.0.0.1:18765',
      '/upstream-web': 'http://127.0.0.1:18765',
      '/bundled-preview': 'http://127.0.0.1:18765',
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome134',
    sourcemap: false,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
