# 09: "Não houve faturamento" no agendamento

**What to build:** pedido da faturista. Alguns convênios ficam no calendário caso haja conta a enviar, mas em certos períodos não há. Quem tem `canManageCalendarioEnvios` encerra o agendamento como **Sem faturamento**, um por vez e com motivo obrigatório. O agendamento continua no calendário (cinza), sai do bloco Atrasados e do contador do menu, e a sugestão do mês não o refaz. Pode ser desfeito. Se a confirmação automática encontrar um lote do convênio na janela, o agendamento passa a enviado sozinho (o "sem faturamento" é limpo e fica no histórico).

**Blocked by:** 07 (confirmação automática pelo backup).

**Status:** done (falta o deploy do código)

- [x] Migration `20261217180000_fat_envio_sem_faturamento.sql`: colunas `sem_faturamento_motivo`, `_por`, `_por_nome`, `_em` (quem e quando por trigger); CHECK enviado × sem faturamento; marcar enviado (à mão ou pelo apLIS) limpa o motivo; histórico `sem_faturamento` / `desfez_sem_faturamento`; `fat_envio_aplicar_sugestao` não remove o sem faturamento.
- [x] Status `sem_faturamento` em `classificarAgendamento`; fora de `lerVencidos` e da contagem de sugeridos pendentes; `ehRefeito` o preserva.
- [x] POST `semFaturamento` { id, motivo } (até 500 caracteres; 409 se já enviado) e `desfazerSemFaturamento` { id }.
- [x] Tela: botão "Não houve faturamento" no detalhe e no bloco Atrasados, modal do motivo, "Desfazer" no detalhe e na caixa dos painéis Hoje/Amanhã, cor e legenda cinza, motivo no detalhe e no histórico.
- [x] Testes em `calendarioEnvios.test.ts` (classificação, sugestão, casamento).
- [x] Migration aplicada no jqxe (produção) e no eqzq (dev); tela conferida no eqzq, nos dois temas: marcar, chip, detalhe, histórico e desfazer.
