import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { SECURITY_HEADERS } from './security.mjs';

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  build: { target: 'es2023' },
  server: { port: 5173, strictPort: true },
  // The same headers as production, so a local check of the built app is a real check.
  preview: { port: 4173, strictPort: true, headers: SECURITY_HEADERS },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/replay/**/*.test.ts'],
  },
});
