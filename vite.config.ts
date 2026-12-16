import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'favicon.png', 'logo-mark.png', 'apple-touch-icon.png', 'config.js'],
      manifest: {
        name: 'DayBoost',
        short_name: 'DayBoost',
        description: 'Ta journée : agenda, tâches et emails à relancer.',
        lang: 'fr',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#faf7f2',
        theme_color: '#faf7f2',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png}'],
        globIgnores: ['config.js'],
        // Notifications push (voir public/push-sw.js et le dossier worker/)
        importScripts: ['push-sw.js'],
        runtimeCaching: [{ urlPattern: /config\.js$/, handler: 'NetworkFirst' }],
      },
    }),
  ],
});
