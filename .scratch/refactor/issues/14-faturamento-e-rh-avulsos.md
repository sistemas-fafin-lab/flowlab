# 14: Faturamento e RH: filtros do Contas a Receber e envio de holerites

**What to build:** os componentes de Faturamento (`FiltrosReceber`, `AgingDetalheModal` e o
`fetch` autenticado de `NovoTituloModal`) e a seção de envio de holerites do RH
(`EnviarHoleritesSection`) deixam de acessar o banco e o storage direto. As sugestões de
lotes e notas, o detalhe de aging e o ciclo de envio/cancelamento/confirmação de holerites
passam para hooks e serviços dos respectivos módulos, com o padrão do react-query.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] **Faturamento — sugestões de lotes e notas (`FiltrosReceber`)**:
      - Serviços/hooks em `src/modules/faturamento/` usando o `padraoContem` já existente em
        `utils/buscaLike.ts` (em vez da cópia `paraIlike`, que esquecia de escapar `\`), com
        chaves `['faturamento', 'sugestoes-lotes', termo]` e
        `['faturamento', 'sugestoes-notas', termo]` (ou `queryClient.fetchQuery` no
        debounce de `CampoTermos`), preservando `limit(8)`, ordenação ascendente e
        deduplicação.
      - Funções puras com teste: normalização/dedupe das sugestões, parsing de termos
        separados por vírgula/ponto-e-vírgula, contagem de recortes e validação de período
        invertido.
- [ ] **Faturamento — detalhe de aging (`AgingDetalheModal`, encontrado fora da §3 do plano)**:
      - Hook `useAgingDetalhe` (`['faturamento', 'aging-detalhe', filtros]`) lendo `notas`
        com `operadoras(nome)` e `nota_lote(lotes(codigo_lote))`, `count: 'exact'`,
        `limit(300)`, reaproveitando `padraoContem` de `utils/buscaLike.ts`.
      - Funções puras com teste: `rotuloAtraso`, mapeamento `LinhaAging -> ItemAging`,
        opções de operadora e `saldoTotal`.
- [ ] **Faturamento — `NovoTituloModal` (encontrado fora da §3 do plano)**:
      - Trocar o `supabase.auth.getSession()` + `fetch('/api/faturamento/lotes?...')` direto
        pelo helper `chamarApi` já usado em `useContasReceber.ts` / `TitulosNovosAplis.tsx`.
- [ ] **RH — envio de holerites (`EnviarHoleritesSection`)**:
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
- [ ] Nenhum `.tsx` em `src/modules/faturamento/` ou `src/modules/rh/` importa `supabase`.
- [ ] Conferir no dev (banco de teste): abrir Contas a Receber (`/faturamento/recebimentos`),
      testar autocomplete de lotes e notas nos filtros, abrir o detalhe de aging clicando
      numa faixa, abrir Novo Título; abrir `/rh/holerites`, subir um PDF de teste até a
      conferência e cancelar (conferindo a limpeza do temporário).
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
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
