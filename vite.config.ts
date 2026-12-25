import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages serves the app under /card2game/; Cloudflare Pages serves it at /.
const base = process.env.VITE_BASE_PATH || '/card2game/';

export default defineConfig({
  base,
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
