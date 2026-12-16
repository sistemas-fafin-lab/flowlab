# 36: PDF consolidado da folha fica órfão em `_tmp/` e e-mail de holerite manda para rota restrita

**What to build:** o PDF consolidado com todos os holerites da folha sobe temporariamente
para `_tmp/<uuid>.pdf` no bucket `colaborador-holerites` e nunca fica largado lá quando a
pré-visualização falha ou o usuário abandona a tela de conferência. Além disso, o link do
e-mail "holerite disponível" leva o colaborador para uma rota que ele consegue abrir
(`/meu-perfil`), em vez de `/rh/holerites`.

**Blocked by:** None (can start immediately)

**Status:** done (na branch `refactor/plano-arquitetura`, 16/12/2026; falta ir ao ar e o teste na tela)

- [x] Conferir na **produção**, só leitura, se já existem arquivos antigos sob `_tmp/` no
      bucket `colaborador-holerites` (via `storage.objects WHERE bucket_id = 'colaborador-holerites' AND name LIKE '_tmp/%'`).
- [x] Remover `tempPath` automaticamente quando `holerites-preview` falhar — tanto no
      handler `api/_lib/handlers/rh-holerites-preview.ts` (em erro de leitura/parsing do
      PDF) quanto no `catch` do cliente em `EnviarHoleritesSection` (para falhas de rede /
      timeout).
- [x] Limpar `tempPath` se o usuário sair da tela na etapa `conferencia` (cleanup em
      unmount / `beforeunload`) e avaliar uma limpeza de arquivos em `_tmp/` com mais de X
      horas (por exemplo, no início de um novo preview ou em rotina existente).
- [x] Conferir com o usuário o destino correto do `action_url` no e-mail
      `holerite_disponivel` (`api/_lib/handlers/rh-holerites-confirmar.ts:183`): trocar
      `/rh/holerites` por `/meu-perfil` (ou a aba de recibos do perfil), para o colaborador
      comum não cair em "Acesso Negado".
- [x] Avaliar também os dois pequenos ajustes do fluxo: limpar `inputArquivoRef.current.value`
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

**16/Dez/2026 — pesquisa depois da refatoração do RH (issue 14).**

- O envio saiu para `hooks/useEnvioHolerites.ts` e `holeritesStorage.ts`; a tela é
  `components/holerites/EnviarHoleritesSection.tsx`.
- **PDF órfão: continua.** `enviarEPreVisualizar` sobe o PDF e chama o preview; se o preview
  falha, ninguém apaga (nem o hook, nem o `catch` da tela, linhas 51-53, nem o handler
  `api/_lib/handlers/rh-holerites-preview.ts`). Sair da tela na conferência também não apaga
  (não há limpeza ao desmontar). Só "Cancelar" (`useCancelarEnvioHolerites`) e a confirmação
  (`rh-holerites-confirmar.ts:194`) apagam.
- **Produção (só leitura): 8 PDFs consolidados largados em `_tmp/`** (2,2 MB, de 17/09 a
  04/12/2026). Cada um tem os holerites de uma folha inteira (salários e CPFs). O bucket é
  privado.
- **Link do e-mail: continua.** `rh-holerites-confirmar.ts:183` manda
  `${APP_BASE_URL}/rh/holerites`, que exige `canManageHolerites`, `canViewAllHolerites` ou
  `canViewHoleritesEquipe` (`App.tsx:630`). O colaborador vê os recibos em `/meu-perfil`
  (`App.tsx:638`, "Recibos de pagamento"), que não tem aba por endereço: o link seria só
  `/meu-perfil`.
- **Input do arquivo:** o `catch` da tela não limpa `inputArquivoRef.current.value`; escolher o
  mesmo arquivo de novo depois de uma falha não dispara o envio.
- **Confirmar só com CPFs sem colaborador: já resolvido.** `temProblemas`
  (`utils/holeritesEnvio.ts`) só avisa, não bloqueia; o servidor guarda em
  `holerites_pendentes` (15 em produção).
- Proposta: apagar o temporário no `catch` de `enviarEPreVisualizar` e no handler do preview
  em erro; apagar ao sair da tela na conferência (limpeza no desmontar); limpar o input; trocar
  o link para `/meu-perfil`; e apagar os 8 órfãos de produção (e, se quiser, no início de cada
  envio, os `_tmp/` com mais de 1 dia, para cobrir o fechamento da aba).

**16/Dez/2026 — órfãos apagados em produção** (com a autorização do usuário), pela API de
Storage com a service role: os 8 PDFs de `_tmp/` (17/09 a 04/12/2026). Conferido depois:
nenhum arquivo restante em `_tmp/`. Falta a correção no código.

**16/Dez/2026 — correção feita.**
- Servidor (`rh-holerites-preview.ts`): só a pré-visualização bem-sucedida mantém o PDF; em
  qualquer erro (PDF ilegível, falha ao ler o cadastro, erro inesperado) o `finally` apaga.
- Cliente (`useEnvioHolerites.ts`): se a chamada do preview falha (rede, timeout), apaga o
  temporário e repassa o erro. Antes de cada envio, `limparHoleritesTemporariosAntigos`
  (`holeritesStorage.ts`) apaga os `_tmp/` com mais de 24 h (aba fechada na conferência); a
  escolha é a função pura `temporariosAntigos` (`utils/holeritesEnvio.ts`), com teste.
- Tela (`EnviarHoleritesSection.tsx`): sair dela na conferência apaga o PDF, como o Cancelar
  (na confirmação não, o servidor ainda está lendo); depois de uma falha, o input é limpo.
- E-mail `holerite_disponivel`: `action_url` agora é `/meu-perfil`.
- Confirmar com só CPFs sem colaborador já não bloqueava (`temProblemas` só avisa).
- Verificação: teste novo visto falhar antes; suíte completa (345 arquivos, 4.054 testes);
  typecheck com os mesmos 25 erros antigos do app e 14 da API; lint limpo nos arquivos tocados.
  **Não testado na tela** (precisa de login com `canManageHolerites` e um PDF de folha).
