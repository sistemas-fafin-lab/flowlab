# 24: Gestão de Solicitações dividida

**What to build:** a tela de gestão de Solicitações (cerca de 2800 linhas) vira componentes menores (lista, filtros, detalhe e modais) e as regras que moram na tela (status, quem pode aprovar, período) viram funções puras com teste. O comportamento não muda.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] Combinar a divisão antes de mover.
- [ ] Roteiro: o mesmo da issue 05.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
