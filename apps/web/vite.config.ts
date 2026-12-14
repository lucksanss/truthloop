import tailwind from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const proxy = { '/api': process.env.API_PROXY ?? 'http://localhost:3001' };

export default defineConfig({
  envDir: '../..', // one .env at the repo root; only VITE_* values reach the browser
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
  plugins: [
    react(),
    tailwind(),
    VitePWA({
      // Never reload on our own: the user is asked, and only outside a running game.
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'TRUTHLOOP', short_name: 'TRUTHLOOP', description: 'Private Truth or Dare with friends',
        start_url: '/game', display: 'standalone', background_color: '#2b0b57', theme_color: '#2b0b57',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // Static build output only. No runtime caching: API, state and chat are never stored.
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png}', '**/*-latin-wght-normal*.woff2', '**/*-latin-400-normal*.woff2'], navigateFallbackDenylist: [/^\/api/], runtimeCaching: [] },
    }),
  ],
});
