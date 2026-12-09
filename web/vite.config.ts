import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:47615' },
  },
  build: {
    rollupOptions: {
      // Two apps: Pomofocus at /, the Tasks app at /tasks.
      input: { main: 'index.html', tasks: 'tasks.html' },
    },
  },
});
