## Context

Hoje a passagem da guia física da Admissão/Atendimento para o Faturamento é registrada com tarefas abertas à mão no apLIS (34, 37/44, 43, 32). A issue `.scratch/faturamento-comparativos/issues/08-bipagem-protocolo-futuro.md` recusou um protocolo bipado no Flow porque "duplicaria" essas tarefas; este módulo inverte a premissa: as tarefas de rotina deixam de existir e o Flow vira o registro.

Fatos levantados no grilling (2026-12-03/04):
- **Marco da admissão**: `requisicaohistorico.CodEvento = 1` "Admissão", com `DtaEvento` e `IdUsuario` exatos, no backup MySQL `bdlab` (carga noturna, ~02h BRT; ~1 dia de atraso). Setor do usuário não serve de filtro (16% das admissões são feitas fora do setor 2). 17/3.778 requisições de novembro tiveram dois eventos 1. Pedidos externos/portal (~6–8/dia) nunca recebem o evento 1 (sequência `2 > 1026 > 20 …`).
- **Volume**: ~200 admissões/dia útil, ~190 elegíveis; pico 9–11h e 14–16h.
- **Fonte pagadora**: `requisicao.IdFontePagadora → fatinstituicao`; PARTICULAR 1102, AMHP-DF 1025, NEXUS 1290, Medigest 1123, ANGELO BOZA 1387, MATER CLINICA 1014; convênios com `Segmento = 11` (inferência).
- **Sistema de Admissão**: projeto próprio em produção (versão atual difere das cópias locais analisadas), banco Supabase/Postgres; admite via `admissaoSalvar` na API do apLIS e é a fonte pretendida para 100% das admissões.
- **Leitura ao vivo pelo apLIS**: não há chamada comprovada que liste admissões com o usuário. O log de alterações (`recursos/logalteracao?f=pesquisar`) não mostrou evento de admissão; `admissao-ajax?f=salvar` não leva evento nem usuário. `admissao-ajax?f=dadosRequisicao` dá a ficha de uma requisição (fonte, convênio, paciente) ao vivo.
- **Tarefas** (HAR `Tarefas.har`): `POST /areas/tarefas/tarefas-ajax.php?f=salvar` com `cmd=nova, CodRequisicao, DtaLimite (dd/mm/aaaa), Prioridade=1, CodSetor | IdDestinatario, CodTarefaTipo, MsgTarefa, …` → `{sucesso, msg, codTarefa}`; `f=finalizar` com `CodTarefa[]` + `ObsConclusao`. Remetente = usuário da sessão. Tipos: 43 "Guia Devolvida", 32 "Guia Não recebida no Faturamento". Setor 37 "Protocolo/Recebimento de Requisições Autorizadas". Conta 236 "Automação Faturamento".
- **Infra**: plano Vercel Hobby com 11/12 funções; dispatcher `api/faturamento/[action].ts` aceita ações novas sem custo de função; cron diário por entrada (`cronAutorizado`); `SessaoAplisSite` (login AES, `post(caminho, funcao, form)`); padrão de auditoria de gravação no apLIS em `aplis_usuario_criacao` (PENDENTE/CRIADO/RECUSADO_SITE/INCERTO/NAO_ENVIADO).
- **Permissões**: só por cargo (`custom_roles.permissions`, `current_user_has_permission`); não há vínculo entre usuário do Flow e login do apLIS.

## Goals / Non-Goals

**Goals:**
- Fila de guias formada sem trabalho manual de quem admite.
- Conferência do Faturamento por bipagem, rápida para ~190 guias/dia.
- Exceções (Devolvido / Não recebido) viram tarefa no apLIS automaticamente, concluída quando a guia volta.
- Rastreabilidade completa (histórico imutável), mantida indefinidamente, consultável por mês e exportável.

**Non-Goals:**
- Gravar qualquer coisa no banco do sistema de Admissão.
- Leitura do log de alterações do apLIS.
- Adaptar SLA (`listarMarcosSla`), Pendências (`QtdTarefas`) e pontuação, que hoje leem as tarefas 34/37/44 — change separada.
- Relatórios de produtividade por colaborador/motivo (o histórico permite fazer depois).
- Anexos/documentos digitalizados, impressão de protocolo, fechamento mensal congelado.
- Lista fechada de motivos (motivo é texto livre com sugestões).

