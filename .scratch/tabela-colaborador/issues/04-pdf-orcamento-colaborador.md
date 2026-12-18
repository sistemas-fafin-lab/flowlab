# 04: PDF "Orçamento – Tabela Colaborador"

**What to build:** no modo Tabela Colaborador, o usuário informa o nome do colaborador e gera o PDF "Orçamento – Tabela Colaborador", com os exames do carrinho, as quantidades, o valor colaborador de cada um e o total. O PDF não traz custo, margem nem "Valor com Desconto", e não fica guardado no sistema. O PDF interno de custo × venda × margem não aparece nesse modo.

Ver `.scratch/tabela-colaborador/spec.md` → "Tela e PDF".

**Blocked by:** 03 (Modo Tabela Colaborador no Gerador de Orçamento)

**Status:** done (implementada em b435634, 27/11/2026; tela não conferida no navegador)

- [x] Campo obrigatório "Nome do colaborador" no modo colaborador; sem ele, não dá para gerar o PDF
- [x] O PDF reaproveita o layout comum dos PDFs do Gerador, com o título "Orçamento – Tabela Colaborador" e o nome do colaborador
- [x] Lista exames, quantidades, valor colaborador por exame e total; não tem custo, margem, desconto nem "Valor com Desconto"
- [x] O botão do PDF interno não aparece no modo colaborador, mesmo para quem tem `canViewGeradorOrcamentoCustos`
- [x] Casos novos no teste de PDF do cliente que já existe: título, nome do colaborador, total e ausência de "Valor com Desconto" e de custo
