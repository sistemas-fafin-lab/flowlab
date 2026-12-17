# 24: Gestão de Solicitações dividida

**What to build:** a tela de gestão de Solicitações (cerca de 2800 linhas) vira componentes menores (lista, filtros, detalhe e modais) e as regras que moram na tela (status, quem pode aprovar, período) viram funções puras com teste. O comportamento não muda.

**Blocked by:** 05

**Status:** done (na branch `refactor/plano-arquitetura`, 16/12/2026; falta ir ao ar)

- [x] Combinar a divisão antes de mover.
- [x] Roteiro: o mesmo da issue 05.
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments

**11/Dez/2026 — análise da Fase 3 (antes de começar).**

- `src/components/RequestManagement.tsx`: 2.676 linhas, 47 `useState`, 3 `useEffect`, 3
  consultas diretas ao Supabase e 69 menções a modais e diálogos. 20 commits em 90 dias: é a
  tela da fase que mais muda depois do `bdLab.ts`.
- Nenhum teste da tela. As regras a extrair (status, quem pode aprovar, período) nascem com
  teste, como a issue pede.
- Antes de mover: conferir a previsão de entrega na tela, que não foi vista na verificação da
  05 (ver Comments da 05). No dev de 11/12 o console mostrou "Should have a queue" em
  `usePrevisaoDeEntrega`, provavelmente efeito do recarregamento a quente (HMR), mas vale
  confirmar numa carga limpa.
- A divisão precisa ser combinada com o usuário antes de mover (primeiro critério da issue).

**16/Dez/2026 — divisão combinada com o usuário.**

- Componentes em `src/modules/solicitacoes/components/gestao/`: `GestaoDeSolicitacoes` (tela, estado
  e ações), `FiltrosDasSolicitacoes`, `ListaDeSolicitacoes`, `CartaoDaSolicitacao` (detalhe),
  `NovaSolicitacaoForm`, `TipoDeSolicitacaoModal`, `RejeitarScModal`, `VisualizadorDeImagem` e
  `compartilhado.ts` (cores; os rótulos foram para `domain/rotulos.ts`, porque a exportação também usa).
- Regras puras com teste em `modules/solicitacoes/domain/`: `filtros.ts` (status e filtros),
  `acoes.ts` (quem pode aprovar; vem de `src/utils/requestActions.ts`, com o teste), `periodo.ts`
  ganha `podeAbrirSolicitacao`, `retirada.ts` (origem e transferência para o setor na baixa) e
  `exportacao.ts` (CSV do Relatório e Copiar lista).
- A pesquisa continua quebrando com item sem nome (issue 30, fora daqui); um teste registra isso.

**16/Dez/2026 — feito.**

- `RequestManagement.tsx` (2.676 linhas) saiu. A tela principal é `GestaoDeSolicitacoes.tsx`
  (~740 linhas: estado, ações e a confirmação da baixa); os outros ficam entre 80 e 840 linhas, o maior
  é o formulário. Os blocos de JSX foram recortados da tela original por script, só com troca de nome
  de variável, para a revisão ser "mudou de lugar". A tela sai pelo índice do módulo e é carregada por
  `telaSobDemanda`; no build ela fica num pedaço carregado só por `import()`.
- Regras puras com teste em `domain/`: `filtros.ts` (17 testes), `retirada.ts` (8), `exportacao.ts` (6),
  `anexos.ts` (3, tipo e tamanho do anexo), `podeAbrirSolicitacao` em `periodo.ts` (4) e `acoes.ts`
  (vindo de `utils/requestActions.ts`, com o teste).
- O rascunho de nova solicitação continua sobrevivendo a fechar e reabrir o formulário: o componente
  fica montado e só não aparece quando fechado.
- Achados de antes, mantidos (comportamento de hoje): a pesquisa quebra com item sem nome (issue 30,
  com teste); o menu de prioridade abre fora da tela quando o botão está no pé da página; ao digitar o
  nome exato do produto sem clicar na lista, o primeiro clique em "Adicionar" não adiciona.

**Verificação:** typecheck com os 25 erros antigos e nenhum novo; lint nos arquivos tocados só com os 3
`any` que já existiam (eram 7 na tela antiga); suíte completa; `npm run build` OK. No `npm run dev`
(`localhost:5173`), logado, contra o banco de teste (`eqzq…`):
- Lista com 677; cards 4/9/194/470. Cards somam (Pendentes + Aprovadas = 13); escolher no menu
  desliga os cards; "Exibir mais" e o reinício da paginação ao mudar filtro; "Aguardando minha
  aprovação" (4, e 0 com Concluído); departamento; período 14/08 a 17/08 inclui os dois extremos;
  pesquisa sem diferenciar maiúsculas. Copiar lista e Relatório saíram no mesmo formato.
- SM REQ687 criada (rascunho mantido depois de cancelar e reabrir), aprovada e baixada com assinatura
  (saldo do almoxarifado 38 → 37, baixa direta porque TI não tem local que controla consumo). Duas
  abas: a aba B foi barrada na confirmação ("já foi processada por outro usuário") e de novo no
  Finalizar da lista desatualizada ("já foi concluída anteriormente"). Assinatura de quem retirou abre.
- SC REQ688 com item não cadastrado e anexo PNG: visualizador de imagem, rejeição sem aprovador no RH
  com motivo obrigatório (gravado e exibido), anexo removido pela confirmação.
- SC REQ689 aprovada no lugar do aprovador e "Iniciar Cotação" criou 1 cotação.
- Console sem aviso nem erro numa carga limpa (o "Should have a queue" não apareceu).
- **A previsão de entrega continua sem ser vista na tela:** o banco de teste tem 5 cotações aprovadas
  ou convertidas em compra, mas nenhuma ligada a uma solicitação.
- Registros de teste: REQ687 a REQ689, a cotação da REQ689 e a movimentação da REQ687. O usuário
  logado não apaga cotação nem movimentação (RLS). Apagados com SQL no editor do Supabase de teste,
  rodado pelo usuário; o saldo do Detergente 500ml voltou a 38 (o saldo foi corrigido no
  `product_stock`, porque o trigger só roda na inserção da movimentação).

### Previsão de entrega vista (16/12/2026)

- A cotação COT-TESTE-C1 da REQ686 (`a533c162…`) foi aprovada pelo usuário, com o login de outro
  usuário de teste (a tela não deixa o admin ser o gestor). No cartão da REQ686 apareceu
  "PREVISÃO DE ENTREGA 23/12/2026": a aprovação de hoje mais os 7 dias da proposta vencedora.
- "Iniciar Cotação" na REQ686 dá 400: o item está gravado no formato antigo (`name`, sem
  `productName`), a cotação vai sem `product_name` (NOT NULL) e a checagem de duplicata não acha a
  cotação existente. Isso já acontecia antes desta issue (`createQuotation` do `useInventory`, não
  tocado); é o mesmo item sem nome da issue 30.
- Ficou no banco de teste a cotação órfã da REQ689 (`32f7dcc8…`), criada pelo cartão desatualizado
  depois da limpeza; o SQL para apagá-la foi passado ao usuário.
