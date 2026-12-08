## 1. Investigações e pré-requisitos

- [x] 1.0 Levantar o esquema do projeto atual da Admissão e definir o contrato de leitura (view `flowlab.guias_admitidas` sobre `requisicao` + `perfil` + `credencial_aplis.usuario`, fonte pagadora de `dados_consolidados.admitido`/`enviado_aplis`)
- [x] 1.0.1 Rodar no Supabase da Admissão o SQL do contrato (schema `flowlab`, view, índice, role `flowlab_leitura`) e obter a URL do transaction pooler
- [x] 1.1 Confirmar no backup `bdlab` o código do evento de recebimento na triagem usado como marco dos pedidos externos/portal (sem evento 1) e documentar em `design.md` — evento 20 "Triagem de Amostra - Recebida" (07/12)
- [x] 1.2 Definir quais fontes entram — decidido em 07/12: todas, menos NEXUS 1290, Medigest 1123, ANGELO BOZA 1387 e MATER CLINICA 1014 (`guia_fontes_excluidas`, migration `20261207190000_guia_fontes_excluidas.sql`)
- [x] 1.3 Corrigir `APLIS_USUARIO`/`APLIS_SENHA` (credencial recusada) e obter a credencial da conta "Automação Faturamento" (236) com permissão no módulo Tarefas
- [x] 1.4 Confirmar que `listarTipo` com `CodSetor=37` retorna os tipos 43 e 32 para a conta de automação (leitura, sem gravar) — confirmado; destino depois mudou para quem admitiu/Admissão/Atendimento, também conferidos (10.x)

## 2. Banco de dados (migration `guia_situacao`)

- [x] 2.1 Criar tabelas `guias`, `guia_eventos`, `guia_tarefas_aplis`, `guia_importacoes`, `guia_fontes_excluidas` (era `guia_fontes_elegiveis`), `guia_motivos_sugeridos` com CHECKs, UNIQUE em `cod_requisicao` e índice único parcial anti-duplicidade em `guia_tarefas_aplis`
- [x] 2.2 RLS: SELECT para `canConferirGuias OR canViewSituacaoGuias`; config editável só com `canGerenciarGuias`; `guia_eventos` sem UPDATE/DELETE
- [x] 2.3 RPC `guia_marcar_status` (FOR UPDATE, status esperado → PT409, motivo obrigatório, bloqueio de volta a `aguardando` com tarefa criada, grava conferência + evento) e `guia_marcar_recebidas` (lote)
- [x] 2.4 Coluna `user_profiles.login_aplis` + gravação no `createUser` quando o usuário do apLIS é criado (sem preenchimento retroativo: `aplis_usuario_criacao.user_id` é quem cadastrou) + RPC `definir_login_aplis`
- [x] 2.5 Concessão de `canConferirGuias`, `canViewSituacaoGuias`, `canGerenciarGuias` ao Administrador; carga de fontes elegíveis (1.2) e motivos sugeridos
- [x] 2.6 Trigger de `updated_at` em `guias`

## 3. Ingestão (backend)

- [x] 3.1 `api/_lib/guias/registrarAdmissoes.ts`: filtro de fontes elegíveis, upsert idempotente por `cod_requisicao` sem alterar status, eventos `entrada`/`readmissao`, complemento de campos nulos de guias criadas pela bipagem — com testes
- [x] 3.2 Adicionar dependência `pg`; `api/_lib/guias/bancoAdmissao.ts`: conexão somente leitura pelo transaction pooler (sem prepared statements, `max: 1`), leitura incremental por marca d'água — com testes do mapeamento de colunas
- [x] 3.3 `api/_lib/guias/backupAplis.ts`: SQL do primeiro evento 1 por requisição (sobreposição de 2 dias) + marco de pedido externo, inserindo só o que falta (`origem='aplis'`/`'pedido_externo'`) — com testes
- [x] 3.4 Handler `guias-sincronizar` (trava de 1 leitura a cada 5 min no servidor), `guias-importar-cron` (banco da Admissão + reconciliação do backup, `cronAutorizado`) e `guias-importar` manual (`canGerenciarGuias`), com log em `guia_importacoes`
- [x] 3.5 Entrada do cron em `vercel.json` (09:00 UTC), envs `ADMISSAO_DB_*` em `.env.example` e ações no espelho `faturamentoApiPlugin` de `vite.config.ts`

## 4. Integração de tarefas no apLIS

- [x] 4.1 `SessaoAplisSite` aceita credenciais por parâmetro; envs `APLIS_AUTOMACAO_FAT_USUARIO`/`APLIS_AUTOMACAO_FAT_SENHA` em `.env.example`
- [x] 4.2 `api/_lib/guias/tarefasAplis.ts`: montagem da mensagem da tarefa (testada), `criarTarefaGuia` (reserva PENDENTE → `listarTipo` → `salvar` → CRIADO/RECUSADO_SITE/NAO_ENVIADO/INCERTO) e `finalizarTarefaGuia` (`finalizar` + auditoria) — com testes simulando respostas do site
- [x] 4.3 Atualização de `guias.tarefa_situacao`/`tarefa_cod_aplis` e eventos `tarefa_*` em cada desfecho