## Decisions

### D1. Dados: três tabelas principais + configuração (prefixo `guia_`)
- `guias` — uma linha por requisição: `id`, `cod_requisicao char(13) UNIQUE`, `id_requisicao_aplis`, `paciente_nome`, `id_fonte_pagadora`, `fonte_pagadora_nome`, `id_convenio`, `convenio_nome`, `admitida_em timestamptz`, `admitida_por_login`, `admitida_por_nome`, `origem` (`admissao` | `pedido_externo` | `bipagem`), `status` (`aguardando` | `recebido` | `nao_recebido` | `devolvido`), `motivo`, `conferida_em`, `conferida_por uuid`, `conferida_por_nome`, `tarefa_cod_aplis`, `tarefa_situacao` (`nenhuma` | `pendente` | `criada` | `falhou` | `incerta` | `concluida`), `created_at`, `updated_at`.
- `guia_eventos` — histórico imutável: `guia_id`, `tipo` (`entrada` | `readmissao` | `status` | `tarefa_criada` | `tarefa_falhou` | `tarefa_concluida` | …), `status_anterior`, `status_novo`, `motivo`, `usuario_id`, `usuario_nome`, `dados jsonb`, `criado_em`. Sem UPDATE/DELETE (padrão `glosa_recurso_historico`).
- `guia_tarefas_aplis` — auditoria de cada tentativa de gravação no apLIS, no modelo de `aplis_usuario_criacao`: `guia_id`, `acao` (`criar` | `finalizar`), `tipo_tarefa` (43|32), `estado` (`PENDENTE` | `CRIADO` | `RECUSADO_SITE` | `NAO_ENVIADO` | `INCERTO`), `cod_tarefa`, `mensagem`, `erro`, `usuario_id`, timestamps; coluna `evento_id` (o evento de status que pediu a tarefa) e índices únicos parciais `(evento_id) WHERE acao='criar' AND estado IN ('PENDENTE','CRIADO','INCERTO')` e `(cod_tarefa) WHERE acao='finalizar' AND estado IN (…)` — são as travas contra duplicidade. A trava é por evento, não por guia: uma guia devolvida, recebida e devolvida de novo ganha uma tarefa nova no segundo ciclo, e o duplo clique não passa porque o segundo pedido recebe 409 da RPC antes de existir um segundo evento.
- `guia_fontes_excluidas` (`id_fonte_pagadora`, `nome`) — toda fonte entra, menos estas (decisão de 07/12/2026; substituiu a lista de elegíveis, que deixaria de fora fontes novas) — e `guia_motivos_sugeridos` (`texto`, `ordem`, `ativo`), editáveis com `canGerenciarGuias`.
- `guia_importacoes` — log das execuções (início, fim, intervalo coberto, quantidades, erro) e marca d'água da última importação bem-sucedida.

Alternativa considerada: protocolo/lote como entidade (Admissão monta malote). Descartada no grilling: o protótipo e o processo real não têm lote; o rastreio é por requisição.

### D2. Escrita só por RPC `SECURITY DEFINER`; leitura por RLS
RLS de SELECT em `guias`/`guia_eventos` para `canConferirGuias OR canViewSituacaoGuias`. Mudança de status pela RPC `guia_marcar_status(p_usuario_id, p_guia_id, p_status_esperado, p_status_novo, p_motivo)`: os handlers usam o cliente service role (onde `auth.uid()` é nulo), então o usuário vai por parâmetro, a RPC confere `user_has_permission(p_usuario_id, 'canConferirGuias')` e o `EXECUTE` é revogado de `PUBLIC`/`anon`/`authenticated` (só `service_role` chama); confere `SELECT … FOR UPDATE`, compara com o status esperado (diverge → `ERRCODE 'PT409'`), valida a transição (motivo obrigatório para `nao_recebido`/`devolvido`; `nao_recebido`/`devolvido` com tarefa criada não volta a `aguardando`), grava conferência e evento. Versão em lote `guia_marcar_recebidas(p_usuario_id, p_ids uuid[])`. Com tarefa `criada`/`pendente`/`incerta`, a guia só pode ir para `recebido`. Padrão de `20261119120000_epi_relatorio_fechamento.sql`.
Por quê: a regra de transição fica num lugar só e o conflito entre dois conferentes vira 409 tratável na tela.

