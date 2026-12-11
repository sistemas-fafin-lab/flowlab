# 24: Gestão de Solicitações dividida

**What to build:** a tela de gestão de Solicitações (cerca de 2800 linhas) vira componentes menores (lista, filtros, detalhe e modais) e as regras que moram na tela (status, quem pode aprovar, período) viram funções puras com teste. O comportamento não muda.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] Combinar a divisão antes de mover.
- [ ] Roteiro: o mesmo da issue 05.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments

**11/Dez/2026 — análise da Fase 3 (antes de começar).**

- `src/components/RequestManagement.tsx`: 2.676 linhas, 47 `useState`, 3 `useEffect`, 3
  consultas diretas ao Supabase e 69 menções a modais e diálogos. 20 commits em 90 dias: é a
  tela da fase que mais muda depois do `bdLab.ts`.
- Nenhum teste da tela. As regras a extrair (status, quem pode aprovar, período) nascem com
  teste, como a issue pede.
- Antes de mover: conferir a previsão de entrega na tela, que não foi vista na verificação da
  05 (ver Comments da 05). No dev de 11/12 o console mostrou "Should have a queue" em
  `usePrevisaoDeEntrega`, provavelmente efeito do recarregamento a quente (HMR), mas vale
  confirmar numa carga limpa.
- A divisão precisa ser combinada com o usuário antes de mover (primeiro critério da issue).
