import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    // Em desenvolvimento, `/api` é encaminhado ao servidor Elysia local (apps/server).
    // Ajuste a porta se mudar `PORT` em apps/server/.env.
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
