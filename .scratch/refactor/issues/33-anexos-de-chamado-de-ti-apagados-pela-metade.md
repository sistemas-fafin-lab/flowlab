# 33: Anexos de chamado de TI apagados pela metade e bucket aberto

**What to build:** apagar um anexo de chamado de TI apaga o arquivo e o registro juntos, só
para quem pode, e avisa quando não deu. Só quem está logado abre os arquivos dos chamados,
e só quem enviou (ou quem gerencia TI, se for decidido assim) apaga um arquivo.

**Blocked by:** None (can start immediately)

**Status:** ready-for-human — testado logado no teste; falta só produção (`20261216170000` e depois `20261217140000`). Fechar o bucket fica para depois.

- [ ] Reproduzir no banco de teste: um gestor de TI apaga, pela aba de anexos, o anexo
      enviado por outra pessoa; reabrir o detalhe.
- [ ] Conferir na **produção**, só leitura: se o bucket `it-attachments` é público e as
      políticas de `storage.objects` para ele.
- [ ] Decidir com o usuário se quem gerencia TI pode apagar anexo de outra pessoa. Se sim,
      política de exclusão em `it_task_attachments` e no bucket para `canManageIT`; se não,
      o botão só aparece para quem enviou. A checagem de "Desenvolvedor" pelo nome do cargo
      sai (desde `20261015180000` as permissões vêm só das chaves do cargo).
- [ ] Tirar a política `it_attachments_delete`, que deixa qualquer logado apagar qualquer
      arquivo do bucket (a `it_attachments_storage_delete`, só na pasta do próprio usuário,
      continua).
- [ ] Decidir se o bucket deixa de ser público. Os anexos usam a URL pública guardada no
      registro e nos comentários (`getPublicUrl`); fechar exige trocar por URL assinada na
      hora de abrir, nos comentários, na aba de anexos e no chat do solicitante. A EVA do
      servidor (`api/_lib/ti-agente/anexos.ts`) também grava URL pública ao copiar as imagens
      que chegam pelo WhatsApp.
- [ ] Apagar o registro primeiro e o arquivo depois, conferindo as linhas apagadas.

## Achado (09/Dez/2026)

Na pesquisa da issue 10, no banco de teste:
- `it_task_attachments` deixa apagar só o próprio registro (`user_id = auth.uid()`). O
  detalhe do chamado mostra o botão de apagar também para quem gerencia TI. Nesse caso o
  arquivo é apagado do bucket, o registro fica (zero linhas, sem erro) e a tela tira o
  anexo da lista. Ao reabrir, o anexo volta com o link quebrado. Deduzido das políticas;
  não reproduzido logado.
- O bucket tem duas políticas de exclusão: `it_attachments_storage_delete` (pasta do
  próprio usuário) e `it_attachments_delete` (só confere o bucket). Como as políticas se
  somam, qualquer usuário logado pode apagar qualquer arquivo de chamado pela API.
- O bucket é público: quem tiver a URL abre o arquivo sem login. A URL leva o id do
  usuário, o id do chamado e um timestamp, então não é fácil de adivinhar, mas vale para
  sempre e pode ser repassada.

## Comments

**16/Dez/2026 — pesquisa na produção (só leitura, `supabase db query --linked`) e no código.**

Produção:
- Bucket `it-attachments` **público** (limite de 50 MB por arquivo), 91 arquivos (maio a
  dezembro/2026): 78 em `<user_id>/` (anexos da conversa e da resolução, `src/lib/itStorage.ts`)
  e 13 em `<user_id>/<task_id>/` (aba de anexos, `src/modules/ti/services/anexos.ts`).
- Regras do bucket iguais às do teste: `it_attachments_delete` deixa **qualquer logado apagar
  qualquer arquivo**; `it_attachments_storage_delete` só a própria pasta; leitura
  (`it_attachments_storage_select`) para qualquer logado, e sem login pela URL pública.
- `it_task_attachments`: 9 registros, todos com o arquivo existente (nenhuma exclusão pela
  metade aconteceu até hoje). Exclusão só do próprio registro.

URLs públicas gravadas (param de abrir se o bucket fechar):
- `it_requests.attachments` (jsonb): 63 chamados.
- `it_task_comments.attachments` (jsonb): 4 comentários.
- `it_task_attachments.file_url`: 9 registros.
- Nenhum texto de comentário tem a URL colada.

Quem gera e quem mostra a URL:
- Gera com `getPublicUrl`: `src/lib/itStorage.ts:18`, `src/modules/ti/services/anexos.ts:50` e,
  no servidor, `api/_lib/ti-agente/anexos.ts:62` (imagens do WhatsApp copiadas para o card).
- Mostra: `ITTaskDrawer.tsx`, `ITAnexos.tsx`, `ITResolucaoModal.tsx`, `ITRequestManagement.tsx`
  (com `domain/comentarios.ts` e `utils/itAnexos.ts`). Gmail, cobrança e rascunho da EVA não
  mandam a URL para fora.

Fechar o bucket, se decidido:
- Guardar o caminho (não a URL) e gerar URL assinada ao abrir. Para os 76 registros antigos, o
  caminho sai da própria URL (`.../object/public/it-attachments/<caminho>`): dá para converter
  na leitura, sem migrar dados, ou com uma migration que troca a URL pelo caminho.
