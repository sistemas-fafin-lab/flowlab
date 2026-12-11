# 19: Consultas ao MySQL: Contas a Receber

**What to build:** as consultas de recebidos e das três pendências (lotes sem NF, particulares e requisições sem lote) vão para módulos próprios. O arquivo atual reexporta.

**Blocked by:** 17

**Status:** ready-for-agent

- [ ] Nenhuma consulta SQL muda; os testes existentes do Faturamento passam sem alteração.
- [ ] Roteiro: Faturas, Contas a Receber, Glosas e Recursos, Indicadores, Calendário de envios, Comparativos e Situação de Guias.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments

**11/Dez/2026 — análise da Fase 3 (antes de começar).**

- Tamanho no `bdLab.ts` depois da 18: cerca de 1.190 linhas. São os recebidos do mês (seção
  "RECEBIDOS NO MÊS"), as três pendências (lotes sem NF/RPS, Particulares, Sem lote) e o card
  "Total das requisições" do Dashboard, que ficou no `bdLab.ts` na 18 e é desta issue.
- Mesmo padrão da 17 e da 18: mover por faixa de linhas e conferir com script que toda linha do
  original aparece nos arquivos novos.
- O que estas seções usam do resto já está em `bdLab/sql.ts`: `sqlEventoCobravel`,
  `SQL_EVENTO_COBRAVEL`, `SQL_CONVENIO_COBRAVEL`, `SQL_SEM_LOTE_WHERE`, `STATUS_LOTE_CANCELADO`
  e `TIPOS_TAREFA_RECEBIDO_FATURAMENTO`. `like`, `escaparLike` e `MAX_BUSCA` também.
- `filtroEventoFatur` mora na seção de lotes (da 20), mas as Pendências também o usam: vai para
  `bdLab/sql.ts`, nunca importado do `bdLab.ts`. `listaEventosFaturamento` e
  `listarEventosFaturamento` (filtro "Status Faturamento") estão na seção de Pendências e são
  desta issue.
- Risco baixo. É a próxima recomendada.