### D3. Ingestão: banco do sistema de Admissão (somente leitura) + reconciliação pelo backup do apLIS
**Fonte principal — banco da Admissão.** O sistema de Admissão (projeto de produção atual, Supabase/Postgres) chama `admissaoSalvar` na API de integração do apLIS (login `api.lab` no log de alterações; ~23% das admissões de 04/12, com meta de chegar a 100%). O Flow lê esse banco por uma conexão Postgres **somente leitura** pelo transaction pooler (Supavisor, porta 6543), com a biblioteca `pg` (dependência nova), sem prepared statements (exigência do modo transaction), `max: 1` por invocação. Credencial dedicada: um role com `SELECT` apenas na tabela/view de admissões (nada mais), envs `ADMISSAO_DB_URL` (ou HOST/PORT/USER/PASSWORD/NAME). O Flow nunca grava nesse banco.
Leitura incremental por marca d'água (`created_at`/`id` da admissão, guardada em `guia_importacoes`), com sobreposição de alguns minutos; upsert idempotente por `cod_requisicao`. Disparo: (1) ação `guias-sincronizar` chamada pelas telas ao abrir/atualizar, com trava no servidor de no máximo 1 leitura a cada 5 min (linha em `guia_importacoes` com `FOR UPDATE SKIP LOCKED` / timestamp da última execução); (2) cron diário (Vercel Hobby só permite um disparo por dia por entrada).
**Contrato de leitura (definido).** No banco da Admissão, a requisição admitida fica em `public.requisicao`: `cod_requisicao`, `salva_em`/`salvo_por` (→ `perfil.nome_completo`, `credencial_aplis.usuario` = login apLIS), `paciente_nome`, `convenio_id_aplis`/`convenio_nome`. A fonte pagadora só existe em `dados_consolidados` (jsonb): `admitido.form.idFontePagadora`/`fontePagadora` e `enviado_aplis.idFontePagadora` (inteiros confiáveis; `form.idFontePagadora` pode vir vazio). A presença de `admitido` marca que a admissão foi gravada no apLIS, e `admitido.em` é a data/hora. Para o Flow não depender do JSON interno, cria-se no banco da Admissão a view `flowlab.guias_admitidas` (schema próprio, fora do `public` exposto pela API REST do Supabase), com `security_invoker = false` e `SELECT` concedido só ao role `flowlab_leitura` (`default_transaction_read_only`, `statement_timeout 15s`). `credencial_aplis.senha`, CPF, contato e o JSON bruto nunca saem da view. A leitura incremental usa `salva_em` como marca d'água (com margem de sobreposição de 10 min; dedupe pelo `cod_requisicao` no Flow) e índice parcial em `requisicao(salva_em)`. A elegibilidade por fonte é aplicada no Flow (`guia_fontes_elegiveis`), não na view.
**Rede de segurança — backup `bdlab` do apLIS.** Cron às 09:00 UTC (06h BRT): primeiro evento 1 por requisição desde a última reconciliação (sobreposição de 2 dias), inserindo apenas o que ainda não está na fila (`origem = 'aplis'`), e pedidos externos/portal pelo primeiro evento 20 "Triagem de Amostra - Recebida" (`origem = 'pedido_externo'`; confirmado no backup em 07/12: requisições sem evento 1 seguem `2 > 1026 > 20`). Cobre admissões feitas direto na tela do apLIS durante a transição.
Ambas as fontes passam pela mesma função de gravação (`api/_lib/guias/registrarAdmissoes.ts`): filtro por `guia_fontes_excluidas` (`entraNaFila`: tem fonte e ela não está excluída), `ON CONFLICT (cod_requisicao)` sem mexer no status, evento `entrada`/`readmissao`, complemento de campos de admissão nulos (guias criadas pela bipagem).
Alternativas: (a) log de alterações do apLIS ao vivo (`logalteracao?f=pesquisar` filtrado por "admissão", linha `Alteração Status AUTOMÁTICA - De: Admissão…`) — viável e barato, mas lê texto de tela, depende do login no site e registra `api.lab` como autor das admissões do sistema; descartado em favor do banco da Admissão; (b) o sistema de Admissão chamar uma API do Flow — rejeitado pelo usuário em favor da leitura direta.
Também disponível como ação manual (`guias-importar`, `canGerenciarGuias`) para reprocessar um intervalo de qualquer das fontes.

