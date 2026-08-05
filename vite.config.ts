import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Dev-only proxy target for the API server (server/, `npm run dev` there).
// It defaults to PORT 3001 but is run on 3002 locally because 3001 is taken;
// see .claude/launch.json. Change this line if you run the API elsewhere.
const apiProxyTarget = 'http://localhost:3002'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'icons/apple-touch-icon.png',
        'icons/favicon-16x16.png',
        'icons/favicon-32x32.png',
      ],
      manifest: {
        name: 'সোনারগাঁও সরকারবাড়ী জামে মসজিদ',
        short_name: 'সোনারগাঁও সরকারবাড়ী জামে মসজিদ',
        description: 'সোনারগাঁও সরকারবাড়ী জামে মসজিদের নামাজের সময়, কার্যক্রম, অনুদান ও হিসাব।',
        lang: 'bn',
        dir: 'ltr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#f6f0e2',
        theme_color: '#0a4034',
        categories: ['community', 'lifestyle'],
        icons: [
          {
            src: '/icons/masjid-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/masjid-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/masjid-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,png,woff,woff2}'],
        globIgnores: ['**/api/**'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api(?:\/|$)/],
        runtimeCaching: [
          {
            urlPattern: /^https?:\/\/[^/]+\/api(?:\/|$)/i,
            handler: 'NetworkOnly',
            method: 'GET',
          },
          {
            urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\//i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts',
              expiration: {
                maxEntries: 12,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  server: {
    proxy: {
      '/api': apiProxyTarget,
    },
  },
})