- São 3 pontos que geram e 4 telas que mostram.

O que dá para fazer já, sem decisão sobre o bucket: tirar `it_attachments_delete` e apagar o
registro antes do arquivo conferindo `.select('id')`.

**16/Dez/2026 — decisões e implementação.** Usuário aprovou: (34) a proposta de três passos;
(33) quem tem `canManageIT` apaga anexo de outra pessoa; fechar o bucket fica para depois.
Migration `20261216170000_it_chamados_leitura_e_anexos.sql`; `excluirAnexoChamadoTI` apaga o
registro primeiro conferindo `.select('id')` e o drawer mostra o erro. Ensaiada no teste com
`ROLLBACK` (Solicitante vê só o próprio chamado e nenhum comentário alheio; TI vê os 128 e o
comentário de Novo Colaborador; Solicitante não apaga anexo do TI; TI apaga o do Solicitante)
e aplicada/registrada no teste. **Falta:** produção e o teste logado no `npm run dev`.

**17/Dez/2026 — status atualizado.** Código e migration `20261216170000` prontos (commit `a00e8721`), aplicada no teste. Falta: aplicar em produção e o teste logado no `npm run dev`.

**17/Dez/2026 — pesquisa antes de levar à produção (só leitura, `supabase db query --linked`).**
- A produção está como em 16/Dez: a `20261216170000` não foi aplicada, e as regras de
  `it_requests`, `it_task_comments`, `it_task_attachments` e do bucket são as antigas. A
  `ti_agente_pode` já existe, então a checagem do início da migration passa.
- Os números mudaram pouco: 16 chamados `novo_colaborador`, agora com **22 comentários** (eram
  19). O bucket continua público, com 91 arquivos e 9 registros de anexo, todos com o arquivo
  existente.
- Quem muda: dos 63 usuários ativos, 8 têm `canManageIT` (Desenvolvedor Master 1 e II,
  Administrador e Diretor) e continuam vendo tudo. Os outros 55 passam a ver só os próprios
  chamados. Hoje nenhum cargo tem chave da EVA sem `canManageIT`.
- Os 2 Solicitantes do departamento TI (sem `canManageIT`) aparecem na lista de responsáveis
  (`derivarUsuariosTI` usa `department = 'TI'`), mas não abriram nem são responsáveis por nenhum
  chamado. Perder a leitura de Novo Colaborador não afeta nada que eles usem.
- Telas: todas as rotas `/it/*` que leem chamados de outras pessoas exigem `canManageIT`.
  `/it/requests` (`ITRequestManagement`) já filtra por `requested_by` para quem não tem. O
  servidor (EVA, Lab Brain) usa service role. No banco, a única função invoker que lê
  `it_requests` é `it_resolver_chamado`, usada só pela TI.
- **Achados fora da migration (não corrigidos):**
  - `get_it_project_dashboard_metrics(uuid)` e `get_it_request_tags()` são SECURITY DEFINER e
    podem ser executadas por `anon`, ou seja, sem login (o `GRANT ... TO authenticated` não
    revogou o `PUBLIC`). A primeira devolve nome, descrição, sprints e contagens do projeto,
    mas exige o UUID do projeto. A segunda devolve as tags de todos os chamados e não é usada
    por nenhuma tela.
  - `it_task_comments_insert` e `it_task_attachments_insert` conferem só `user_id = auth.uid()`.
    Depois da migration, quem não lê um chamado ainda consegue comentar nele ou registrar um
    anexo pela API, se souber o id.

**17/Dez/2026 — achados incluídos (decisão do usuário).** Nova migration
`20261217140000_it_chamados_funcoes_e_gravacao_por_leitura.sql`, que vai para produção junto
com a `20261216170000` e depois dela:
- `get_it_project_dashboard_metrics` e `get_it_request_tags` viram `SECURITY INVOKER`, sem
  `EXECUTE` para `PUBLIC`/`anon` (só logado). O corpo não foi reescrito, porque no teste e na
  produção ele difere (`\r\n`).
- Comentar e registrar anexo exigem ler o chamado.
- Ensaiada no teste com `ROLLBACK`: `anon` não executa mais as funções; para o gestor de TI, o
  painel de um projeto e as tags saem iguais aos de antes; o gestor comenta em qualquer chamado;
  o Solicitante comenta e anexa no próprio chamado e é barrado no de outra pessoa. Depois foi
  aplicada e registrada no teste.
- **Falta:** produção (as duas migrations, em ordem) e o teste logado no `npm run dev`.

**17/Dez/2026 — teste logado no `npm run dev` contra o banco de teste.** Usuários `teste.calendario.*` com cargos trocados só durante o teste (Administrador, Solicitante e RH) e devolvidos no fim; os dados criados foram apagados.
- Solicitante: lê só os próprios 3 chamados e os comentários deles; não lê os comentários de um chamado de Novo Colaborador de outra pessoa; comentar e anexar nele é recusado; no próprio chamado comenta e anexa (arquivo enviado ao bucket).
- RH (não é dono nem da TI) tentou apagar esse anexo: "Você não pode excluir este anexo…", e registro e arquivo ficaram.
- Gestor de TI vê o comentário e o anexo no drawer; ao apagar pela tela, somem o registro e o arquivo do bucket.
