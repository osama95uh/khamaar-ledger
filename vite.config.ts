import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.ico',
          'apple-touch-icon.png',
          'icon.svg',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'screenshots/mobile.jpg',
          'screenshots/desktop.jpg',
          'assets/aistudio/ic_launcher_round_add712b1.png',
          'assets/aistudio/ic_launcher_7e745743.png',
          'assets/aistudio/ic_launcher_foreground_6cad1412.png',
        ],
        manifest: {
          id: '/',
          name: 'Agro-Cirkle',
          short_name: 'Agro-Cirkle',
          description: 'Agro-Cirkle — ১৮৮ ডিমের ইনকিউবেটর, মাদার মুরগি ও হাঁসের ফ্লক, দৈনিক ডিম ও লাভ-ক্ষতি হিসাব।',
          lang: 'bn',
          dir: 'ltr',
          theme_color: '#15803D',
          background_color: '#F8FAF9',
          display: 'standalone',
          display_override: ['window-controls-overlay', 'standalone', 'minimal-ui'],
          orientation: 'any',
          start_url: '/',
          scope: '/',
          categories: ['business', 'finance', 'productivity'],
          prefer_related_applications: false,
          related_applications: [],
          handle_links: 'preferred',
          launch_handler: {
            client_mode: ['focus-existing', 'auto'],
          },
          edge_side_panel: {
            preferred_width: 400,
          },
          icons: [
            {
              src: '/assets/aistudio/ic_launcher_round_add712b1.png',
              sizes: '72x72',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/assets/aistudio/ic_launcher_7e745743.png',
              sizes: '72x72',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/assets/aistudio/ic_launcher_foreground_6cad1412.png',
              sizes: '162x162',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          screenshots: [
            {
              src: '/screenshots/mobile.jpg',
              sizes: '768x1376',
              type: 'image/jpeg',
              form_factor: 'narrow',
              label: 'Agro-Cirkle মোবাইল ড্যাশবোর্ড ও ১৮৮ ডিমের ইনকিউবেটর',
            },
            {
              src: '/screenshots/desktop.jpg',
              sizes: '1376x768',
              type: 'image/jpeg',
              form_factor: 'wide',
              label: 'Agro-Cirkle ড্যাশবোর্ড, মাসিক খরচ চার্ট ও লাভ-ক্ষতি রিপোর্ট',
            },
          ],
          shortcuts: [
            {
              name: '১৮৮ ইনকিউবেটর (ডিম বসান)',
              short_name: 'ইনকিউবেটর',
              description: 'নতুন হ্যাচিং ব্যাচ বসান ও ক্যান্ডলিং দেখুন',
              url: '/?tab=incubator',
              icons: [
                {
                  src: '/pwa-192x192.png',
                  sizes: '192x192',
                  type: 'image/png',
                },
              ],
            },
            {
              name: 'ফ্লক ও দৈনিক ডিম',
              short_name: 'ফ্লক ও ডিম',
              description: 'মুরগি ও হাঁসের ফ্লক এবং দৈনিক ডিম সংগ্রহ লিখুন',
              url: '/?tab=flocks',
              icons: [
                {
                  src: '/pwa-192x192.png',
                  sizes: '192x192',
                  type: 'image/png',
                },
              ],
            },
            {
              name: 'বাচ্চা বিক্রি ও বাকি',
              short_name: 'বিক্রি ও বাকি',
              description: 'নতুন বিক্রি লিখুন ও ক্রেতার বকেয়া আদায় করুন',
              url: '/?tab=sales',
              icons: [
                {
                  src: '/pwa-192x192.png',
                  sizes: '192x192',
                  type: 'image/png',
                },
              ],
            },
            {
              name: 'খরচ, লাভ-ক্ষতি ও ব্যাকআপ',
              short_name: 'হিসাব',
              description: 'খরচ যোগ করুন ও ফ্লক ভিত্তিক লাভ-ক্ষতি দেখুন',
              url: '/?tab=accounts',
              icons: [
                {
                  src: '/pwa-192x192.png',
                  sizes: '192x192',
                  type: 'image/png',
                },
              ],
            },
          ],
          file_handlers: [
            {
              action: '/?tab=accounts',
              accept: {
                'application/json': ['.json'],
              },
            },
          ],
          share_target: {
            action: '/?tab=accounts',
            method: 'GET',
            params: {
              title: 'title',
              text: 'text',
              url: 'url',
            },
          },
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/manifest\.webmanifest$/],
          runtimeCaching: [
            {
              urlPattern: /^\/api\/farm-state$/i,
              handler: 'NetworkFirst',
              method: 'GET',
              options: {
                cacheName: 'khamaar-farm-state-cache',
                networkTimeoutSeconds: 4,
                expiration: {
                  maxEntries: 5,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
                cacheableResponse: {
                  statuses: [200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
