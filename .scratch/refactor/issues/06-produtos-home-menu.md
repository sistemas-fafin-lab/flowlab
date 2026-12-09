# 06: Produtos, Home e menu

**What to build:** a Lista de produtos, o Adicionar produto, os cartões da Home e as
categorias do menu deixam de consultar o banco direto. Quem usa não percebe diferença:
filtros, importação por planilha, cadastro, contadores da Home e o editor de categorias do
menu continuam iguais. A Home lê os contadores por hooks; ao voltar para ela depois de
cadastrar um produto, o cartão já mostra o número novo (como hoje, porque a Home busca ao
abrir).

**Blocked by:** 01, 05

**Status:** done (na branch `refactor/plano-arquitetura`, 09/12/2026; falta ir ao ar)

- [x] **Categorias de produto** na Lista e no Adicionar produto pelo `useCategoriasDeProduto`
      da issue 05 (chave `['produtos', 'categorias']`). No Adicionar produto a lista continua
      começando por `general`; cadastrar um produto invalida a chave.
- [x] **Fornecedores do Adicionar produto** pela lista que o hook de estoque já carrega
      (`useInventory().suppliers`), em vez de uma segunda busca. Mudança visível: a lista fica
      em ordem alfabética (hoje vem na ordem do banco).
- [x] **Importação por planilha** por função de serviço (`importarProdutos`): ler os códigos
      que já existem, inserir os novos e dar a entrada inicial no estoque principal, como hoje.
      A montagem das linhas (normalizar colunas, campos obrigatórios, data serial do Excel,
      pular código repetido) vira função pura com teste.
- [x] **Quem alterou** na edição do produto continua vindo da sessão
      (`user_metadata.full_name`, senão e-mail), por função de serviço ou pelo contexto de
      autenticação, sem mudar o texto gravado no histórico.
- [x] **Contadores da Home** por hook com chave da área (`['home', 'contadores', departamento]`
      ou uma chave por contador): solicitações pendentes, aprovadas em 30 dias, pendentes do
      departamento, produtos com estoque baixo e vencendo em 30 dias. As datas de corte saem
      de função pura com teste.
- [x] **Categorias do menu** (`module_categories`) por hook e mutação, em `Layout`: ler,
      salvar (upsert de cada categoria e exclusão das que saíram) e invalidar no sucesso. Sem
      linha na tabela ou com erro, o menu usa as categorias padrão, como hoje.
- [x] Nenhuma das quatro telas importa `supabase`.
- [x] Conferir: cadastrar um produto, ver na Lista sem recarregar e, ao abrir a Home, o
      cartão de estoque baixo com o número novo (produto com quantidade 0 e mínimo 0 nasce
      `low-stock` pelo gatilho do banco). Importar uma planilha com um código repetido.
      Editar as categorias do menu logado como administrador.
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Pesquisa (09/Dez/2026)

**De onde vêm os dados hoje**

| Tela | Consulta direta | Destino |
|---|---|---|
| Lista de produtos | categorias (todos os `products.category`) | hook da issue 05 |
| Lista de produtos | códigos existentes + insert em `products` na importação | serviço + regra pura |
| Lista de produtos | `auth.getUser()` para o nome de quem alterou | serviço ou contexto de auth |
| Adicionar produto | fornecedores (`suppliers`, `*`) | `useInventory().suppliers` |
| Adicionar produto | categorias, ordenadas, somadas a `general` | hook da issue 05 |
| Home | 5 contagens (`count: exact, head: true`) em `requests` e `products` | hook(s) |
| Menu (`Layout`) | `module_categories`: ler, upsert um a um, apagar as que saíram | hook + mutação |

A lista de produtos, os locais, o cadastro (`addProduct`) e a entrada no estoque
(`receiveStock`) já vêm do hook de estoque, que usa o cache caseiro e só muda na issue 15.
As contagens de cotações e de SCs da Home já são hooks dos módulos.

**Detalhes que o implementador precisa saber**
- O status `low-stock`/`expired` do produto é calculado por gatilho no banco
  (`update_product_status`) a cada insert e update; a Home só conta.
- A Home busca os contadores para qualquer usuário, mesmo quando os cartões que os mostram
  estão escondidos por permissão. Manter (mudar seria otimização, fora do escopo).
- A Home e a Lista nunca estão montadas ao mesmo tempo. Com o react-query nos padrões, a
  Home busca de novo ao abrir, que é o comportamento de hoje; a invalidação depois de
  cadastrar é para manter o padrão da ADR 0002, não muda o que se vê.
- No `Layout`, salvar as categorias atualiza o menu antes de gravar e engole qualquer erro
  ("Silent fail"). Manter o comportamento; a mutação pode atualizar o cache antes
  (`setQueryData`) e invalidar no fim. A exclusão usa `not in (ids)`, e o editor deixa
  remover todas as categorias e salvar: aí o filtro vira `in ()`, a exclusão falha calada,
  o menu fica sem categorias até recarregar e depois as antigas voltam. Manter (é raro);
  se a mutação invalidar no fim, o menu já volta às antigas sem recarregar.
