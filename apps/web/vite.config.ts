import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // In development the API runs with `npm run dev:api` on port 8787.
  server: { proxy: { '/api': 'http://localhost:8787' } },
});
