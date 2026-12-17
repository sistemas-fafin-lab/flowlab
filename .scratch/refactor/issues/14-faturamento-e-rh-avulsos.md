# 14: Faturamento e RH: filtros do Contas a Receber e envio de holerites

**What to build:** os componentes de Faturamento (`FiltrosReceber`, `AgingDetalheModal` e o
`fetch` autenticado de `NovoTituloModal`) e a seção de envio de holerites do RH
(`EnviarHoleritesSection`) deixam de acessar o banco e o storage direto. As sugestões de
lotes e notas, o detalhe de aging e o ciclo de envio/cancelamento/confirmação de holerites
passam para hooks e serviços dos respectivos módulos, com o padrão do react-query.

**Blocked by:** 01

**Status:** done (na branch `refactor/plano-arquitetura`, 11/12/2026; falta ir ao ar)

- [x] **Faturamento — sugestões de lotes e notas (`FiltrosReceber`)**:
      - Serviços/hooks em `src/modules/faturamento/` usando o `padraoContem` já existente em
        `utils/buscaLike.ts` (em vez da cópia `paraIlike`, que esquecia de escapar `\`), com
        chaves `['faturamento', 'sugestoes-lotes', termo]` e
        `['faturamento', 'sugestoes-notas', termo]` (ou `queryClient.fetchQuery` no
        debounce de `CampoTermos`), preservando `limit(8)`, ordenação ascendente e
        deduplicação.
      - Funções puras com teste: normalização/dedupe das sugestões, parsing de termos
        separados por vírgula/ponto-e-vírgula, contagem de recortes e validação de período
        invertido.
- [x] **Faturamento — detalhe de aging (`AgingDetalheModal`, encontrado fora da §3 do plano)**:
      - Hook `useAgingDetalhe` (`['faturamento', 'aging-detalhe', filtros]`) lendo `notas`
        com `operadoras(nome)` e `nota_lote(lotes(codigo_lote))`, `count: 'exact'`,
        `limit(300)`, reaproveitando `padraoContem` de `utils/buscaLike.ts`.
      - Funções puras com teste: `rotuloAtraso`, mapeamento `LinhaAging -> ItemAging`,
        opções de operadora e `saldoTotal`.
- [x] **Faturamento — `NovoTituloModal` (encontrado fora da §3 do plano)**:
      - Trocar o `supabase.auth.getSession()` + `fetch('/api/faturamento/lotes?...')` direto
        pelo helper `chamarApi` já usado em `useContasReceber.ts` / `TitulosNovosAplis.tsx`.
- [x] **RH — envio de holerites (`EnviarHoleritesSection`)**:
      - Encapsular upload e remoção do PDF temporário (`_tmp/<uuid>.pdf`) no bucket privado
        `colaborador-holerites` dentro de `src/modules/rh/holeritesStorage.ts` (mesmo padrão
        de `documentosStorage.ts`).
      - Criar mutações do react-query em `src/modules/rh/hooks/` para enviar + pré-visualizar
        (`holerites-preview`), cancelar (remover `_tmp`) e confirmar distribuição
        (`holerites-confirmar`).
      - Funções puras com teste em `src/modules/rh/utils/`: montagem de `tempPath`,
        detecção de divergência de competência, `temProblemas` e contagem de
        `cpfsNaoGuardados`.
      - Manter o callback `onConcluido()` para `HoleritesEnviadosList` (e invalidar
        `['rh', 'holerites']` caso a lista seja migrada depois).
- [x] Nenhum `.tsx` em `src/modules/faturamento/` ou `src/modules/rh/` importa `supabase`.
- [x] Conferir no dev (banco de teste): abrir Contas a Receber (`/faturamento/recebimentos`),
      testar autocomplete de lotes e notas nos filtros, abrir o detalhe de aging clicando
      numa faixa, abrir Novo Título; abrir `/rh/holerites`, subir um PDF de teste até a
      conferência e cancelar (conferindo a limpeza do temporário).
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Pesquisa (10/Dez/2026)

**Todos os `.tsx` em Faturamento e RH que importam `supabase`**

| Área / Arquivo | Chamadas diretas | Notas |
|---|---|---|
| Faturamento / `FiltrosReceber.tsx` | `lotes` (`SELECT codigo_lote`, `ilike`, `limit 8`), `notas` (`SELECT numero_nota`, `ilike`, `limit 8`) | Ignora `{ error }` silenciosamente; duplica `utils/buscaLike.ts` sem escapar `\` |
| Faturamento / `AgingDetalheModal.tsx` (**fora da §3**) | `notas` com `operadoras(nome)` e `nota_lote(lotes(codigo_lote))` (`count: exact`, `limit 300`) | Renderizado por `ContasReceberDashboard.tsx:1326`; também duplica escape ILIKE |
| Faturamento / `NovoTituloModal.tsx` (**fora da §3**) | `supabase.auth.getSession()` para `fetch('/api/faturamento/lotes?...')` | O módulo já tem `chamarApi` em `useContasReceber.ts` |
| RH / `EnviarHoleritesSection.tsx` | `storage.from('colaborador-holerites')`: `.upload('_tmp/<uuid>.pdf')` e `.remove([tempPath])` | `holeritesStorage.ts` hoje só exporta `BUCKET_HOLERITES` e `gerarSignedUrlHolerite` |

Nem `src/modules/faturamento/` nem `src/modules/rh/` usam react-query hoje. No RH, todo o
parsing do PDF, extração de CPF/competência e fatiamento roda no servidor
(`api/_lib/handlers/rh-holerites-preview.ts` e `rh-holerites-confirmar.ts`), não no
navegador.

**Permissões e storage (banco de teste, 10/12)**
- Faturamento (`lotes`, `notas`, `nota_lote`, `operadoras`): `SELECT` exige
  `fat_pode_ver_tela('canViewContasReceber')` (`operadoras` aceita também `canViewGlosas`);
  escrita exige `canManageBilling`. UI (`/faturamento/recebimentos`) e banco concordam.
- RH — bucket `colaborador-holerites`: **privado** (`public = false`, 50 MB, só
  `application/pdf`). `ALL` exige `canManageHolerites`; `SELECT` exige `canViewAllHolerites`
  ou linha visível em `colaborador_holerites` (que aplica `canViewAllHolerites`,
  `canViewHoleritesEquipe` para subordinados ou `user_profile_id = auth.uid()`). Nunca gera
  URL pública (sempre `createSignedUrl` de 60s).
- Backend (`/api/rh/holerites-preview` e `holerites-confirmar`) valida JWT e exige
  `canManageHolerites`; na UI, `HoleritesPage.tsx` só monta `EnviarHoleritesSection` com
  `canManageHolerites`.

**Bugs encontrados no fluxo de holerites (fora do refactor — ver issue 36)**
- Se `holerites-preview` falhar após o upload, ou se o usuário sair da tela / fechar a aba
  durante a conferência, o PDF consolidado com todos os holerites da folha fica órfão em
  `_tmp/<uuid>.pdf` indefinidamente (sem cleanup nem expurgo).
- O e-mail enviado ao colaborador (`api/_lib/handlers/rh-holerites-confirmar.ts:183`) manda
  `action_url` para `/rh/holerites` (rota restrita a `canManageHolerites` /
  `canViewAllHolerites` / `canViewHoleritesEquipe`) em vez de `/meu-perfil`.
- Aberto como **issue 36** (`needs-triage`).
- Notas menores: em `EnviarHoleritesSection.tsx:60–63`, `inputArquivoRef.current.value` não
  é limpo no erro (impedindo re-selecionar o mesmo arquivo); e o botão "Confirmar" fica
  desabilitado quando só existem `cpfsNaoCasados` com competência (L252), mesmo com
  `holerites-confirmar` suportando `holerites_pendentes`.

## Comments

**11/Dez/2026 — feito** (commit `89d31455`).
- **Regras puras com teste** (21 novos testes):
  - `src/modules/faturamento/utils/filtrosReceber.ts`: `normalizarSugestoes` (sem vazios, sem
    repetidos, sem o que já virou pílula), `novosTermos` (vírgula/ponto-e-vírgula),
    `contarRecortes` e `periodoInvertido`.
  - `src/modules/faturamento/utils/agingDetalhe.ts`: `rotuloAtraso`, `linhaParaItemAging`
    (`LinhaAging -> ItemAging`), `opcoesOperadoraAging` e `saldoTotal`.
  - `src/modules/rh/utils/holeritesEnvio.ts`: `montarTempPath`, `competenciaDivergente`,
    `temProblemas` e `contarCpfsNaoGuardados`.
- **Hooks e serviços:**
  - `faturamento/hooks/useSugestoesFiltrosReceber.ts`: `buscarSugestoes('lotes' | 'notas', termo)`
    com `padraoContem`, `limit(8)` e ordem ascendente; `useSugestoesFiltrosReceber` entrega ao
    `CampoTermos` funções que passam por `queryClient.fetchQuery` (chaves
    `['faturamento', 'sugestoes-lotes' | 'sugestoes-notas', termo]`, `staleTime` de 30s).
  - `faturamento/hooks/useAgingDetalhe.ts`: `useAgingDetalhe` (`['faturamento', 'aging-detalhe', filtros]`).
  - `NovoTituloModal`: `chamarApi` no lugar de `getSession` + `fetch`. A lista de lotes continua
    em `useEffect`, como a issue pedia; levar para `useQuery` fica para depois.
  - `rh/holeritesStorage.ts`: `enviarHoleriteTemporario` e `removerHoleriteTemporario`
    (contrato `{ path, erro }` de `documentosStorage.ts`).
  - `rh/hooks/useEnvioHolerites.ts`: `useEnviarHoleritesPreview`, `useCancelarEnvioHolerites`
    e `useConfirmarHolerites` (invalida `['rh', 'holerites']`; o `onConcluido()` da página continua).
- **Mudanças de comportamento pequenas:** a busca de sugestões passa a escapar `\` (pedido da
  issue) e, quando falha, registra no console e fecha a lista em vez de ignorar o erro. Colar
  o mesmo código duas vezes ("6423, 6423") continua gerando duas pílulas, como antes.
- `useAgingDetalhe` usa os padrões do cliente (ADR 0002): numa falha, a consulta tenta 3 vezes
  antes de mostrar o erro (cerca de 7s de spinner). Antes o erro aparecia na hora. Decidido em
  11/12 manter o padrão do ADR, sem `retry: false`.

**Verificação:**
- `npx tsc --noEmit`: 0 erros novos (só os 25 antigos de `MindMapNodes` / `ITProjectMindMap`).
- `npx eslint` nos arquivos tocados: limpo.
- `npm test`: 320 arquivos, 3824 testes passando.
- `npm run build`: limpo.
- `npm run dev` contra o banco de teste (`eqzqkztgzcngnxmihdom`): em `/faturamento/recebimentos`,
  autocomplete de lotes ("64" → 8 códigos em ordem) e de notas ("12"), colar "9124; 1212, 555"
  sem repetir a pílula já escolhida, contagem do "Aplicar (n)"; detalhe de aging pela faixa
  1–30 dias (122 títulos, saldo, lotes, atraso) com busca pela nota 9568 (2 títulos);
  Novo Título listando os lotes por `/api/faturamento/lotes` (200). Em `/rh/holerites`, PDF de
  teste gerado na hora (CPF fictício 123.456.789-09, sem dado real) até a conferência
  (1 CPF sem colaborador) e Cancelar: o `_tmp/c85032a3-….pdf` sumiu de `storage.objects`.
  Ficam no bucket os dois órfãos antigos de 16/09/2026 (`_tmp/75a5b8a2-….pdf` e
  `_tmp/86e90c2f-….pdf`), que são o caso da issue 36.
- Console sem erros.
- Confirmação de holerites, no banco de teste: PDF com o CPF de uma colaboradora sem usuário
  vinculado (para nenhum e-mail sair), conferência com 1 colaborador identificado e
  "Confirmar e distribuir": 1 holerite gravado, 0 notificados, lista atualizada pelo
  `onConcluido()` e o `_tmp` apagado pelo servidor. Depois o holerite foi removido pela
  própria tela; `colaborador_holerites` e o bucket voltaram ao estado anterior.
- Confirmação com e-mail: PDF com o CPF do colaborador de teste "Teste Calendário Gestão"
  (usuário `@flowlab.test`, domínio reservado, que não entrega a ninguém): 1 holerite gravado,
  1 notificado, e-mail "Seu holerite de 11/2026 já está disponível" enviado pelo SMTP do
  Gmail (template `holerite_disponivel`). Holerite removido pela tela depois.
- Falhas simuladas no navegador (resposta 500 forjada pelo Playwright, sem tocar o banco):
  o detalhe de aging tenta 4 vezes e mostra o erro depois de 7,4s; a sugestão de lotes tenta
  1 vez, registra "Falha ao buscar sugestões do filtro" no console, não abre a lista e o
  Enter continua criando a pílula.
