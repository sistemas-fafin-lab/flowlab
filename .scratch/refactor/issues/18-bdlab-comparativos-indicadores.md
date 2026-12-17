# 18: Consultas ao MySQL: Comparativos, Indicadores, Pontuação do setor e Meta sugerida

**What to build:** as consultas das abas Comparativos (envios, volume, SLA, conversão, Glosa da DRE), dos Indicadores, da Pontuação do setor e dos Elegíveis da Meta sugerida vão para módulos próprios. O arquivo atual reexporta.

**Blocked by:** 17

**Status:** done

- [x] Nenhuma consulta SQL muda; os testes existentes do Faturamento passam sem alteração.
- [x] Roteiro: Faturas, Contas a Receber, Glosas e Recursos, Indicadores, Calendário de envios, Comparativos e Situação de Guias.
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments

**11/Dez/2026 — feito.**

- `bdLab/comparativos.ts` (409 linhas): envios por convênio (aba Envios), volume de envio por mês, marcos do SLA, conversão de requisições
  e glosa por mês de solicitação (DRE).
- `bdLab/indicadores.ts` (91): `listarLinhasFaturadas`.
- `bdLab/pontuacao.ts` (239): tarefas pendentes, guias sem lote, zero glosa e os usuários do
  apLIS das Frentes (`buscarUsuariosAplisAtivos`, `usuarioAplisAtivo`), que só a Pontuação usa.
- `bdLab/metaSugerida.ts` (62): `listarElegiveisPorMes`.
- `bdLab/sql.ts` (123), novo: os pedaços de SQL e as constantes que mais de um assunto usa
  (`like`/`escaparLike`/`MAX_BUSCA`, `sqlEventoCobravel`/`SQL_EVENTO_COBRAVEL`,
  `SQL_CONVENIO_COBRAVEL`/`SQL_SEM_LOTE_WHERE`, `SQL_JOIN_LOTE_RECURSO`/`SQL_REQUISICAO_GLOSADA`,
  `STATUS_ENVIADOS_PADRAO`, `STATUS_LOTE_CANCELADO`, `TIPOS_TAREFA_RECEBIDO_FATURAMENTO`,
  `SETOR_GLOSA_FATURAMENTO`).
  Sem ele os módulos novos importariam do `bdLab.ts`, que os reexporta (import circular).
  As issues 19 e 20 importam daqui também.
- `bdLab.ts` caiu de 4432 para 3635 linhas; importa de `sql.ts` e reexporta tudo o que era
  público, inclusive `MAX_BUSCA` e `STATUS_ENVIADOS_PADRAO`. Nenhum importador mudou.
- `STATUS_ENVIADOS_PADRAO` nasceu em `comparativos.ts`, mas quem o usa no MySQL são os "Lotes
  enviados no mês" (fica no `bdLab.ts` até a 20); foi para `sql.ts` depois da revisão, para os
  lotes não dependerem dos comparativos.
- Para a 21 revisar (julgamento da revisão, não bloqueia): `sql.ts` junta assuntos diferentes e
  tem constantes de domínio, não só SQL; `SQL_JOIN_LOTE_RECURSO`/`SQL_REQUISICAO_GLOSADA` podem
  morar com o assunto de glosas quando a 20 o criar; e o status do lote ficou em três lugares
  (`STLOT_LABELS` no `bdLab.ts`, `STATUS_LOTE_CANCELADO`/`STATUS_ENVIADOS_PADRAO` no `sql.ts`,
  `STATUS_LOTE_NAO_FATURADO` em `regrasCobranca.ts`).
- Ficaram no `bdLab.ts`: "Lotes enviados no mês" (Calendário de envios; vai com os lotes na 20)
  e o "Total das requisições" do Dashboard (vai com o Contas a Receber na 19).
- Movido por faixa de linhas com script; conferido que toda linha não vazia do original aparece
  nos arquivos novos. As únicas diferenças: imports, reexports, cabeçalhos, `export` nos
  fragmentos de `sql.ts` e um comentário que dizia "SQL_PARTICULARES_PENDENTES_WHERE acima"
  (nome que nem existia) agora aponta `SQL_PARTICULARES_BASE_WHERE (Pendências → Particulares)`.
  Nenhum SQL mudou.

**Verificação:**
- `tsc` com tsconfig temporário que inclui `api/`: mesma contagem de erros por arquivo que o
  HEAD (comparado numa worktree; os 5 antigos de `bdLab.ts`). `tsc -p tsconfig.app.json`: os 25
  antigos.
- `eslint` em `bdLab.ts` e `bdLab/`: limpo.
- `npm test`: 328 arquivos, 3881 testes passando, sem alteração em teste.
- `npm run dev` contra o banco de teste, logado como administrador (link mágico), chamadas `/api`
  em 200 e log do dev sem erro:
  - Contas a Receber: Dashboard (Total das requisições R$ 4.073.644,18, 13.085 requisições),
    Envios (dez/2026, status 2 e 3) e Comparativos de nov/2026 (funil, ranking, glosa por mês,
    SLA, conversão, volume de envio).
  - Meta sugerida de dez/2026: Elegíveis de set, out e nov (R$ 1.108.581,49 / 1.168.696,82 /
    1.060.173,24), dados até 10/12.
  - Indicadores de nov/2026: total faturado R$ 1.232.142,54, 4.017 requisições.
  - Pontuação de nov/2026: guias sem lote (19 de 25 convênios), tarefas pendentes (87 e 388),
    zero glosa (7 de 20) e a busca de usuários do apLIS.
  - Faturas, Glosas e Recursos (dashboard, pendências, aging), Calendário de envios
    (19 atrasados) e Situação das guias.
