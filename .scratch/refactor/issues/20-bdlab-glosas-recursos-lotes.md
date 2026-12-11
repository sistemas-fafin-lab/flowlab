# 20: Consultas ao MySQL: Glosas e Recursos, e Lotes

**What to build:** as consultas de lotes, glosas e recursos (inclusive o histórico do legado, a foto do dashboard, as tarefas e as imagens da requisição) vão para módulos próprios. O arquivo atual reexporta.

**Blocked by:** 17

**Status:** ready-for-agent

- [ ] Nenhuma consulta SQL muda; os testes existentes do Faturamento passam sem alteração.
- [ ] Roteiro: Faturas, Contas a Receber, Glosas e Recursos, Indicadores, Calendário de envios, Comparativos e Situação de Guias.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments

**11/Dez/2026 — análise da Fase 3 (antes de começar).**

- É a maior da fase: cerca de 2.350 linhas do `bdLab.ts` depois da 18, quase o dobro da 19.
  São quatro assuntos:
  1. lotes e Faturas (listagem, detalhe, fontes pagadoras, locais de origem, cobranças de
     testes, recebidos e saldos dos lotes, dados para os títulos, responsáveis pelo fechamento);
  2. "Lotes enviados no mês" do Calendário de envios (ficou no `bdLab.ts` na 18);
  3. foto de Glosas e Recursos (glosas e recursos do período, requisições ainda glosadas,
     detalhe do recurso, tarefas e imagens da requisição);
  4. histórico do legado (glosas e recursos do apLIS).
- Proposta: dois commits, um para lotes (1 e 2) e outro para glosas e recursos (3 e 4).
- Decidir aqui a casa definitiva de `SQL_JOIN_LOTE_RECURSO` e `SQL_REQUISICAO_GLOSADA`, que a 18
  deixou em `bdLab/sql.ts`: podem ir para o módulo de glosas e recursos, que a Pontuação
  importaria.
- "Lotes enviados no mês" usa `STATUS_ENVIADOS_PADRAO`, que já está em `bdLab/sql.ts`.
