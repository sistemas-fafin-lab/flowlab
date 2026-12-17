import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { devApiPlugin } from './vite.devApi';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // loadEnv com prefix '' carrega TODAS as vars (inclusive as do servidor, sem
  // prefixo VITE_), que o devApiPlugin repassa aos handlers de api/ no dev.
  // loadEnv também copia o process.env por cima do arquivo: tira o que o
  // devApiPlugin gravou na partida anterior para o .env editado valer.
  for (const k of (globalThis as { __flowlabEnvDoArquivo?: Set<string> }).__flowlabEnvDoArquivo ?? []) delete process.env[k];
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [react(), devApiPlugin(env)],
    optimizeDeps: {
      exclude: ['lucide-react'],
    },
    build: {
      rollupOptions: {
        output: {
          // Bibliotecas que o app inteiro usa em pacotes próprios: mudam pouco, então ficam no
          // cache do navegador entre os deploys, e só o código do app é baixado de novo.
          // Só entram aqui as que já vão no pacote inicial; o resto continua indo com a tela
          // que usa (ver docs/adr/0003).
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom|@remix-run\/router)\//.test(id)) return 'react';
            if (id.includes('node_modules/@supabase/')) return 'supabase';
            if (/node_modules\/(framer-motion|motion-dom|motion-utils)\//.test(id)) return 'motion';
            if (id.includes('node_modules/@tanstack/')) return 'react-query';
            return undefined;
          },
        },
      },
    },
  };
});
