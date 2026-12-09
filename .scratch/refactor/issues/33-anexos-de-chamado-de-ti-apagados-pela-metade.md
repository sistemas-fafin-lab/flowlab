# 33: Anexos de chamado de TI apagados pela metade e bucket aberto

**What to build:** apagar um anexo de chamado de TI apaga o arquivo e o registro juntos, só
para quem pode, e avisa quando não deu. Só quem está logado abre os arquivos dos chamados,
e só quem enviou (ou quem gerencia TI, se for decidido assim) apaga um arquivo.

**Blocked by:** None (can start immediately)

**Status:** needs-triage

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
