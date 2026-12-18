# 05: Leitura do pedido médico por IA no modo colaborador

**What to build:** no modo Tabela Colaborador, o usuário pode enviar o pedido médico para leitura por IA, como no Gerador particular. Os exames reconhecidos que têm valor colaborador entram no carrinho. Os reconhecidos que estão como "consultar a gestão" aparecem numa lista à parte, com o motivo. Os não reconhecidos aparecem como hoje.

Ver `.scratch/tabela-colaborador/spec.md` → "Tela e PDF".

**Blocked by:** 03 (Modo Tabela Colaborador no Gerador de Orçamento)

**Status:** done (implementada em be2a595 + 32ac637, 27/11/2026; tela não conferida no navegador)

- [x] A rota de leitura do pedido médico (no servidor) recebe o modo (particular ou colaborador). No modo colaborador exige `canUseTabelaColaborador`; no particular continua exigindo `canUseGeradorOrcamento`
- [x] O casamento dos exames lidos acontece no servidor, como hoje, contra a lista do modo pedido: no colaborador, a lista do modo colaborador (com os exames de uso interno); no particular, a lista particular (já sem eles, pela issue 01)
- [x] A resposta do modo colaborador traz, para cada exame casado, o resultado da regra (valor ou motivo)
- [x] Exames disponíveis entram no carrinho; os indisponíveis vão para uma lista à parte "consultar a gestão", com o motivo, e não entram no carrinho
- [x] Testes da rota de leitura (no modelo dos testes atuais dela, com a IA e o Supabase falsos): permissão por modo; exame interno casa só no modo colaborador; exame indisponível volta com o motivo
- [x] Teste de domínio da tela separando disponíveis (entram no carrinho) e indisponíveis (lista à parte)
