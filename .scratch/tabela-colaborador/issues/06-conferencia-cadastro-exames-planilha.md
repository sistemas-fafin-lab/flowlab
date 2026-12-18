# 06: Conferir e cadastrar no Controle de Custos os exames da planilha que não batem

**What to build:** trabalho de dados no Controle de Custos, sem código, para que todos os exames da planilha "Tabela Colaboradores" apareçam na Tabela Colaborador. Dos 120 exames da planilha que não casaram com o cadastro pelo nome:

- 94 têm um TUSS que já está ligado a 2 ou mais exames no cadastro, com outro nome. Para cada um, decidir se é o mesmo exame do cadastro (não fazer nada) ou um exame novo (cadastrar).
- 26 não estão no cadastro: 11 com TUSS que tem preço Particular, 10 sem TUSS e 5 sem nada. Cadastrar esses como Exame de uso interno, com o custo da planilha e sem preço Particular.

A lista dos 120, com os nomes que o cadastro usa para cada TUSS, foi gerada na conferência de 26/Nov/2026. Ela traz custos e por isso fica fora do repositório.

Ver `.scratch/tabela-colaborador/spec.md` → "Out of Scope" (trabalho de dados).

**Blocked by:** 01 (Marcação de uso interno)

**Status:** ready-for-human

- [ ] Os 94 com TUSS compartilhado foram conferidos um a um por alguém do Controle de Custos
- [ ] Os exames novos foram cadastrados como uso interno, com o custo da planilha
- [ ] Nenhuma linha de preço Particular foi criada para os exames de uso interno (as que já existem pelo TUSS ficam como estão: o modo colaborador as ignora para exame interno, pela issue 03)
- [ ] Depois do cadastro, os exames aparecem na Tabela Colaborador e não aparecem no Gerador particular