- O `Layout` é a moldura e está no pacote principal: o hook novo não pode importar o índice
  de nenhum módulo com telas (regra da Fase 1).

**Permissões (banco de teste, 09/12)**
- `module_categories`: leitura para qualquer logado; gravação exige `canManageUsers`, a
  mesma chave que mostra o editor no menu. UI e banco concordam.
- `products`: ler, inserir, alterar e apagar liberados para **qualquer usuário logado**,
  sem conferir `canAddProducts` nem `canEditProducts`. A tela confere; o banco não. Não muda
  aqui (mudar a RLS está fora do escopo do refactor); se for prioridade, vira issue própria.
- `suppliers`: tudo liberado para qualquer logado.

## Comments

**09/Dez/2026 — feito.**
- **Produtos (`src/modules/produtos`):** `ProductList` e `AddProduct` usam `useCategoriasDeProduto`
  (`['produtos', 'categorias']`); `categoriasParaCadastro` (3 testes novos em `categorias.test.ts`)
  mantém `general` em primeiro, ordena as demais e junta categorias novas criadas na tela sem
  repetição. Fornecedores de `AddProduct` vêm de `useInventory().suppliers` (ordem alfabética).
  A importação por planilha foi para `services/importacao.ts` (`importarProdutos`) com a montagem
  pura em `domain/importacaoPlanilha.ts` (`normalizarLinhaDaPlanilha`, `dataSerialExcelParaIso`,
  `prepararImportacaoDeProdutos` — 6 testes). Quem alterou na edição do produto vem de
  `useAuth().user` (`user_metadata?.full_name || email || id`). Cadastrar, editar e importar
  invalidam `['produtos', 'categorias']` e `['home', 'contadores']`.
- **Home (`src/modules/home`):** `useContadoresDaHome(departamento)` com chave
  `['home', 'contadores', departamento ?? null]` lê os 5 contadores em paralelo (`Promise.all`),
  com datas de corte em `domain/datasDeCorte.ts` (`datasDeCorteDaHome`, 2 testes).
- **Menu (`src/modules/menu`):** `useCategoriasDoMenu` (`['menu', 'categorias']`) e
  `useSalvarCategoriasDoMenu` (atualiza o cache em `onMutate` e invalida em `onSettled`).
  `Layout.tsx` importa direto de `src/modules/menu/hooks/useCategoriasDoMenu` (sem puxar telas
  para o pacote principal).
- Nenhuma das quatro telas (`ProductList`, `AddProduct`, `Home`, `Layout`) importa `supabase`.

**Mudanças visíveis (para o PR):**
- Fornecedores no Adicionar produto aparecem em ordem alfabética (vêm de `useInventory().suppliers`).
- Contadores da Home buscam em paralelo e usam os padrões do react-query (atualizam ao voltar o
  foco para a aba).
- Salvar categorias do menu invalida ao terminar (`onSettled`), então qualquer falha na exclusão
  (por exemplo salvar sem categorias) volta às categorias do banco sem recarregar a página.

**Verificação:**
- `npx tsc --noEmit -p tsconfig.app.json`: 0 erros novos (apenas os 25 antigos de `MindMapNodes` /
  `ITProjectMindMap`).
- `npx eslint`: 0 erros/warnings nos módulos novos e em `AddProduct`; nenhum problema novo nas
  outras telas tocadas.
- `npm test`: 295 arquivos, 3680 testes passando (11 novos nesta issue).
- `npm run build`: build limpo, telas continuam carregadas sob demanda.
- `npm run dev` contra o banco de teste (`eqzqkztgzcngnxmihdom`), logado como administrador (`TESTE`):
  - `/add-product`: categorias começando por Uso Geral + lista do catálogo; fornecedores em ordem
    alfabética; cadastrado `Produto Teste Issue 06` (`TST-ISSUE06-001`, quantidade 0, mínimo 0).
  - `/products` (sem recarregar): produto apareceu como `Estoque Baixo`; filtro de categorias
    listou todas; edição do lote para `L06B` gravou com motivo e fechou o modal sem erro.
  - `/` (Home, sem recarregar): `Estoque Baixo` subiu de `169` para `170`.
  - Editor de categorias do menu: criada `NOVA CATEGORIA`, salva, confirmada ao reabrir, removida
    e salva de volta ao estado original.
  - Importação CSV com código repetido (`TST-ISSUE06-001`) e novo (`TST-ISSUE06-002`): pulou o
    repetido e importou só o novo (`Todos` foi de 299 para 300).
  - Os dois produtos de teste foram excluídos pela tela de Produtos e `Estoque Baixo` na Home
    voltou a `169`.
