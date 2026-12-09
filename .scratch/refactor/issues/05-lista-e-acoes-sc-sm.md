# 05: Lista e ações de SC/SM

**What to build:** a gestão de Solicitações (SC e SM) deixa de consultar o banco direto.
Quem usa a tela não percebe diferença: listar, filtrar, ver a previsão de entrega, abrir a
assinatura de quem retirou, aprovar, rejeitar e dar baixa no estoque continuam iguais. As
travas contra baixa duplicada continuam lendo o dado fresco do banco na hora da baixa,
nunca do cache. É o primeiro passo da issue 24, que divide a tela.

**Blocked by:** 01

**Status:** done (na branch `refactor/plano-arquitetura`, 09/12/2026; falta ir ao ar; a previsão de entrega não foi vista na tela, ver Comments)

- [x] **Categorias de produto** por hook com cache. Hoje a tela baixa a categoria de todos
      os produtos para tirar a lista sem repetição; o hook pode continuar assim, mas a lista
      passa a ser compartilhada com quem mais precisar (issue 06).
- [x] **Previsão de entrega** por hook com cache. O cálculo a partir das cotações
      aprovadas já é função pura; continua sendo.
- [x] **Assinatura de quem retirou** buscada só quando se clica para ver (a lista não traz
      a assinatura, que é pesada), por uma função de serviço ou por consulta sob demanda.
- [x] **Período de solicitações** pelo hook da issue 01 (já feito lá).
- [x] **Travas contra baixa duplicada e leitura dos itens na finalização** por funções de
      serviço que vão sempre ao banco: status atual, assinatura, movimentações já
      registradas e itens da solicitação. Não podem usar dado em cache.
- [x] **Identificação do EPI dos produtos** na finalização da SM continua lida direto do
      cadastro, na hora, por função de serviço.
- [x] A lista principal e as ações continuam vindo do hook de estoque e solicitações (que
      só muda na issue 15).
- [x] A tela não chama o banco direto.
- [x] Roteiro no banco de teste: criar SC e SM, aprovar, rejeitar, gerar cotação a partir
      da solicitação, ver a previsão de entrega, dar baixa com assinatura e tentar dar a
      mesma baixa de novo (precisa ser barrada).
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Pesquisa (09/Dez/2026)

**De onde vêm os dados hoje.** A lista principal (solicitações, produtos, fornecedores e
locais) já vem do hook central de estoque e solicitações, que usa o cache caseiro. As
consultas diretas da tela são seis, de três naturezas:

| Consulta | Natureza | Destino |
|---|---|---|
| Categorias de produto | leitura de lista | hook com cache |
| Previsão de entrega (cotações aprovadas, com aprovações, propostas e prazos) | leitura de lista | hook com cache |
| Período de solicitações | leitura de configuração | hook da issue 01 |
| Assinatura de quem retirou | leitura pontual, pesada | sob demanda |
| Status, assinatura e movimentações antes da baixa; status e itens na confirmação | trava contra duplicidade | serviço, sempre fresco |
| Identificação do EPI dos produtos dos itens | cópia no momento da entrega | serviço, sempre fresco |

**Por que as travas não podem usar cache.** A baixa no estoque confere três vezes se a
solicitação já foi processada: no estado da tela, no banco antes de abrir o modal e de
novo no banco ao confirmar ("já foi processada por outro usuário"). Se essas leituras
viessem do cache, dois estoquistas poderiam dar baixa na mesma solicitação.

**Fora desta issue (comportamento de hoje, mantido).** A baixa é uma sequência de passos
feita pelo navegador (conferir, atualizar a solicitação, registrar as movimentações), sem
transação no banco. Duas baixas quase simultâneas ainda podem passar entre a conferência
e a gravação. Resolver exige uma função no banco e muda comportamento; se for prioridade,
vira issue própria.

**Termos do glossário:** Identificação do EPI (cópia na entrega; uma troca de CA no
cadastro depois não altera a entrega), EPI.

## Comments

