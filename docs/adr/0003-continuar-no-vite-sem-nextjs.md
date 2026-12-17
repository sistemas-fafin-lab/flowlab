# 0003: continuar no Vite, sem migrar para o Next.js

Data: 2026-12-17 · Status: aceito

## Contexto

O plano de refatoração deixou para depois das Fases 2 e 3 a decisão de migrar para o Next.js (`docs/plans/refactor/PLANO_REFACTOR.md`, Fase 4; issue 26). Com o código já organizado, comparamos o que o Next.js traria com o que o FlowLab já tem:

- **Front e API no mesmo projeto:** já existe. A API fica em `api/` (funções da Vercel) e o `npm run dev` roda as duas coisas (`vite.devApi.ts`, Fase 1).
- **Páginas montadas no servidor (abrir mais rápido, aparecer no Google):** quase não ajuda. Todo o sistema fica atrás de login e nenhuma tela é buscada no Google.
- **Componentes de servidor:** exigiriam guardar a sessão do Supabase em cookies (`@supabase/ssr`), o que mexe no login, nas permissões e nas regras de acesso do banco (RLS). É risco alto para pouco ganho.
- **Cada tela carregada separadamente:** já é assim, com `lazy` nas rotas.

Números em 17/12/2026: o build leva cerca de 17 s. O pacote inicial tinha 610 kB (182 kB compactado), e o Vite avisava que passava de 500 kB.

Migrar exigiria trocar as rotas do React Router pelas do Next.js, renomear as variáveis `VITE_` para `NEXT_PUBLIC_`, converter as 12 funções de `api/` e testar todas as telas de novo.

## Decisão

- **O FlowLab continua no Vite com React Router.** Não há migração para o Next.js.
- **O pacote inicial é tratado no próprio Vite.** Em `vite.config.ts`, `manualChunks` separa as bibliotecas que já iam no pacote inicial em pacotes próprios: `react` (React e React Router), `supabase`, `motion` (framer-motion) e `react-query`. Elas mudam pouco, então ficam no cache do navegador entre os deploys, e só o código do app é baixado de novo. Biblioteca usada por uma tela só não entra nessa lista: continua indo junto com a tela que a usa.
- **O login (`Auth`) e a troca obrigatória de senha (`ForcePasswordChange`) carregam com `lazy`.** Quem já está logado não baixa essas telas.

## Consequências

- O código do app no pacote inicial caiu de 610 kB para 131 kB (37 kB compactado). Somando as bibliotecas, o primeiro acesso baixa cerca de 590 kB (180 kB compactado), quase o mesmo de antes. A diferença aparece a cada deploy: o navegador baixa de novo só os 131 kB do app.
- O que ainda pesa no primeiro acesso é o framer-motion (139 kB), usado na moldura (`Layout`, inclusive a reordenação do menu) e no login. Tirá-lo de lá seria reescrever essas animações.
- O pacote da tela de Faturamento (650 kB, só carrega quando ela é aberta) continua acima do aviso de 500 kB do Vite.
- A decisão volta a ser discutida se o FlowLab ganhar páginas públicas que precisem aparecer no Google, como um site, um portal do paciente ou laudos abertos sem login.
