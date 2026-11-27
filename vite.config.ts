import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://localhost:8080', changeOrigin: true } },
  },
  build: { outDir: 'dist/client', assetsDir: 'assets', rollupOptions: { output: { entryFileNames: 'assets/[name]-[hash].js', chunkFileNames: 'assets/[name]-[hash].js', assetFileNames: (asset) => asset.name?.endsWith('.css') ? 'styles.css' : 'assets/[name]-[hash][extname]' } } },
});
