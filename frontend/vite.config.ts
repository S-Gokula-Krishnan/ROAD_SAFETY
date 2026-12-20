import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/control-room/' : '/',
  plugins: [react()],
  build: {
    outDir: '../static/command_center',
    emptyOutDir: true,
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/hospitals': 'http://127.0.0.1:5000',
      '/cameras': 'http://127.0.0.1:5000',
      '/ambulances': 'http://127.0.0.1:5000',
      '/incidents': 'http://127.0.0.1:5000',
      '/events': 'http://127.0.0.1:5000',
      '/model': 'http://127.0.0.1:5000',
    },
  },
}));
