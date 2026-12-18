# 03: Modo Tabela Colaborador no Gerador de Orçamento (consulta e carrinho)

**What to build:** quem tem a permissão nova "Usar Tabela Colaborador" abre o Gerador de Orçamento no modo **Tabela Colaborador**. Pode buscar exames por nome ou TUSS, ver o **Valor colaborador** ao lado do preço Particular e montar o carrinho com o total pelo valor colaborador, sem desconto automático por volume. O valor é calculado no servidor com o custo do Controle de Custos e os parâmetros da issue 02. Exames sem valor (sem custo, custo ≥ particular ou pouca vantagem) aparecem como "consultar a gestão", com o motivo, e não podem ser adicionados ao carrinho. Exames de uso interno aparecem normalmente nesse modo.

Ver `.scratch/tabela-colaborador/spec.md` → "Regra de preço", "Lista do modo colaborador", "Permissão" e "Tela e PDF".

**Blocked by:** 01 (Marcação de uso interno), 02 (Parâmetros da Tabela Colaborador)

**Status:** done (implementada em f90b495, 27/11/2026; migration `20261127150000_atendimento_tabela_colaborador_permissao.sql` aplicada em produção (conferido em 27/11/2026), não no projeto de teste; tela não conferida no navegador)

- [x] Módulo de domínio puro com a regra: custo ÷ fator, arredondado em centavos (meio para cima, sem erro de ponto flutuante: 19,6565… → 19,66 e x,xx5 sobe); checagens na ordem sem custo (custo ausente **ou zero**: no cadastro o custo nunca é nulo, o padrão é 0) → custo ≥ particular → pouca vantagem (valor arredondado ÷ particular ≥ limite) → ok; sem preço Particular, as duas checagens com o particular são puladas
- [x] Testes da regra: custo 9,73 com os parâmetros iniciais → 19,66; custo 0 → sem custo; cada um dos três motivos; limite exato conta como pouca vantagem; sem particular → disponível; mudar parâmetro muda o valor
- [x] Chave `canUseTabelaColaborador` ("Usar Tabela Colaborador", grupo Atendimento), com migration de seed só para o cargo Administrador; o teste de permissões existente cobre a chave nova
- [x] O menu Atendimento (a área e o item do Gerador no menu lateral) e a rota protegida do Gerador aparecem para quem tem `canUseGeradorOrcamento` ou `canUseTabelaColaborador`. Com só a chave do colaborador, entra direto no modo colaborador; com as duas, alterna entre "Particular" e "Colaborador"; com só a do particular, o modo colaborador não aparece
- [x] Rota nova na área Atendimento devolve a lista do modo colaborador: valida o JWT e `canUseTabelaColaborador` e recusa sem a permissão, no padrão das rotas da área (a regra de autorização do Atendimento ganha a checagem da chave nova). A rota é registrada no dispatcher da área **e** no servidor de dev
- [x] A lista é montada pelo mesmo módulo da lista de preços do Gerador, com a opção de modo colaborador. Entram os exames com custo ou com preço Particular, incluindo os de uso interno. Cada item traz TUSS, nome, preço Particular (ou nulo) e o resultado da regra. Exame de uso interno sai sempre com preço Particular nulo, mesmo que o TUSS dele tenha linha Particular, e por isso não passa pelas checagens que comparam com o particular; o custo vem só com `canViewGeradorOrcamentoCustos`. Não vêm convênios que atendem nem elegibilidade ao desconto
- [x] Os parâmetros são lidos a cada montagem: alterar na aba da issue 02 vale na próxima consulta
- [x] Testes da montagem (Supabase falso): exame interno aparece no modo colaborador; exame interno cujo TUSS tem linha Particular sai com preço Particular nulo e disponível; cada item traz a regra aplicada com os parâmetros gravados; sem a permissão de custos, nenhum item traz custo (as colunas de custo são lidas para a regra, mas o custo não sai do servidor; ver Comments); o modo particular não muda
- [x] Na tela, o desconto automático por volume fica desligado no modo colaborador e o total é a soma dos valores colaborador × quantidade
- [x] Itens indisponíveis mostram "consultar a gestão" com o motivo, sem botão de adicionar
- [x] CONTEXT.md, seção Atendimento: termos **Tabela Colaborador**, **Valor colaborador** e **Exame de uso interno**

## Comments

- 27/11/2026 (implementação): no modo colaborador, as colunas de custo de `custo_exames` **são lidas** mesmo sem `canViewGeradorOrcamentoCustos`, porque a regra do Valor colaborador precisa do custo; o custo só não sai do servidor (nenhum item traz a chave `custo`). O "nem são lidas" do checklist vale para o modo particular, que segue igual. PDF (04) e pedido médico (05) ainda não têm versão colaborador: o modo colaborador não mostra esses botões.
