import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiPort = process.env.TTS_PORT || '3001';

const apiProxy = {
  '/api': {
    target: `http://127.0.0.1:${apiPort}`,
    changeOrigin: true,
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: apiProxy,
  },
  preview: {
    proxy: apiProxy,
  },
});