**09/Dez/2026 — feito.**
- **Categorias de produto:** módulo novo `src/modules/produtos`, hook `useCategoriasDeProduto`,
  chave `['produtos', 'categorias']`, para a issue 06 reaproveitar. A lista sem repetição é a regra
  pura `categoriasDistintas` (3 testes).
- **Previsão de entrega:** `usePrevisaoDeEntrega` em `src/modules/solicitacoes`, chave
  `['solicitacoes', 'previsao-de-entrega']`; o cálculo continua em `computeRequestDeliveryForecast`.
  Antes a tela buscava de novo sempre que a lista mudava. Para não mudar isso, o hook recebe a
  lista e invalida a chave quando ela muda: é uma ponte até a lista e as cotações passarem para o
  react-query (issues 15, 22 e 23), quando as mutações invalidam a chave.
- **Baixa no estoque:** `services/baixa.ts`, sempre no banco: `lerSituacaoParaBaixa` (status,
  assinatura e movimentações) com a regra pura `motivoParaBarrarBaixa` (5 testes),
  `lerSolicitacaoNaConfirmacao`, `lerIdentificacaoEpiDosProdutos` e `gravarRetirada`, que só grava
  se o status ainda pode ser finalizado, como antes. Não é mutação do react-query porque a lista
  ainda vem do useInventory; muda na issue 15.
- **Assinatura de quem retirou:** `lerAssinaturaDeQuemRetirou`, buscada só ao clicar.
- **Avisos por e-mail** (nova solicitação e SC rejeitada) foram para `services/avisos.ts`, sem
  mudança. Assim a tela não importa mais o `supabase`.

**Mudanças visíveis (para o PR):**
- Um produto sem categoria não aparece mais como uma opção vazia no filtro de categoria.
- Se a conferência antes da baixa falhar por um erro inesperado, a mensagem passa a ser "Erro ao
  verificar status da solicitação." (antes, "Erro ao verificar solicitação. Tente novamente.").
- A conferência antes da baixa lê as movimentações sempre, mesmo quando já barraria pelo status.
  O resultado é o mesmo; é só uma leitura a mais.
- Padrões do react-query (ADR 0002): categorias e previsão também buscam de novo ao voltar o foco
  para a aba.

**Verificação:** typecheck com os 25 erros antigos e nenhum novo; lint sem problema novo (os 7 da
tela já existiam); suíte com 293 arquivos e 3669 testes. No `npm run dev` contra o banco de teste
(`eqzq…`):
- Lista, filtro de categoria e assinatura de quem retirou (REQ681) aparecem, cada uma pela sua busca.
- SM REQ687 criada, aprovada e baixada com assinatura.
- Duas abas na SM REQ688: a aba B abriu a baixa e a aba A finalizou. A confirmação da aba B foi
  barrada ("já foi processada por outro usuário"). Na lista desatualizada da aba B, "Finalizar"
  foi barrado de novo ("já foi concluída anteriormente"). Ficou uma movimentação por solicitação.
- SC REQ689 aprovada, com cotação gerada a partir dela. SC REQ690 rejeitada com motivo; o aviso
  `sc-rejected` saiu.
- Ao criar a SM REQ691, a previsão foi buscada de novo depois da lista.
- **A previsão de entrega não foi vista na tela:** o banco de teste não tem nenhuma cotação aprovada
  ou convertida em compra. O cálculo tem teste; falta ver na tela com uma cotação aprovada pelo
  fluxo inteiro.
- Achados de antes, fora desta issue: a pesquisa da gestão deixa a tela em branco com item sem nome
  (issue 30). Ao gerar a cotação, convidar os fornecedores dá 400 no banco de teste
  (`quotation_invited_suppliers_status_check`, no `useInventory`), mas a cotação é criada.
- Registros de teste apagados depois do roteiro (SQL rodado no editor do Supabase de teste):
  REQ687 a REQ691, a cotação da REQ689 e as 2 movimentações; o saldo do Detergente 500ml voltou a 38.
  O usuário logado não consegue apagar cotação nem movimentação (a RLS ignora o delete sem erro).
