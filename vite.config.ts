import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [
      react(), 
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        // Main bundle is ~2 MB; the default 2 MiB precache limit would fail the build as features grow.
        workbox: { maximumFileSizeToCacheInBytes: 5 * 1024 * 1024 },
        manifest: {
          name: 'Steermaster Inventory Dashboard',
          short_name: 'Steermaster',
          description: 'Steermaster Inventory, Orders & Revenue Dashboard',
          theme_color: '#ffffff',
          // PNG icons: iOS and many Android launchers reject SVG-only manifests.
          icons: [
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: 'maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
            { src: 'logo.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }
          ]
        }
      })
    ],
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
