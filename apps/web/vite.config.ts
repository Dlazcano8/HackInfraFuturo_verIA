import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export default defineConfig({
  plugins: [react()],
  // Load monorepo root `.env` so VITE_API_URL matches local/Render setup.
  envDir: rootDir,
  server: {
    port: 5173,
    fs: {
      allow: [rootDir],
    },
  },
});
