# 12: Guias: configuração

**What to build:** a configuração da Situação de Guias (`ConfigGuiasModal`: Fontes excluídas
e Motivos sugeridos de devolução) e o diálogo de devolução (`MotivoDialog`) deixam de
consultar o banco direto e passam a usar hooks do react-query no módulo `src/modules/guias`.
Criar, ativar/desativar ou excluir um motivo na configuração passa a refletir imediatamente
no `MotivoDialog`, sem recarregar a página.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] **Fontes excluídas** (`guia_fontes_excluidas`):
      - Hook de leitura `useFontesExcluidas` (`['guias', 'fontes-excluidas']`, colunas
        `id_fonte_pagadora, nome`, ordem `nome ASC`).
      - Mutações de salvar (upsert com `updated_at`, `updated_by`) e excluir, invalidando
        `['guias', 'fontes-excluidas']` no sucesso.
- [ ] **Motivos sugeridos** (`guia_motivos_sugeridos`):
      - Hook de leitura `useMotivosSugeridos` (`['guias', 'motivos-sugeridos', 'todos']` na
        configuração, colunas `id, texto, ordem, ativo`, ordem `ordem ASC`) e hook para o
        diálogo de devolução (`['guias', 'motivos-sugeridos', 'ativos']`, `.eq('ativo', true)`,
        mantendo o fallback para `SUGESTOES_PADRAO` quando vazio ou com erro).
      - Mutações de inserir (`ordem = (ultimo?.ordem ?? 0) + 10`), alternar `ativo` e
        excluir, todas invalidando o prefixo `['guias', 'motivos-sugeridos']` no sucesso
        (atualizando `ConfigGuiasModal` e `MotivoDialog` juntos).
- [ ] **Funções puras extraídas para `src/modules/guias/` (`utils/` ou `domain/`) com teste:**
      - Validação/parse do formulário de fonte excluída (`id` inteiro positivo e `nome` não
        vazio).
      - Cálculo da próxima `ordem` de motivo sugerido (`proximaOrdemMotivo`).
      - Resolução da lista de sugestões do `MotivoDialog` (com fallback para
        `SUGESTOES_PADRAO`).
      - Formatação do resumo da importação manual e cálculo do intervalo de datas da aba
        `Importar` (hoje `hojeIso`/`diasAtras` em `ConfigGuiasModal.tsx:201–202`).
- [ ] Nenhum componente `.tsx` em `src/modules/guias/` importa `supabase`
      (`ConfigGuiasModal.tsx` e `MotivoDialog.tsx` limpos). Os demais hooks do módulo
      (`hooks/useGuias.ts`, `hooks/api.ts`) ficam fora desta issue (já encapsulam o acesso).
- [ ] Conferir no dev (banco de teste): abrir a configuração pela engrenagem em
      `/faturamento/recebimento-guias`, adicionar/remover uma fonte excluída, adicionar /
      desativar / excluir um motivo sugerido e abrir o diálogo de devolução de uma guia
      para ver o motivo refletido sem recarregar.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Pesquisa (10/Dez/2026)

**Todos os `.tsx` em `src/modules/guias/` que falam com o banco**

| Arquivo | Consultas diretas | Notas |
|---|---|---|
| `ConfigGuiasModal.tsx` (7 chamadas) | `guia_fontes_excluidas` (select, upsert, delete); `guia_motivos_sugeridos` (select, insert, update `ativo`, delete) | As abas `Importar` (`importarGuias`) e `Setores` (`compararSetores`, trazida da `main` em 11/12) falam pela API (`hooks/api.ts`), não direto com o banco |
| `MotivoDialog.tsx` (1 chamada, **não estava na §3 do plano**) | `guia_motivos_sugeridos` (`select('texto').eq('ativo', true).order('ordem')`) | Hook inline `useMotivosSugeridos`, fallback em `SUGESTOES_PADRAO` (8 textos) |

Fora esses dois, nenhum outro `.tsx` do projeto toca tabelas de guias. `src/modules/guias/`
ainda não usa react-query em nenhum arquivo (`useGuias.ts` usa `useEffect` + evento global
`flowlab:guias-alteradas`).

**Permissões (banco de teste, 10/12)**
- `guia_fontes_excluidas` e `guia_motivos_sugeridos`: `SELECT` exige `guia_pode_ver()`
  (`canConferirGuias`, `canViewSituacaoGuias` ou `canGerenciarGuias`); `INSERT`, `UPDATE`
  e `DELETE` exigem `canGerenciarGuias`.
- Na UI, o botão da engrenagem em `RecebimentoGuiasPage.tsx:53,223` checa
  `canGerenciarGuias`. UI e banco concordam 100%.

**Detalhes e comportamentos atuais (atenção para não mudar sem querer)**
- `ConfigGuiasModal.tsx:92–98` e `L165` limpam os inputs (`setNovoId`, `setNovoNome`,
  `setNovo`) mesmo quando a gravação falha (por exemplo, `UNIQUE(texto)` `23505` em
  `guia_motivos_sugeridos` mostra o erro cru do Postgres). Com `useMutation`, limpar só no
  `onSuccess` ou manter o erro visível evita perder o que foi digitado; registrar como
  melhoria se mudar.
- `ConfigGuiasModal.tsx:201–202`: `hojeIso()` e `diasAtras()` usam `.toISOString().slice(0, 10)`
  (UTC, virando o dia às 21h de Brasília), enquanto `utils/datas.ts` usa `America/Sao_Paulo`,
  e limpar o `<input type="date">` gera `RangeError: Invalid time value` no `Date.parse`.
- `ConfigGuiasModal` não desabilita botões/checkboxes durante mutações (`isPending` do
  `useMutation` protege contra cliques duplos naturalmente).
- `MotivoDialog.tsx:36`: se todos os motivos estiverem desativados/excluídos no banco
  (`data.length === 0`), volta silenciosamente para os 8 `SUGESTOES_PADRAO` hardcoded. Manter.

## Comments
