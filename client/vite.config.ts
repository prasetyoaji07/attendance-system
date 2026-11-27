import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    // Dibuka ke jaringan lokal supaya HP di Wi-Fi yang sama bisa membuka layar QR Lokasi saat uji scan.
    // Hanya untuk server dev. Kembalikan ke tertutup (hapus baris ini) bila tidak sedang menguji.
    host: true,
    proxy: { '/api': { target: 'http://localhost:3001', changeOrigin: true } },
  },
});
