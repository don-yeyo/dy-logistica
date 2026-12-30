import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveDevProxyTarget(env) {
  const explicitTarget = String(env.VITE_DEV_PROXY_TARGET || '').trim();
  if (explicitTarget) return explicitTarget;

  const apiUrl = String(env.VITE_API_URL || '').trim();
  if (/^https?:\/\//i.test(apiUrl)) {
    try {
      return new URL(apiUrl).origin;
    } catch {
      // Continuar al fallback por defecto
    }
  }

  return 'http://localhost:5000';
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, '');
  const proxyTarget = resolveDevProxyTarget(env);

  return {
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version)
    },
    plugins: [
      react(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.js',
        registerType: 'prompt',
        includeAssets: ['favicon.ico', 'favicon.svg', 'logo.png', 'icons/*.png'],
        manifest: {
          name: 'Don Yeyo Logística',
          short_name: 'DY Log',
          description: 'PWA de Logística para choferes y gestión operativa de Don Yeyo S.A.',
          theme_color: '#0d2c5c',
          background_color: '#f4f4f4',
          display: 'standalone',
          orientation: 'portrait',
          scope: '/',
          start_url: '/',
          lang: 'es',
          icons: [
            {
              src: '/icons/icon-192x192.png',
              sizes: '192x192',
              type: 'image/png'
            },
            {
              src: '/icons/icon-512x512.png',
              sizes: '512x512',
              type: 'image/png'
            },
            {
              src: '/icons/icon-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any maskable'
            }
          ]
        }
      })
    ],
    server: {
      port: 3000,
      host: true,
      proxy: {
        '/api': {
          target: proxyTarget,
          changeOrigin: true
        },
        '/uploads': {
          target: proxyTarget,
          changeOrigin: true
        }
      }
    }
  };
});
