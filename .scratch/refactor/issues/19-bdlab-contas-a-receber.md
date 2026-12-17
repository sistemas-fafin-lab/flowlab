# 19: Consultas ao MySQL: Contas a Receber

**What to build:** as consultas de recebidos e das três pendências (lotes sem NF, particulares e requisições sem lote) vão para módulos próprios. O arquivo atual reexporta.

**Blocked by:** 17

**Status:** done

- [x] Nenhuma consulta SQL muda; os testes existentes do Faturamento passam sem alteração.
- [x] Roteiro: Faturas, Contas a Receber, Glosas e Recursos, Indicadores, Calendário de envios, Comparativos e Situação de Guias.
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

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

**11/Dez/2026 — feito.**

- `bdLab/recebidos.ts` (169 linhas): os dois cards do Dashboard, `listarRecebidosMes` e
  `totalRequisicoesDoPeriodo`.
- `bdLab/pendencias.ts` (481): lotes sem NF/RPS (`listarLotesPendentes`, `detalharLotePendencia`,
  `STATUS_PENDENCIA`) e o que as três listas compartilham (`limiteEAteEfetivoHoje`,
  `resumoNaoFaturaveis`/`NaoFaturaveisResumo`, `SQL_QTD_TAREFAS`). As três listas são tratadas como
  um assunto só: Particulares e Sem lote importam daqui (dito no cabeçalho).
- `bdLab/pendenciasParticulares.ts` (287), com `SQL_EVENTO_COBRAVEL_PARTICULAR` e
  `SQL_EVENTO_NAO_COBRAVEL_PARTICULAR`, que só ela usa; `bdLab/pendenciasSemLote.ts` (265).
- `bdLab/statusFaturamento.ts` (93), módulo a mais que a análise não previa: os rótulos de
  `eventofatur` (`listaEventosFaturamento`, `eventosFaturamento`, `listarEventosFaturamento`,
  `statusFaturamentoResumo`, `StatusFaturamentoResumo`) são usados também pelos lotes da aba
  Faturas, que ficam no `bdLab.ts` até a 20. Em `pendencias.ts`, os lotes importariam das Pendências.
- Para `bdLab/sql.ts`: `filtroEventoFatur` (como previsto), `SQL_RESUMO_EVENTO_FATUR`,
  `STLOT_LABELS` e `TAMANHO_PADRAO`, porque lotes e pendências usam os quatro. `MAX_TAMANHO` ficou
  no `bdLab.ts` (nenhum módulo de `bdLab/` usa). `STLOT_LABELS` agora mora ao lado de
  `STATUS_LOTE_CANCELADO`/`STATUS_ENVIADOS_PADRAO`: o status do lote caiu de três lugares para dois
  (falta `STATUS_LOTE_NAO_FATURADO` em `regrasCobranca.ts`, para a 21).
- `bdLab.ts` caiu de 3635 para 2438 linhas e reexporta tudo o que era público (108 nomes);
  nenhum importador mudou. Movido por faixa de linhas com script; conferido que toda linha não
  vazia do original aparece nos arquivos novos. Diferenças: imports, reexports, cabeçalhos,
  `export` nos itens compartilhados e comentários que diziam "acima" agora apontam o arquivo.
  Nenhum SQL mudou.

**Verificação:**
- `tsc` com tsconfig temporário que inclui `api/`: mesmos 5 erros antigos do HEAD (3 deles,
  `linhas[0] ?? {}` do Total das requisições, foram junto para `recebidos.ts`).
  `tsc -p tsconfig.app.json`: os 25 antigos.
- `eslint` em `bdLab.ts` e `bdLab/`: limpo.
- `npm test`: 328 arquivos, 3881 testes passando, sem alteração em teste.
- `npm run dev` contra o banco de teste, logado como administrador (link mágico), chamadas `/api`
  em 200, console e log do dev sem erro:
  - Contas a Receber, Dashboard: Total das requisições R$ 4.073.644,18 / 13.085 (igual à 18);
    Recebido no mês de dez/2026 R$ 142.618,00 (511 requisições, 26 lotes; "Ver lotes" com 26);
    widgets de Pendências (sem lote R$ 387.411,50; particulares R$ 373.750,03; lotes sem NF
    R$ 13.288.731,83, 1.264 lotes).
  - Pendências: Sem NF (lotes) com status do lote e Status Faturamento, detalhe do lote 13
    (8 requisições), filtro Status Faturamento DEVOLVIDO (4 lotes); Particulares e Sem lote de
    dez/2026. Comparativos de nov/2026 (as seis chamadas).
  - Faturas (50 lotes de dez/2026; filtro DEVOLVIDO em 200, sem lote no mês), Glosas e Recursos,
    Indicadores de nov/2026 (R$ 1.232.142,54, 4.017 requisições), Calendário de envios
    (19 atrasados) e Situação das guias.
