# 02: Parâmetros da Tabela Colaborador no Controle de Custos

**What to build:** o Controle de Custos ganha uma aba "Tabela Colaborador" com os parâmetros da regra do **Valor colaborador**: as duas parcelas do fator (hoje "Parcela A" com 48% e "Parcela B" com 2,5%), o fator resultante calculado na tela (hoje 0,495) e o limite de pouca vantagem (hoje 90%). Quem gerencia o Controle de Custos edita os valores e os rótulos das parcelas. Quem só visualiza o Controle de Custos vê os valores sem poder editar. Valores inválidos são recusados.

Ver `.scratch/tabela-colaborador/spec.md` → "Parâmetros da regra".

**Blocked by:** None (can start immediately)

**Status:** done (implementada em 08a3a4c, 27/11/2026; migration `20261127140000_custo_tabela_colaborador_parametros.sql` aplicada em produção (conferido em 27/11/2026), não no projeto de teste; tela não conferida no navegador)

- [x] Migration cria uma tabela de configuração com uma linha só: parcela A, parcela B, limite de pouca vantagem, rótulos das duas parcelas, e quem alterou e quando. A linha já vem com 48, 2,5, 0,9, "Parcela A" e "Parcela B"
- [x] Restrições no banco: parcelas ≥ 0 e somando menos de 100 (fator > 0); limite entre 0 e 1; não dá para criar uma segunda linha
- [x] RLS no padrão das tabelas custo_*: leitura para `canViewControleCustos` ou `canManageControleCustos`; escrita só para `canManageControleCustos`
- [x] Aba "Tabela Colaborador" no Controle de Custos mostrando parcelas, rótulos, fator resultante (atualizado enquanto se digita) e limite, com a data e o autor da última alteração
- [x] Sem `canManageControleCustos`, os campos ficam só leitura
- [x] A tela recusa valores inválidos com mensagem, antes de salvar
- [x] Teste de domínio do cálculo do fator a partir das parcelas, e da validação dos parâmetros

## Comments

- 27/11/2026: implementada em `08a3a4c`. Decisão: o limite de pouca vantagem aceita de mais de 0% até 100% (0 é recusado no banco e na tela), porque com 0% todo exame com preço Particular iria para "consultar a gestão". A migration ainda não foi rodada em banco.
