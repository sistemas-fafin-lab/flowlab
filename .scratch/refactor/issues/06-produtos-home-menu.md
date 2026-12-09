# 06: Produtos, Home e menu

**What to build:** a Lista de produtos, o Adicionar produto, os cartões da Home e as
categorias do menu deixam de consultar o banco direto. Quem usa não percebe diferença:
filtros, importação por planilha, cadastro, contadores da Home e o editor de categorias do
menu continuam iguais. A Home lê os contadores por hooks; ao voltar para ela depois de
cadastrar um produto, o cartão já mostra o número novo (como hoje, porque a Home busca ao
abrir).

**Blocked by:** 01, 05

**Status:** ready-for-agent

- [ ] **Categorias de produto** na Lista e no Adicionar produto pelo `useCategoriasDeProduto`
      da issue 05 (chave `['produtos', 'categorias']`). No Adicionar produto a lista continua
      começando por `general`; cadastrar um produto invalida a chave.
- [ ] **Fornecedores do Adicionar produto** pela lista que o hook de estoque já carrega
      (`useInventory().suppliers`), em vez de uma segunda busca. Mudança visível: a lista fica
      em ordem alfabética (hoje vem na ordem do banco).
- [ ] **Importação por planilha** por função de serviço (`importarProdutos`): ler os códigos
      que já existem, inserir os novos e dar a entrada inicial no estoque principal, como hoje.
      A montagem das linhas (normalizar colunas, campos obrigatórios, data serial do Excel,
      pular código repetido) vira função pura com teste.
- [ ] **Quem alterou** na edição do produto continua vindo da sessão
      (`user_metadata.full_name`, senão e-mail), por função de serviço ou pelo contexto de
      autenticação, sem mudar o texto gravado no histórico.
- [ ] **Contadores da Home** por hook com chave da área (`['home', 'contadores', departamento]`
      ou uma chave por contador): solicitações pendentes, aprovadas em 30 dias, pendentes do
      departamento, produtos com estoque baixo e vencendo em 30 dias. As datas de corte saem
      de função pura com teste.
- [ ] **Categorias do menu** (`module_categories`) por hook e mutação, em `Layout`: ler,
      salvar (upsert de cada categoria e exclusão das que saíram) e invalidar no sucesso. Sem
      linha na tabela ou com erro, o menu usa as categorias padrão, como hoje.
- [ ] Nenhuma das quatro telas importa `supabase`.
- [ ] Conferir: cadastrar um produto, ver na Lista sem recarregar e, ao abrir a Home, o
      cartão de estoque baixo com o número novo (produto com quantidade 0 e mínimo 0 nasce
      `low-stock` pelo gatilho do banco). Importar uma planilha com um código repetido.
      Editar as categorias do menu logado como administrador.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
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