### D4. Bipagem com inclusão ao vivo
Ação `guias-bipar` (`canConferirGuias`): se a guia existe → RPC `guia_marcar_status(…, 'recebido')`. Se não existe → `SessaoAplisSite` + `admissao-ajax?f=dadosRequisicao` (`codBarra`) → se `IdFontePagadora` elegível, cria a guia com `origem = 'bipagem'` e status `recebido`; data/quem admitiu ficam nulos e são completados pela importação seguinte (que nesse caso faz UPDATE dos campos de admissão em vez de DO NOTHING). Pequeno cache de sessão por invocação para não logar a cada bipe em sequência.

### D5. Tarefas no apLIS: gravação auditada, síncrona na confirmação
Na confirmação de Devolvido/Não recebido, o front chama `guias-marcar` → servidor executa a RPC de status (commit) e em seguida `criarTarefaGuia()`:
1. reserva linha `PENDENTE` em `guia_tarefas_aplis` (o índice único impede a segunda);
2. `SessaoAplisSite.com(conta Automação Faturamento)` → `listarTipo` com `CodSetor=37` para confirmar que o tipo é permitido → `tarefas-ajax?f=salvar` com `cmd=nova, CodRequisicao, DtaLimite=hoje, Prioridade=1, CodSetor=37, CodTarefaTipo=43|32, MsgTarefa=<mensagem>`;
3. marca `CRIADO` + `cod_tarefa` (string), ou `RECUSADO_SITE`/`NAO_ENVIADO`/`INCERTO` (resposta perdida após o envio → não repete).
Status da guia nunca é revertido por falha de tarefa; `tarefa_situacao` reflete o desfecho. "Tentar de novo" (`guias-tarefa-retentar`) só é liberado em `RECUSADO_SITE`/`NAO_ENVIADO`; `INCERTO` exige confirmação explícita do usuário de que conferiu no apLIS.
Na passagem para Recebido de uma guia com tarefa `CRIADO`, `finalizarTarefaGuia()` chama `tarefas-ajax?f=finalizar` (`CodTarefa[]`, `ObsConclusao`), com a mesma auditoria (`acao = 'finalizar'`); falha não bloqueia o recebimento e fica visível para nova tentativa.
Credenciais: `APLIS_AUTOMACAO_FAT_USUARIO`/`APLIS_AUTOMACAO_FAT_SENHA` (novas envs); `SessaoAplisSite` passa a aceitar credenciais por parâmetro. Respeita a trava de 10 min após login recusado.
Alternativa: fila assíncrona (cron) para criar tarefas. Rejeitada: o volume é baixo e o retorno imediato ("tarefa criada / não criada") é o que a tela precisa mostrar.

### D6. "Só as que eu admiti": vínculo usuário Flow ↔ login apLIS
Nova coluna `user_profiles.login_aplis text` (nullable), gravada em `createUser` quando a criação do usuário no apLIS dá `criado` (é ali que o id da conta do Flow e o login do apLIS existem juntos; `aplis_usuario_criacao.user_id` é quem cadastrou, não o dono, por isso não há preenchimento retroativo) e editável na gestão de usuários pela RPC `definir_login_aplis` (`canManageUsers`). Leitura por `GRANT SELECT (login_aplis)` a `authenticated`, no padrão de privilégio por coluna de 20261203100000. O filtro compara `guias.admitida_por_login` com esse campo; sem vínculo, o filtro fica oculto.
Alternativa: comparar por nome. Rejeitada — homônimos e grafias divergentes.

### D7. Front: módulo `src/modules/guias/`
`components/RecebimentoGuiasPage.tsx` (Faturamento), `components/SituacaoGuiasPage.tsx` (consulta), componentes compartilhados (tabela, abas com contadores, seletor de período/mês, badge de status, exportar), `hooks/` com `useState/useEffect` + chamadas autenticadas (padrão do Faturamento), `utils/` puras com testes (filtros sem acento, regra "pendentes sempre visíveis", montagem da mensagem da tarefa, validação de 13 dígitos). Leitura via Supabase com RLS; escritas via `/api/faturamento/guias-*`. Atualização da lista a cada 60 s e após cada ação. Rotas: `/faturamento/recebimento-guias` (`canConferirGuias`) e `/situacao-guias` (`canViewSituacaoGuias`). Sidebar: subitem em Faturamento com badge "aguardando" e item em Operações com badge "precisam de atenção".

