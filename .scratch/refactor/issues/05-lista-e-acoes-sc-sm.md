# 05: Lista e ações de SC/SM

**What to build:** a gestão de Solicitações (SC e SM) deixa de consultar o banco direto.
Quem usa a tela não percebe diferença: listar, filtrar, ver a previsão de entrega, abrir a
assinatura de quem retirou, aprovar, rejeitar e dar baixa no estoque continuam iguais. As
travas contra baixa duplicada continuam lendo o dado fresco do banco na hora da baixa,
nunca do cache. É o primeiro passo da issue 24, que divide a tela.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] **Categorias de produto** por hook com cache. Hoje a tela baixa a categoria de todos
      os produtos para tirar a lista sem repetição; o hook pode continuar assim, mas a lista
      passa a ser compartilhada com quem mais precisar (issue 06).
- [ ] **Previsão de entrega** por hook com cache. O cálculo a partir das cotações
      aprovadas já é função pura; continua sendo.
- [ ] **Assinatura de quem retirou** buscada só quando se clica para ver (a lista não traz
      a assinatura, que é pesada), por uma função de serviço ou por consulta sob demanda.
- [ ] **Período de solicitações** pelo hook da issue 01 (já feito lá).
- [ ] **Travas contra baixa duplicada e leitura dos itens na finalização** por funções de
      serviço que vão sempre ao banco: status atual, assinatura, movimentações já
      registradas e itens da solicitação. Não podem usar dado em cache.
- [ ] **Identificação do EPI dos produtos** na finalização da SM continua lida direto do
      cadastro, na hora, por função de serviço.
- [ ] A lista principal e as ações continuam vindo do hook de estoque e solicitações (que
      só muda na issue 15).
- [ ] A tela não chama o banco direto.
- [ ] Roteiro no banco de teste: criar SC e SM, aprovar, rejeitar, gerar cotação a partir
      da solicitação, ver a previsão de entrega, dar baixa com assinatura e tentar dar a
      mesma baixa de novo (precisa ser barrada).
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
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
