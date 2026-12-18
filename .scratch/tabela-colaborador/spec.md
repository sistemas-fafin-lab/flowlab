# Tabela Colaborador: orçamento de exames para colaboradores no Gerador de Orçamento

Status: ready-for-agent

## Problem Statement

A Qualidade, com validação da Gerência, montou numa planilha Excel ("Tabela
Colaboradores") os valores de exames para colaboradores do laboratório. Hoje
o orçamento de um colaborador é feito à mão: alguém abre a planilha, procura
cada exame, soma e repassa o valor. Isso é:

- lento e sujeito a erro de digitação e de soma;
- inseguro: a planilha circula como arquivo, com custo, margem e preço
  particular de todos os exames, para quem a tiver em mãos;
- desatualizado por natureza: o valor colaborador sai do custo do exame, mas
  a planilha congela o custo do dia em que foi feita. Na conferência com o
  Controle de Custos, 81 exames da planilha já estavam com custo diferente do
  cadastro (alguns muito: Anti-GAD R$ 195,43 na planilha × R$ 49,48 no
  cadastro);
- inconsistente: a planilha declara uma regra (custo × 1,15 ou custo + R$ 5,
  arredondado), mas em Análises Clínicas, Biologia Molecular e Citologia os
  valores seguem outra (custo ÷ 0,495), e só Patologia e Imuno-histoquímica
  usam a declarada.

Além disso, 120 exames da planilha não estão no Controle de Custos com o
mesmo nome — a maioria (94) existe lá com outro nome sob o mesmo TUSS, e 26
não existem de fato. Alguns desses exames só fazem sentido para colaborador e
não devem aparecer no orçamento do cliente particular.

## Solution

Um modo **Tabela Colaborador** dentro do **Gerador de Orçamento** (área
Atendimento), com acesso restrito por uma permissão própria. Ele funciona
como o Gerador já funciona para o cliente particular — busca, carrinho, total
e PDF — mas o preço de cada exame é o **valor colaborador**, calculado na
hora a partir do custo cadastrado no **Controle de Custos**:

- **Valor colaborador = custo ÷ fator**, com fator = (100 − 48 − 2,5) / 100
  = 0,495, arredondado para centavos, igual para todos os setores.
- O exame fica **sem valor colaborador** ("consultar a gestão") quando não tem
  custo, quando o custo é maior ou igual ao preço Particular, ou quando o
  valor colaborador chega a 90% ou mais do preço Particular (pouca vantagem).
  Exame sem preço Particular não passa pela checagem dos 90%.
- O desconto automático por volume não se aplica.
- O PDF sai como "Orçamento – Tabela Colaborador", com o nome do colaborador,
  sem custo nem margem, e não fica guardado.

O Controle de Custos ganha:

- uma aba com os **parâmetros da regra** (as duas parcelas do fator e o
  limite de pouca vantagem), editável por quem gerencia o Controle de Custos.
  Mudou o parâmetro, todos os valores colaborador mudam na próxima consulta;
- no cadastro do exame, a marcação **"Uso interno (só Tabela Colaborador)"**.
  Exame marcado sai do Gerador particular, da integração da Tabela Particular
  e da Conferência de cobertura, e só aparece no modo colaborador.

A planilha deixa de ser fonte de valores: ela só deu a regra. Os valores
vêm do cadastro, que é a fonte correta.

## User Stories

### Acesso

1. Como pessoa autorizada da Qualidade/Gerência, quero acessar a Tabela
   Colaborador dentro do Gerador de Orçamento com meu login do flowlab, para
   não depender de uma planilha solta.
2. Como administrador, quero uma permissão própria "Usar Tabela Colaborador"
   no grupo Atendimento da tela de cargos, para dar acesso só a quem a
   Gerência autorizar.
3. Como administrador, quero que só o cargo Administrador receba essa
   permissão por padrão, para que ninguém ganhe acesso sem uma decisão
   explícita.
4. Como atendente com acesso só ao Gerador particular, quero não ver o modo
   Tabela Colaborador, para que os valores de colaborador não vazem para o
   atendimento comum.
5. Como pessoa com a permissão da Tabela Colaborador mas sem a do Gerador
   particular, quero conseguir usar o modo colaborador mesmo assim, para que
   uma permissão não dependa da outra.
6. Como usuário sem permissão que abre o endereço direto da Tabela
   Colaborador, quero ser barrado como nas outras telas protegidas, para que
   o acesso não dependa de esconder o link.
7. Como usuário sem permissão que chama a rota de preços colaborador
   diretamente, quero receber recusa do servidor, para que a restrição valha
   também fora da tela.
8. Como usuário da Tabela Colaborador sem a permissão de ver custos do
   Gerador, quero não receber custo nem margem em lugar nenhum (tela, PDF,
   resposta do servidor), para que o custo continue restrito a quem já o via.

### Consulta e orçamento

9. Como usuário da Tabela Colaborador, quero buscar exames por nome ou TUSS,
   como no Gerador particular, para achar o exame rápido.
10. Como usuário da Tabela Colaborador, quero ver o valor colaborador de cada
    exame no resultado da busca, para responder na hora quanto custa.
11. Como usuário da Tabela Colaborador, quero ver também o preço particular
    ao lado do valor colaborador, para mostrar ao colaborador a vantagem.
12. Como usuário da Tabela Colaborador, quero adicionar exames ao carrinho e
    ajustar quantidades, como no Gerador particular, para montar o orçamento
    completo.
13. Como usuário da Tabela Colaborador, quero ver o total do carrinho pelo
    valor colaborador, para fechar o orçamento sem conta manual.
14. Como usuário da Tabela Colaborador, quero que nenhum desconto automático
    por volume seja aplicado, porque o valor colaborador já é o preço com
    desconto.
15. Como usuário da Tabela Colaborador, quero informar o nome do colaborador
    e gerar o PDF "Orçamento – Tabela Colaborador", para entregar o orçamento
    formalizado.
16. Como usuário da Tabela Colaborador, quero que o PDF não mostre custo nem
    margem, para que possa ser entregue ao colaborador.
17. Como usuário da Tabela Colaborador, quero poder enviar o pedido médico
    para leitura por IA, como no Gerador particular, para montar o carrinho
    sem digitar exame por exame.

### Exames sem valor colaborador

18. Como usuário da Tabela Colaborador, quero que um exame sem custo
    cadastrado apareça marcado "consultar a gestão", sem valor, para não
    passar um preço inventado.
19. Como usuário da Tabela Colaborador, quero que um exame cujo custo é maior
    ou igual ao preço particular apareça "consultar a gestão", para não
    vender abaixo do custo nem acima do particular.
20. Como usuário da Tabela Colaborador, quero que um exame cujo valor
    colaborador chega ao limite de pouca vantagem (90% do particular) apareça
    "consultar a gestão", para que esses casos passem pela gestão.
21. Como usuário da Tabela Colaborador, quero não conseguir pôr no carrinho um
    exame "consultar a gestão", para que o total nunca inclua um item sem
    preço aprovado.
22. Como usuário da Tabela Colaborador, quero que um exame com custo mas sem
    preço particular apareça com o valor colaborador normalmente, porque não
    há particular com que comparar.

### Parâmetros da regra (Controle de Custos)

23. Como gestor do Controle de Custos, quero uma aba com os parâmetros da
    Tabela Colaborador, para ajustar a regra sem pedir mudança de código nem
    nova planilha.
24. Como gestor do Controle de Custos, quero editar as duas parcelas do fator
    (hoje "Parcela A" 48% e "Parcela B" 2,5%) e ver o fator resultante, para
    entender o que estou mudando.
25. Como gestor do Controle de Custos, quero editar o limite de pouca
    vantagem (hoje 90%), para decidir a partir de quando um exame vai para a
    gestão.
26. Como gestor do Controle de Custos, quero que uma mudança de parâmetro
    passe a valer na próxima consulta da Tabela Colaborador, para não ter que
    recalcular nada à mão.
27. Como gestor do Controle de Custos, quero que parâmetros inválidos (fator
    menor ou igual a zero, limite fora de 0–100%) sejam recusados, para não
    quebrar todos os preços de uma vez.
28. Como pessoa que só visualiza o Controle de Custos, quero ver os
    parâmetros sem poder editá-los, para acompanhar a regra vigente.
29. Como gestor do Controle de Custos, quero que a regra venha com os
    parâmetros da planilha aprovada (48%, 2,5%, 90%) já cadastrados, para
    que a Tabela Colaborador funcione no primeiro dia.
30. Como gestor do Controle de Custos, quero trocar depois os nomes
    provisórios "Parcela A" e "Parcela B" pelos nomes reais, quando a
    Gerência confirmar o que são.

### Exames de uso interno

31. Como gestor do Controle de Custos, quero marcar um exame como "Uso
    interno (só Tabela Colaborador)", para cadastrar exames que só são
    oferecidos a colaboradores.
32. Como atendente do Gerador particular, quero não ver exames de uso
    interno na busca, para não orçá-los a um cliente.
33. Como app externo da integração da Tabela Particular, quero não receber
    exames de uso interno, para que a lista pública não mude.
34. Como atendente, quero que a Conferência de cobertura ignore exames de uso
    interno, para que eles não apareçam como "não coberto" no particular.
35. Como usuário da Tabela Colaborador, quero ver os exames de uso interno
    junto dos demais, com o valor colaborador calculado pela mesma regra.
36. Como gestor do Controle de Custos, quero ver na lista de exames quais
    estão marcados como uso interno, para conferir o cadastro.
37. Como gestor do Controle de Custos, quero que só quem gerencia o Controle
    de Custos possa marcar ou desmarcar o uso interno.

## Implementation Decisions

### Regra de preço (módulo de domínio puro)

- Um módulo de domínio puro calcula o valor colaborador de um exame. Entrada:
  custo (número ou ausente), preço Particular (número ou ausente) e os
  parâmetros da regra. Saída: ou um valor, ou "indisponível" com o motivo.
  Formato da decisão:

  ```ts
  type ParametrosTabelaColaborador = {
    parcelaA: number;          // % (hoje 48)
    parcelaB: number;          // % (hoje 2,5)
    limitePoucaVantagem: number; // fração (hoje 0,9)
  };
  type PrecoColaborador =
    | { disponivel: true; valor: number }
    | { disponivel: false; motivo: 'sem_custo' | 'custo_maior_ou_igual_particular' | 'pouca_vantagem' };
  ```

- "Sem custo" é custo ausente ou zero: no cadastro o custo nunca é nulo
  (o padrão é 0).
- Ordem das checagens, a mesma da coluna Status da planilha: sem custo →
  custo ≥ particular → pouca vantagem (valor ÷ particular ≥ limite) → ok.
  Sem preço Particular, as duas checagens que comparam com o particular são
  puladas.
- fator = (100 − parcelaA − parcelaB) / 100; valor = custo ÷ fator,
  arredondado para centavos (meio para cima). A checagem de pouca vantagem
  usa o valor já arredondado.
- Custo = custo direto + custo indireto do exame, o mesmo "custo" que o
  Gerador já usa. Hoje o custo indireto está zerado nos exames conferidos;
  o fator é o que cobre o indireto.
- A regra é a mesma para os cinco setores; não há parâmetro por setor.
- Essa regra é usada no servidor para montar a lista do modo colaborador. O
  navegador recebe valores prontos, nunca o custo (salvo para quem tem a
  permissão de ver custos).

### Parâmetros da regra

- Uma tabela nova de configuração, com uma linha só, guarda parcela A,
  parcela B, limite de pouca vantagem, os rótulos das duas parcelas (hoje
  "Parcela A" e "Parcela B") e quem/quando alterou por último. Uma
  migration cria a linha com 48, 2,5 e 0,9.
- Leitura: quem tem a permissão de visualizar ou de gerenciar o Controle de
  Custos, e o servidor (para montar a lista colaborador). Escrita: só quem
  tem a permissão de gerenciar o Controle de Custos. A RLS segue o padrão
  das tabelas custo_* (gerenciar implica ver).
- Validação no banco e na tela: fator > 0 (parcelas somando menos de 100) e
  limite maior que 0 e até 1 (0% mandaria todo exame com preço Particular
  para "consultar a gestão"; decidido em 27/11/2026).

### Marcação de uso interno

- Coluna nova booleana no cadastro de exames do Controle de Custos
  (custo_exames), padrão falso: "Uso interno (só Tabela Colaborador)".
- Editável no formulário de exame do Controle de Custos e visível como
  marcador na lista de exames, por quem gerencia o Controle de Custos.
- A montagem da lista de preços que hoje alimenta o Gerador particular e a
  integração da Tabela Particular passa a deixar de fora os exames de uso
  interno. Com isso eles também saem da Conferência de cobertura, que usa
  essa mesma lista.
- Exames de uso interno são tratados como sem preço Particular. Como o preço
  Particular é ligado ao TUSS, um exame interno pode herdar o preço de um
  TUSS que já tem linha Particular. No modo colaborador, a montagem
  ignora esse preço para exames de uso interno: preço Particular nulo e
  sem a checagem de custo ≥ particular nem de pouca vantagem. Nenhuma linha
  de preço do cadastro é apagada.

### Lista do modo colaborador (servidor)

- Uma rota nova na área Atendimento devolve a lista do modo colaborador,
  validando o JWT e a permissão "Usar Tabela Colaborador" (a recusa segue o
  padrão das rotas da área).
- A lista é montada pelo mesmo módulo que monta a lista de preços do Gerador,
  com uma opção de modo colaborador, para não duplicar o agrupamento por
  TUSS/nome, as exclusões e os valores personalizados. No modo colaborador:
  - entram todos os exames do Controle de Custos com custo cadastrado ou com
    preço Particular, incluindo os de uso interno;
  - cada item traz TUSS, nome, preço Particular (ou nulo), o resultado da
    regra (valor colaborador ou motivo) e, só com a permissão de ver custos
    do Gerador, o custo;
  - não vem o campo de convênios que atendem nem o de elegibilidade ao
    desconto por volume.
- Os parâmetros são lidos a cada montagem, então uma mudança vale na próxima
  consulta.

### Permissão

- Chave nova `canUseTabelaColaborador` ("Usar Tabela Colaborador"), grupo
  Atendimento. Por padrão, só o cargo Administrador a recebe (migration de
  seed, como nas chaves do Atendimento).
- É independente de `canUseGeradorOrcamento`: o menu Atendimento e a rota do
  Gerador aparecem para quem tem qualquer uma das duas. Quem tem só a do
  colaborador entra direto no modo colaborador; quem tem as duas alterna
  entre "Particular" e "Colaborador" no Gerador.
- `canViewGeradorOrcamentoCustos` continua sendo a única chave que libera o
  custo, nos dois modos.

### Tela e PDF

- O modo colaborador reaproveita a busca, o carrinho e a leitura do pedido
  médico do Gerador. As diferenças:
  - o preço é o valor colaborador, mostrado com o preço particular ao lado;
  - itens indisponíveis aparecem com o rótulo "consultar a gestão" e sem
    botão de adicionar;
  - o desconto automático por volume fica desligado;
  - o pedido médico lido por IA só marca no carrinho os exames disponíveis
    e lista os indisponíveis à parte.
- O PDF do orçamento colaborador reaproveita o layout comum dos PDFs do
  Gerador, com o título "Orçamento – Tabela Colaborador", um campo
  obrigatório para o nome do colaborador, os exames, as quantidades, o valor
  colaborador e o total. Sem custo, sem margem e sem "Valor com Desconto".
  Não é guardado.
- O PDF interno de custo × venda × margem não ganha versão colaborador neste
  escopo.

### Domínio

- Termos novos para o CONTEXT.md, seção Atendimento: **Tabela Colaborador**
  (o modo do Gerador de Orçamento para colaboradores do laboratório),
  **Valor colaborador** (custo ÷ fator, pela regra parametrizada) e
  **Exame de uso interno** (exame do Controle de Custos que só aparece na
  Tabela Colaborador). Orçamento continua sendo o documento entregue e não
  guardado; o "Orçamento – Tabela Colaborador" é uma variante dele.

## Testing Decisions

- Um bom teste exercita só o comportamento externo: entra custo/preço/
  parâmetros, sai valor ou motivo; entra um banco simulado, sai a lista que o
  cliente receberia. Nada de testar funções internas, ordem de chamadas ou
  formato intermediário.
- **Ponto de teste 1 — regra de preço (domínio puro).** Casos: valor
  arredondado em centavos (ex.: custo 9,73 → 19,66); cada um dos três motivos
  de indisponibilidade; limite exato (valor igual a 90% do particular →
  pouca vantagem); sem preço Particular → disponível mesmo com valor alto;
  mudança de parâmetro muda o valor; fator derivado das duas parcelas.
  Modelo: os testes de domínio do cálculo do orçamento e do desconto por
  volume no Gerador.
- **Ponto de teste 2 — montagem da lista no servidor.** Com o banco simulado,
  como nos testes atuais da lista de preços do Gerador:
  - exame de uso interno não aparece no modo particular (Gerador e
    integração da Tabela Particular) e aparece no modo colaborador;
  - no modo colaborador, cada item traz o resultado da regra com os
    parâmetros gravados;
  - sem a permissão de custos, nenhum item traz custo. No modo particular a
    coluna de custo nem é lida; no modo colaborador ela é lida, porque o Valor
    colaborador sai do custo, mas o custo não sai do servidor;
  - o modo particular continua devolvendo exatamente o que devolve hoje para
    exames que não são de uso interno.
- **Permissão.** A chave nova entra no teste de permissões existente
  (catálogo de chaves e grupo Atendimento).
- Tela, carrinho e PDF reaproveitam componentes e domínio já testados; a
  variação do PDF colaborador ganha casos no teste de PDF do cliente
  existente (título, nome do colaborador, sem "Valor com Desconto").

## Out of Scope

- **Trabalho de dados**, feito no Controle de Custos fora deste código e em
  paralelo: conferir os 94 exames da planilha que existem no cadastro com
  outro nome sob o mesmo TUSS, e cadastrar os 26 restantes (11 com TUSS que
  tem preço Particular mas não estão em custo_exames, 10 sem TUSS, 5 sem nada)
  como uso interno, com o custo da planilha. A lista dos 120 foi gerada na
  conferência e não fica no repositório, porque traz custos.
- Corrigir os 81 exames com custo divergente: o Controle de Custos está
  correto e prevalece.
- Importar a planilha ou guardar valores colaborador fixos.
- Parâmetros por setor ou por exame, e valor colaborador digitado à mão para
  um exame específico.
- Guardar histórico de orçamentos de colaborador ou vincular o orçamento a um
  cadastro de colaborador do RH.
- PDF interno de custo × venda × margem para o modo colaborador.
- "Colaborador" como fonte pagadora/convênio: avaliado e descartado, porque
  fixaria os valores e exigiria esconder o convênio em vários lugares.

## Further Notes

- **Pendente com a Gerência:** o que são os 48% e os 2,5% do fator. Até lá a
  tela usa "Parcela A" e "Parcela B"; trocar os rótulos é só editar os
  parâmetros.
- **Avisar a Gerência:** a aprovação vale para a regra. Os valores no
  sistema vêm do Controle de Custos e diferem da planilha em 81 exames.
  Patologia e Imuno-histoquímica também mudam, porque passam de custo × 1,15
  para custo ÷ 0,495 (ex.: Imunohistoquímica Geral R$ 345,00 → R$ 605,19).
- Na planilha, com custo ÷ 0,495, 120 dos 502 exames ficavam "REVISAR" (74
  por pouca vantagem). Com os custos do cadastro esse número muda; a tela
  mostra o motivo de cada um.
- Origem do pedido: Qualidade, com a planilha "Tabela Colaboradores.xlsx"
  (abas Resumo e Parâmetros, Análises Clínicas, Biologia Molecular,
  Citologia, Patologia, Imuno-histoquímica e Notas).