### D8. Exportação no navegador
`xlsx` (já no projeto) para Excel (planilha "Guias" + "Histórico") e CSV (UTF-8 com BOM, `;`); `jspdf` + `jspdf-autotable` (já no projeto) para PDF em paisagem com cabeçalho dos filtros aplicados. Sem endpoint novo.

### D9. Permissões
`canConferirGuias`, `canViewSituacaoGuias`, `canGerenciarGuias` em `ALL_PERMISSION_KEYS` (grupo "Situação de Guias"); migration concede ao Administrador. Handlers validam a chave correspondente (padrão `autorizarFaturamento`).

## Risks / Trade-offs

- [Guia física chega antes da leitura] → leitura a cada 5 min + inclusão ao vivo na bipagem (D4).
- [Esquema do banco da Admissão muda sem aviso] → leitura só de uma view/tabela de contrato; falha de leitura registrada e visível; reconciliação pelo backup cobre lacunas.
- [Credencial do banco da Admissão com privilégio demais] → role dedicado só com SELECT na view; nunca a service role key.
- [Credencial do apLIS recusada hoje] → bipagem de guia fora da fila e tarefas dependem do site; com o site indisponível a conferência continua funcionando para guias já na fila e as tarefas ficam "não criada" com "Copiar texto".
- [Conta "Automação Faturamento" sem permissão no módulo Tarefas ou tipo 43/32 não permitido para o destino (setor ou usuário)] → `listarTipo` antes do `salvar`; falha vira `RECUSADO_SITE` com mensagem clara; validação manual antes do go-live.
- [Tarefa duplicada no apLIS por reenvio] → reserva PENDENTE com índice único; INCERTO não repete automaticamente.
- [Fonte/convênio trocados no apLIS depois da admissão] → importação da janela de sobreposição atualiza fonte/convênio de guias ainda `aguardando`; se a fonte deixar de ser elegível, a guia permanece (não some do histórico) — aceitável.
- [Encoding Latin-1 nas respostas do site] → reutilizar o tratamento já existente em `SessaoAplisSite`; testar acentos na mensagem da tarefa.
- [Indicadores que leem tarefas 34/37/44 perdem marcos novos] → change separada; registrar na issue 13 e na 08.
- [Fonte que não deveria gerar guia entra na fila] → a regra é "todas menos as excluídas" (decidida pelo Faturamento em 07/12); a lista de excluídas é editável na configuração. Fontes de rascunho como 1366 "AGUARDANDO DOCUMENTAÇÃO" entram também.

## Migration Plan

1. Migration: tabelas, RLS, RPCs, permissões, `user_profiles.login_aplis`, carga inicial de fontes elegíveis e motivos sugeridos.
2. Criar no Supabase da Admissão o role somente leitura (e a view, se necessária); configurar `ADMISSAO_DB_URL` e envs `APLIS_AUTOMACAO_FAT_*` e corrigir `APLIS_USUARIO`/`APLIS_SENHA` na Vercel.
3. Deploy com o cron; rodar `guias-importar` manual para os últimos 7 dias (carga inicial).
4. Validar em produção com uma requisição de teste: devolver → conferir a tarefa 43 no apLIS → bipar → conferir conclusão.
5. Comunicar a data de corte: a partir dela, Admissão e Faturamento param de abrir 34/37/44/43/32 à mão.
Rollback: remover itens de menu e o cron; as tabelas ficam (dados preservados). Tarefas já criadas no apLIS permanecem.

## Open Questions

- Confirmar que `requisicao.salva_em` é gravado no mesmo momento de `dados_consolidados.admitido.em` (marca d'água) e se requisições admitidas podem ter `salva_em` nulo.
- Criação do role somente leitura e da URL do pooler no Supabase da Admissão.
- Prazo (`DtaLimite`) e prioridade da tarefa no apLIS: assumido hoje e prioridade "Média" (1); confirmar com a Admissão.
- ~~Lista inicial de fontes elegíveis~~ — resolvido em 07/12: entram todas, menos NEXUS, Medigest, ANGELO BOZA e MATER CLINICA.
