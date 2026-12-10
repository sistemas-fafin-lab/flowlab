# 36: PDF consolidado da folha fica órfão em `_tmp/` e e-mail de holerite manda para rota restrita

**What to build:** o PDF consolidado com todos os holerites da folha sobe temporariamente
para `_tmp/<uuid>.pdf` no bucket `colaborador-holerites` e nunca fica largado lá quando a
pré-visualização falha ou o usuário abandona a tela de conferência. Além disso, o link do
e-mail "holerite disponível" leva o colaborador para uma rota que ele consegue abrir
(`/meu-perfil`), em vez de `/rh/holerites`.

**Blocked by:** None (can start immediately)

**Status:** needs-triage

- [ ] Conferir na **produção**, só leitura, se já existem arquivos antigos sob `_tmp/` no
      bucket `colaborador-holerites` (via `storage.objects WHERE bucket_id = 'colaborador-holerites' AND name LIKE '_tmp/%'`).
- [ ] Remover `tempPath` automaticamente quando `holerites-preview` falhar — tanto no
      handler `api/_lib/handlers/rh-holerites-preview.ts` (em erro de leitura/parsing do
      PDF) quanto no `catch` do cliente em `EnviarHoleritesSection` (para falhas de rede /
      timeout).
- [ ] Limpar `tempPath` se o usuário sair da tela na etapa `conferencia` (cleanup em
      unmount / `beforeunload`) e avaliar uma limpeza de arquivos em `_tmp/` com mais de X
      horas (por exemplo, no início de um novo preview ou em rotina existente).
- [ ] Conferir com o usuário o destino correto do `action_url` no e-mail
      `holerite_disponivel` (`api/_lib/handlers/rh-holerites-confirmar.ts:183`): trocar
      `/rh/holerites` por `/meu-perfil` (ou a aba de recibos do perfil), para o colaborador
      comum não cair em "Acesso Negado".
- [ ] Avaliar também os dois pequenos ajustes do fluxo: limpar `inputArquivoRef.current.value`
      quando o preview falhar (para permitir selecionar o mesmo arquivo de novo) e permitir
      confirmar quando só há `cpfsNaoCasados` com competência válida (`holerites_pendentes`).

## Achado (10/Dez/2026)

Na pesquisa da issue 14:
- Em `EnviarHoleritesSection.tsx:48–63`, o PDF consolidado (com salários e CPFs de toda a
  folha) é enviado para `_tmp/<uuid>.pdf` no bucket privado `colaborador-holerites` antes
  de chamar `/api/rh/holerites-preview`. Se o preview falha (PDF corrompido/protegido por
  senha ou erro de rede), o `catch` volta para o formulário **sem apagar o arquivo** — e o
  handler `rh-holerites-preview.ts` também não apaga em erro.
- Se o usuário fecha a aba ou navega para outra página na etapa de conferência sem clicar
  em "Cancelar", não há cleanup em unmount nem TTL: o PDF consolidado fica em `_tmp/`
  indefinidamente. (O bucket é privado e restrito a `canManageHolerites`, então não há
  exposição externa, mas os dados ficam retidos sem necessidade.)
- Em `api/_lib/handlers/rh-holerites-confirmar.ts:183`, o e-mail de notificação para cada
  colaborador envia `action_url: ${APP_BASE_URL}/rh/holerites`. Porém a rota `/rh/holerites`
  (`src/App.tsx:622–627`) exige `canManageHolerites`, `canViewAllHolerites` ou
  `canViewHoleritesEquipe`; o autoatendimento de recibos do colaborador fica em `/meu-perfil`
  (`src/App.tsx:630`).

## Comments