## 5. API de conferência

- [x] 5.1 Handler `guias-marcar` (`canConferirGuias`): chama a RPC; para `devolvido`/`nao_recebido` cria a tarefa; para `recebido` com tarefa criada, finaliza; 409 em conflito
- [x] 5.2 Handler `guias-marcar-recebidas` (lote) com finalização das tarefas abertas
- [x] 5.3 Handler `guias-bipar`: valida 13 dígitos; guia existente → recebido; ausente → `dadosRequisicao` ao vivo, checa elegibilidade, cria com `origem='bipagem'` como recebido; mensagens do protótipo
- [x] 5.4 Handler `guias-tarefa-retentar` (só RECUSADO_SITE/NAO_ENVIADO; INCERTO exige confirmação explícita)
- [x] 5.5 Registrar as ações no dispatcher e no espelho do Vite; testes de autorização dos handlers

## 6. Front: módulo `src/modules/guias/`

- [x] 6.1 Tipos, `utils/` puras com testes (busca sem acento, 13 dígitos, regra pendentes-sempre-visíveis, filtro de período/mês, contadores por aba, texto da tarefa para "Copiar texto")
- [x] 6.2 Hooks de leitura (Supabase + RLS, refresh 60 s, chamada a `guias-sincronizar` ao abrir/atualizar) e de ações (`/api/faturamento/guias-*`)
- [x] 6.3 Componentes compartilhados: abas com contador, badge de status, seletor de período/mês, tabela, barra de exportação
- [x] 6.4 `RecebimentoGuiasPage`: bipagem, avisos `aria-live`, seleção em lote, controle segmentado de status, campo de motivo com sugestões e confirmação, desfazer, situação da tarefa ("não criada" + "Tentar de novo" + "Copiar texto"), paginação
- [x] 6.5 `SituacaoGuiasPage`: KPIs, painel "Precisam de atenção", lista só consulta, "Só as que eu admiti" (oculto sem `login_aplis`)
- [x] 6.6 Tela de configuração (fontes elegíveis e motivos sugeridos) para `canGerenciarGuias`
- [x] 6.7 Campo `login_aplis` na gestão de usuários

## 7. Navegação e permissões

- [x] 7.1 Chaves em `ALL_PERMISSION_KEYS` (`src/utils/permissions.ts`), grupo "Situação de Guias"
- [x] 7.2 Rotas em `src/App.tsx` (`/faturamento/recebimento-guias`, `/situacao-guias`) com `ProtectedRoute`
- [x] 7.3 Sidebar em `src/components/Layout.tsx`: subitem em Faturamento (badge aguardando) e item em Operações (badge precisam de atenção); mapa rota → grupo

## 8. Exportação

- [x] 8.1 Excel (planilhas "Guias" e "Histórico") e CSV (UTF-8 BOM, `;`) com `xlsx`
- [x] 8.2 PDF paisagem com `jspdf-autotable` e cabeçalho dos filtros
- [x] 8.3 Testes dos geradores (colunas e filtro aplicado)

## 10. Destino da tarefa (08/12/2026)

- [x] 10.1 Migration `20261208120000_guia_tarefa_destino.sql`: `guia_tarefas_aplis.destino` (jsonb; NULL = setor 37)
- [x] 10.2 `tarefasAplis`: destino pedido (setor, usuário ou login de quem admitiu → `autocomplete?f=usuario`), gravado no rastro; `guias-marcar` aceita `destino`; "Tentar de novo" repete o último
- [x] 10.2.1 Padrão = quem admitiu (sem login: setor Admissão); setor 37 Protocolo descontinuado como destino
- [x] 10.3 Ação `guias-usuarios-aplis` (busca de pessoa, `canConferirGuias`, só leitura)
- [x] 10.4 `MotivoDialog`: "Enviar tarefa para" (Quem admitiu padrão, Admissão, Atendimento, Outra pessoa)
- [x] 10.5 Testes (`destino.test.ts`, `tarefasAplis.test.ts`)

## 9. Documentação e go-live

- [x] 9.1 `CONTEXT.md`: termos **Guia**, **Conferência de guia**, **Fonte excluída** (era Fonte elegível), **Devolução de guia** (com `_Avoid_`)
- [x] 9.2 Atualizar `.scratch/faturamento-comparativos/issues/08-bipagem-protocolo-futuro.md` (substituída por este módulo) e comentar na issue 13 o impacto nos marcos 34/37/44
- [x] 9.3 Carga inicial dos últimos 7 dias via `guias-importar` e validação ponta a ponta com uma requisição de teste (devolver → tarefa 43 no apLIS → bipar → tarefa concluída)
- [ ] 9.4 Comunicar a data de corte para Admissão e Faturamento pararem de abrir as tarefas 34/37/44/43/32 à mão
