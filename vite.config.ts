import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { injectBuildTime } from './vite-plugins/inject-build-time';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, '.', '');

  // Determine base path:
  // - In dev mode: always '/'
  // - In build mode: use VITE_BASE_PATH env var or default to '/'
  const base = command === 'build'
    ? (env.VITE_BASE_PATH || '/')
    : '/';

  return {
    base,
    server: {
      port: 5100,
      host: '0.0.0.0',
      allowedHosts: true,
    },
    plugins: [react(), injectBuildTime()],
    define: {
      '__BUILD_DATE__': JSON.stringify((() => {
        const now = new Date();
        const options = {
          timeZone: 'Asia/Tokyo',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false
        } as const;
        const formatter = new Intl.DateTimeFormat('ja-JP', options);
        const parts = formatter.formatToParts(now);
        const getPart = (type: string) => parts.find(p => p.type === type)?.value;
        return `${getPart('year')}.${getPart('month')}.${getPart('day')} ${getPart('hour')}:${getPart('minute')}`;
      })())
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      }
    },
    build: {
      outDir: 'dist',
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          play: path.resolve(__dirname, 'play/index.html'),
        },
      }
    }
  };
});
