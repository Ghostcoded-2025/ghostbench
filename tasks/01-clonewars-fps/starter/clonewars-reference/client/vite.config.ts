import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  server: { port: 5173 },
  build: { outDir: 'dist' },
  resolve: {
    alias: {
      '@clonewars/shared': resolve(__dirname, '../shared/src/index.ts'),
    },
  },
});
