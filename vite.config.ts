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
  };
});
