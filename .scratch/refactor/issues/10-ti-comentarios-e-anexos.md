# 10: TI: comentários e anexos do chamado

**What to build:** comentários e anexos de um chamado de TI passam a vir de hooks. O
detalhe do chamado (`ITTaskDrawer`) é o mesmo componente no Kanban e na Home da EVA, então
as duas telas continuam funcionando sem mudança nelas. Comentar, anexar arquivo ao
comentário, anexar arquivo na aba de anexos, apagar anexo e o aviso ao solicitante
continuam iguais.

**Blocked by:** 01

**Status:** done (na branch `refactor/plano-arquitetura`, 10/12/2026; falta ir ao ar)

- [x] **Comentários do chamado** por hook (`['ti', 'chamado', chamadoId, 'comentarios']`),
      em ordem de criação, com o nome do autor. A conversão da linha (tipo `resolution` ou
      `comment`, anexos lidos por `lerAnexos`, conteúdo vazio como `''`) vira função pura com
      teste.
- [x] **Enviar comentário** por mutação: sobe os anexos (`enviarAnexosIT`), grava, e se a
      gravação falhar apaga os anexos que subiram (`descartarAnexosIT`), como hoje. Sucesso
      invalida os comentários. O aviso ao solicitante (notificação e e-mail
      `it_ticket_update`) continua em melhor esforço, fora do caminho de erro; o texto do
      aviso quando só há anexos vira função pura.
- [x] **Anexos do chamado** (`it_task_attachments`) por hook
      (`['ti', 'chamado', chamadoId, 'anexos']`), mais recentes primeiro. Enviar e apagar por
      mutação que invalida a chave. Enviar continua: arquivo no bucket `it-attachments` no
      caminho `<usuário>/<chamado>/<timestamp>_<nome seguro>`, URL pública, registro na
      tabela. O nome seguro e o caminho no bucket a partir da URL viram funções puras.
- [x] Depois de resolver o chamado (`ITResolucaoModal`, cuja RPC `it_resolver_chamado`
      grava o comentário de resolução), invalidar os comentários em vez de chamar
      `fetchComments`.
- [x] O detalhe não chama o banco direto para comentários e anexos. As outras consultas do
      detalhe (campos do chamado, tags, responsáveis, pessoas de TI, e-mail ao solicitante)
      ficam para a issue 11; projetos e sprints, para a 09.
- [x] Conferir pelo Kanban e pela Home da EVA: comentar com e sem anexo, anexar um arquivo
      na aba de anexos e apagá-lo, resolver um chamado e ver o comentário de resolução.
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Pesquisa (09/Dez/2026)

**Dois tipos de anexo.** Os arquivos do comentário ficam dentro do próprio comentário
(`it_task_comments.attachments`, JSON) e sobem por `src/lib/itStorage.ts`, que desfaz o
envio se algo falhar. A aba "Anexos" usa a tabela `it_task_attachments`, com upload próprio
dentro do detalhe; um erro no envio só vai para o console. No banco de teste há 5 anexos
nessa tabela.

**Quem mais usa os comentários.** A tela de chamados do solicitante
(`ITRequestManagement`, issue 11) lê e grava em `it_task_comments` com seu próprio
código. Para o que um lado grava aparecer no outro sem recarregar, a issue 11 deve usar a
mesma chave desta issue. A EVA no servidor (`api/_lib/ti-agente`) também lê e grava
comentários; isso não muda.

**Tempo real.** `it_task_comments` está na publicação do Realtime, mas nenhuma tela assina
a tabela: um comentário novo só aparece ao reabrir o detalhe. Manter (assinar seria
comportamento novo; se quiser, vira issue própria, no molde do chat das Solicitações).

**Permissões (banco de teste, 09/12)**
- Comentários e anexos: leitura para qualquer logado; criar só em nome próprio
  (`user_id = auth.uid()`); apagar só o próprio. Não há política de alteração.
