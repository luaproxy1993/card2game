import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/card2game/',
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
