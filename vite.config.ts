import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // the built site works from any folder
  build: { chunkSizeWarningLimit: 1500 }, // MapLibre is large; that is expected
});
