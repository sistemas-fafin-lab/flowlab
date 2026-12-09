# 10 — Pendências da revisão da Fase 1

**What to build:** dois pontos pequenos que a revisão do PR #44 apontou e que não
impediram o merge.

1. **Tipos das props nas telas sob demanda.** Em `src/App.tsx`, o `telaSobDemanda`
   converte cada tela para `React.ComponentType<Record<string, unknown>>`, e o TypeScript
   para de checar as props (por exemplo, o `children` de `QualidadeProviders`). Manter o
   tipo do export: `M[K]` restrito a `React.ComponentType`.
2. **No dev, uma área inteira falha se faltar uma dependência.** O `vite.devApi.ts`
   carrega o dispatcher `[action].ts`, que importa todos os handlers da área. Avaliar se
   vale mostrar no erro 500 qual módulo faltou e sugerir `npm install`, sem mudar a
   resolução das rotas.

Plano: §2 Fase 1.

**Blocked by:** —

**Status:** ready-for-agent

- [ ] `telaSobDemanda` mantém o tipo das props; `npx tsc` continua sem erro novo.
- [ ] Erro de módulo ausente no dev diz qual pacote falta (teste em `vite.devApi.test.ts`).

## Comments
