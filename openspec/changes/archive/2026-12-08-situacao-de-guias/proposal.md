## Why

O controle de envio e recebimento de guias físicas entre Admissão/Atendimento e Faturamento é feito hoje com tarefas abertas à mão no apLIS (34 "Envio de autorização", 37/44 "Recebido no Faturamento", 43 "Guia Devolvida", 32 "Guia Não recebida no Faturamento"). Isso gera um volume excessivo de tarefas operacionais (~190 requisições elegíveis por dia útil), distorce os indicadores de produtividade dos colaboradores e não dá rastreabilidade de onde cada guia está. O módulo "Situação de Guias" centraliza esse controle no FlowLab: a fila se forma sozinha a partir das admissões do apLIS, o Faturamento confere bipando, e só as exceções (devolução e não recebimento) viram tarefa no apLIS — criada automaticamente.

## What Changes

- Nova tabela no FlowLab com **uma guia por requisição** do apLIS (nº de 13 dígitos, paciente, fonte pagadora, convênio, data/hora da admissão, quem admitiu) e histórico de eventos de status, mantidos para sempre.
- **Ingestão a partir do banco do sistema de Admissão** (Supabase/Postgres, projeto de produção atual): conexão **somente leitura** pelo transaction pooler, incremental, disparada pela abertura das telas (no máximo a cada 5 min) e por um cron diário. Toda requisição admitida pelo sistema entra; a elegibilidade por fonte pagadora é aplicada no Flow (convênios, AMHP-DF e PARTICULAR; excluídas as fontes NEXUS, Medigest, ANGELO BOZA e MATER CLINICA), com lista configurável.
- **Rede de segurança pelo backup MySQL do apLIS** (`bdlab`), noturna: primeiro evento 1 "Admissão" em `requisicaohistorico` — cobre admissões feitas direto na tela do apLIS durante a transição e pedidos externos/portal (primeiro recebimento na triagem).
- Nada é gravado no banco da Admissão: recebimento, devolução, não recebimento, tarefas e histórico ficam em tabelas novas do FlowLab.
- **Inclusão ao vivo na bipagem**: requisição bipada que ainda não está na fila (admitida hoje) é buscada no apLIS e incluída na hora.
- Nova tela **"Recebimento de guias"** (submenu de Faturamento), conforme protótipo `.design-sync/ProtocoloGuias_Fat.html`: bipagem por código de barras, marcação individual e em lote de Recebido / Não recebido / Devolvido, motivo obrigatório para os dois últimos.
- Nova tela **"Situação das guias"** (Operações), só consulta, para Admissão e Atendimento: KPIs, painel "Precisam de atenção", filtro "Só as que eu admiti".
- **Tarefa automática no apLIS** ao confirmar Devolvido (tipo 43) ou Não recebido (tipo 32), destinada por padrão a quem admitiu a requisição (ou, por escolha, ao setor Admissão, ao Atendimento ou a outra pessoa; o setor 37 "Protocolo" foi descontinuado em 08/12/2026), remetente "Automação Faturamento"; **conclusão automática** da tarefa quando a guia é bipada como Recebido. Toda tentativa de gravação no apLIS é auditada; em falha, "Tentar de novo" e "Copiar texto".
- **Exportação** em Excel, PDF e CSV das guias filtradas.
- Novas chaves de permissão: `canConferirGuias`, `canViewSituacaoGuias`, `canGerenciarGuias`.
- Fora do código: as equipes param de abrir à mão as tarefas 34, 37/44, 43 e 32. A issue `.scratch/faturamento-comparativos/issues/08-bipagem-protocolo-futuro.md` (wontfix) passa a apontar para este módulo.

## Capabilities

### New Capabilities
- `situacao-guias-fila`: formação da fila de guias — elegibilidade por fonte pagadora, ingestão do banco da Admissão (somente leitura), reconciliação noturna pelo backup do apLIS, inclusão ao vivo na bipagem, idempotência por requisição, histórico de eventos.
- `situacao-guias-conferencia`: tela "Recebimento de guias" do Faturamento — bipagem, marcação individual/em lote, motivos, desfazer, filtros e período.
- `situacao-guias-consulta`: tela "Situação das guias" para Admissão/Atendimento — KPIs, painel "Precisam de atenção", lista, filtro "Só as que eu admiti", seletor de mês.
- `situacao-guias-tarefas-aplis`: criação automática das tarefas 43/32 no apLIS na confirmação, conclusão automática ao receber, auditoria de cada gravação, retry e texto copiável.
- `situacao-guias-exportacao`: exportação das guias filtradas em Excel, PDF e CSV, com histórico de status.

### Modified Capabilities
<!-- nenhuma: não há specs existentes afetadas em openspec/specs/ -->

## Impact

- **Banco (Supabase)**: novas tabelas (guias, eventos, fontes elegíveis, motivos sugeridos, auditoria de tarefas apLIS), RLS por permissão, RPCs `SECURITY DEFINER` para transições de status; migration concedendo as novas chaves ao Administrador.
- **API (Vercel)**: novas ações no dispatcher existente `api/faturamento/[action].ts` (sem consumir o último slot de função) + cron em `vercel.json`; espelho em `vite.config.ts`.
- **Banco do sistema de Admissão**: nova conexão Postgres somente leitura (usuário com SELECT apenas na tabela/view de admissões) via transaction pooler; nova dependência `pg` no Flow; novas envs de conexão.
- **apLIS**: leitura do backup `bdlab` (já usado), leitura ao vivo de `admissao-ajax?f=dadosRequisicao`, **gravação** via `tarefas-ajax?f=salvar` e `f=finalizar` usando `SessaoAplisSite` — primeira gravação de tarefa feita pelo Flow.
- **Credenciais**: nova credencial do usuário apLIS "Automação Faturamento" (id 236) com permissão no módulo Tarefas; a credencial atual `APLIS_USUARIO`/`APLIS_SENHA` está sendo recusada e precisa ser corrigida para a leitura ao vivo.
- **Front**: novo módulo `src/modules/guias/`, rotas em `src/App.tsx`, itens na sidebar `src/components/Layout.tsx` com badges, catálogo `src/utils/permissions.ts`.
- **Processo**: SLA (`listarMarcosSla`), Pendências (`QtdTarefas`) e pontuação que leem as tarefas 34/37/44 deixarão de receber novos marcos — adaptação fica para change separada.