- O detalhe deixa quem gerencia TI (`canManageIT` ou cargo chamado "Desenvolvedor") apagar
  o anexo de outra pessoa. O banco não deixa apagar o registro (zero linhas, sem erro), mas
  deixa apagar o arquivo, e a tela tira o anexo da lista. Ao reabrir, o anexo volta com o
  link quebrado. Ver issue 33; o refactor mantém o comportamento.
- O bucket `it-attachments` é público (o arquivo abre por URL sem login) e qualquer logado
  pode apagar qualquer arquivo dele (política `it_attachments_delete`, só confere o
  bucket). Ver issue 33.

## Comments

**10/Dez/2026 — feito.**
- **Extensão de `src/modules/ti/`:**
  - `types.ts`: tipos `ITTaskComment` e `ITTaskAttachment`.
  - `domain/comentarios.ts`: funções puras `normalizarComentarioChamado` (tipo `resolution`/`comment`, anexos por `lerAnexos`, conteúdo vazio como `''`, autor) e `textoAvisoComentario` (texto do e-mail `it_ticket_update` com ou sem texto, singular/plural para só anexos) — 4 testes em `comentarios.test.ts`.
  - `domain/anexos.ts`: constante `BUCKET_ANEXOS_CHAMADOS_TI` e funções puras `nomeArquivoSeguro`, `caminhoAnexoNoBucket` e `caminhoDoBucketPelaUrl` — 5 testes em `anexos.test.ts`.
  - `services/comentarios.ts` e `services/anexos.ts`: leituras em `it_task_comments` (por criação asc, com autor) e `it_task_attachments` (mais recentes primeiro); envio de comentário subindo anexos via `enviarAnexosIT` e descartando via `descartarAnexosIT` em caso de falha na gravação; upload no bucket `it-attachments` + registro na tabela e exclusão (arquivo no bucket + registro na tabela).
  - `hooks/chaves.ts`, `hooks/useComentariosChamadoTI.ts`, `hooks/useAnexosChamadoTI.ts`: chaves `['ti', 'chamado', chamadoId, 'comentarios']` e `['ti', 'chamado', chamadoId, 'anexos']`, com mutações invalidando as respectivas chaves.
- **Tela migrada:** `ITTaskDrawer.tsx` deixa de chamar o banco/storage direto para comentários e anexos; usa `useComentariosChamadoTI`, `useEnviarComentarioChamadoTI`, `useAnexosChamadoTI`, `useEnviarAnexoChamadoTI`, `useExcluirAnexoChamadoTI`, `textoAvisoComentario` (aviso ao solicitante em melhor esforço, fora do caminho de erro) e invalida `chavesTI.comentariosChamado(task.id)` em `handleResolved` no lugar de `fetchComments`. As demais consultas do detalhe (campos, tags, responsáveis, equipe de TI, e-mail do solicitante) seguem para a issue 11.

**Verificação:**
- `npx tsc --noEmit -p tsconfig.app.json`: 0 erros novos (apenas os 25 antigos de `MindMapNodes` / `ITProjectMindMap`).
- `npx eslint src/modules/ti src/components/IT/ITTaskDrawer.tsx`: 0 erros e 0 warnings em `src/modules/ti` (em `ITTaskDrawer.tsx`, apenas o `idx` pré-existente fora das linhas tocadas).
- `npm test`: 304 arquivos, 3716 testes passando (9 novos nesta issue).
- `npm run build`: build limpo.
- `npm run dev` contra o banco de teste (`eqzqkztgzcngnxmihdom`):
  - No Kanban (`/it/kanban`, card `IT-224`): comentário sem anexo exibido em `Atividade (1)` (aviso por e-mail em melhor esforço sem travar fluxo); comentário com anexo (`teste-issue-10.txt`) exibido em `Atividade (2)` com link público; upload na aba `Anexos` (`Anexos (1)`) e exclusão (`Anexos (0)`); resolução via `ITResolucaoModal` exibindo o comentário `Resolução` em `Atividade (3)` por invalidação sem recarregar (status restaurado para `Cancelado` ao final).
  - Na Home da EVA (`/it/inicio`, card `IT-055`): detalhe aberto normalmente pelos mesmos hooks; upload na aba `Anexos` (`Anexos (1)`) e exclusão (`Anexos (0)`).
