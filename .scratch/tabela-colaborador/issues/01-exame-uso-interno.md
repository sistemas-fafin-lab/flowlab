# 01: Marcação "Uso interno (só Tabela Colaborador)" no exame

**What to build:** no cadastro de exames do Controle de Custos, quem gerencia o Controle de Custos pode marcar um exame como **Exame de uso interno** ("Uso interno (só Tabela Colaborador)"). A lista de exames mostra um marcador nos exames marcados. Exame marcado deixa de aparecer no Gerador de Orçamento particular (busca, carrinho, leitura do pedido médico), na integração da Tabela Particular e na Conferência de cobertura. Os exames que não estão marcados continuam exatamente como hoje.

Ver `.scratch/tabela-colaborador/spec.md` → "Marcação de uso interno".

**Blocked by:** None (can start immediately)

**Status:** done (implementada em 87f9170, 27/11/2026; migration `20261127120000_custo_exames_uso_interno.sql` aplicada em produção (conferido em 27/11/2026), não no projeto de teste; tela não conferida no navegador)

- [x] Migration adiciona ao cadastro de exames do Controle de Custos (custo_exames) uma coluna booleana de uso interno, padrão falso, com comentário explicando o uso
- [x] O formulário de exame do Controle de Custos tem o campo "Uso interno (só Tabela Colaborador)", editável só por quem tem `canManageControleCustos`
- [x] A lista de exames do Controle de Custos mostra um marcador nos exames de uso interno
- [x] A montagem da lista de preços do Gerador particular e da integração da Tabela Particular deixa de fora os exames de uso interno (inclusive quando dividem o TUSS com um exame que não é interno: só o interno sai)
- [x] A Conferência de cobertura e a leitura do pedido médico do modo particular não listam exames de uso interno (as duas usam a mesma lista de preços, então sai de graça; o teste confirma)
- [x] Testes da montagem da lista de preços (Supabase falso, só comportamento observável): o exame interno não aparece; o exame não interno com o mesmo TUSS continua aparecendo; para exames não internos, a resposta é idêntica à atual
- [x] Os testes existentes do Controle de Custos e do Gerador continuam passando
