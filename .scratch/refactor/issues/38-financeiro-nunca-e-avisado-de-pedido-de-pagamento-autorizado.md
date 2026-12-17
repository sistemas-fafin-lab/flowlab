# 38: Financeiro nunca é avisado de pedido de pagamento autorizado

**What to build:** o aviso de pedido de pagamento (`POST /api/notifications/payment-request`)
volta a achar quem aprova pagamentos e a avisar o Financeiro (e-mail e sino) quando o
autorizador autoriza o pedido ou quando o pedido já nasce autorizado. Uma falha num
destinatário deixa de impedir os avisos do sino dos outros.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Em `financeiro()` (`api/_lib/handlers/notifications-payment-request.ts:65`), mandar o
      filtro como JSON: `.contains('permissions', JSON.stringify(['canApprovePayments']))`,
      como `lerQuemTem` (`api/_lib/ti-agente/dados.ts:112`) já faz. Avaliar uma função
      compartilhada ("cargos com a permissão X") para os dois lugares, com o comentário do
      porquê num só ponto.
- [x] Gravar o sino mesmo quando um envio falhar: hoje os avisos só são inseridos depois do
      laço, e qualquer `throw` no meio (como este) descarta também o aviso de quem pediu.
      Por exemplo, tratar o erro de cada envio e seguir, devolvendo 500 com `sent`/`failed`
      como já acontece na falha de SMTP.
- [x] Teste: o que for extraído como função pura. O formato do filtro (JSON, não literal de
      array do Postgres) tem de ficar coberto por teste ou pelo comentário da função
      compartilhada.
- [x] Typecheck sem erro novo, lint nos arquivos tocados, suíte completa.
- [x] Conferir no dev (banco de teste): autorizar um pedido de teste e ver o 200 da API, o
      e-mail e o sino para quem pediu e para os cargos com `canApprovePayments` (2 no banco
      de teste). Cuidado: o dev usa o SMTP real (`smtp.gmail.com`); os e-mails do Financeiro
      vão para os e-mails cadastrados no banco de teste.

## Contexto (11/Dez/2026)

Achado ao testar a issue 16 no navegador. Autorizar o pedido `TESTE-ISSUE16-5` devolveu 500
em `/api/notifications/payment-request`. O log do dev mostrou:

```
[notifications/payment-request] erro: invalid input syntax for type json
  (code=22P02 details=Token "canApprovePayments" is invalid.)
```

**Causa.** `custom_roles.permissions` é `jsonb` (`20260409120000_dynamic_roles_system.sql`).
O postgrest-js 1.19.4 transforma um array JS no literal de array do Postgres
(`cs.{canApprovePayments}`), que não é JSON válido, e o PostgREST devolve 400. Uma string
vai como está: `JSON.stringify([...])` gera `cs.["canApprovePayments"]`, que funciona. O bug
está no código desde `06e7a10e` (20/10/2026, "o autorizador autoriza no FlowLab, avisado por
e-mail") e está no `main`.

**Conferido nos dois bancos (11/12, só leitura, pela API REST com a service role):**

| Banco | `permissions` | Filtro atual `cs.{…}` | Filtro em JSON `cs.["…"]` |
| --- | --- | --- | --- |
| teste (`eqzqkztgzcngnxmihdom`) | `jsonb` | 400, `invalid input syntax for type json` | 2 cargos |
| produção (`jqxeqmeikqclmmongclj`) | `jsonb` | 400, `invalid input syntax for type json` | 5 cargos |

**O que quebra.** `planejarEnvios` (`api/_lib/paymentRequestEmail.ts`) manda ao Financeiro
(`paraFinanceiro`) em dois casos, e nos dois a busca lança e o handler cai no `catch`:

- **Pedido autorizado pelo autorizador** (`evento = 'decidido'`, status `pending`): os envios
  são `[solicitante, financeiro]`. O e-mail de quem pediu sai (vem antes no laço); o do
  Financeiro não. Como o `insert` em `user_notifications` fica depois do laço, **nenhum sino**
  é gravado, nem o de quem pediu.
- **Pedido que já nasce autorizado** (quem pede é o gestor autorizador do próprio
  departamento; `evento = 'criado'`, status `pending`): o único envio é o do Financeiro.
  Nenhum e-mail e nenhum sino.

Os outros avisos (pedido esperando autorização, rejeição pelo autorizador, transferência)
não passam por `financeiro()` e funcionam.

**Impacto em produção (contagens, 11/12):** desde 20/10 foram criados 60 pedidos. 42 têm
`autorizado_em` (o autorizador autorizou) e 12 nasceram autorizados, então cerca de 54
pedidos chegaram ao Financeiro sem aviso. Nenhum sino "Pedido de pagamento para aprovar" nem
"Pedido de pagamento autorizado" foi gravado em produção até hoje (0 e 0); "Pedido de
pagamento para autorizar" tem 27 e "Pedido de pagamento rejeitado" tem 3, o que confirma que
só o caminho do Financeiro quebra. O Financeiro só via esses pedidos abrindo a aba Pendentes.

**Os outros `.contains` do código estão certos:** `card_ids` (`api/_lib/ti-agente/cobranca.ts`)
é `uuid[]` e `fontes_requisicoes` (glosas) vem de `array_agg`, colunas de array de verdade,
em que o literal `{…}` é o formato correto.

## Fora desta issue

- Avisar o Financeiro dos pedidos que ficaram sem aviso desde 20/10 (reenvio retroativo).
  Decidir com o Financeiro se vale a pena; a maioria já deve ter sido aprovada ou paga.

## Comments

## Implementação (11/Dez/2026)

- `api/_lib/cargosComPermissao.ts` (novo): `idsDeCargosComPermissao(db, chave)`, com o filtro
  em JSON e o comentário do porquê. Usada por `financeiro()` no handler e por `lerQuemTem`
  (EVA), que tinha a mesma consulta. O erro leva o `code`/`details` do PostgREST
  (`describeError`), para o log mostrar o 22P02 se voltar.
- Handler: a busca de destinatários de cada envio fica num `try`. Se falhar, conta em
  `failed`, vai ao log e o laço segue; os sinos dos outros envios são gravados. A resposta de
  falha parcial passou a "Falha ao avisar parte dos destinatários." (`failed` soma e-mails
  recusados e envios sem destinatários).
- Testes pelo handler (`notifications-payment-request.test.ts`, seam combinado), com banco
  falso cujo `contains` recusa o literal de array como o PostgREST faz com jsonb:
  autorizado avisa quem pediu e o Financeiro (200); falha na busca do Financeiro ainda grava
  o sino e o e-mail de quem pediu (500, `sent: 1`, `failed: 1`); pedido que nasce autorizado
  avisa o Financeiro. Com o filtro de volta ao array, os dois testes do Financeiro falham.

**Verificação:**
- `tsc -p api/tsconfig.json`: nenhum erro novo. `eslint` nos 4 arquivos: limpo.
  `npm test`: 328 arquivos, 3881 testes passando.
- `npm run dev` contra o banco de teste, **com `SMTP_HOST` vazio** (para não mandar e-mail real
  a quem tem `canApprovePayments`): autorizado pela tela o pedido `TESTE-ISSUE38-1`. A busca do
  Financeiro achou as 12 pessoas ativas dos 2 cargos, sem `invalid input syntax`; 13 sinos
  gravados (1 "Pedido de pagamento autorizado" + 12 "Pedido de pagamento para aprovar"); o
  sino do usuário logado subiu pelo Realtime. Os 13 e-mails pararam em "Configuração SMTP
  ausente", por isso a resposta foi 500. O 200 com e-mail real não foi conferido de propósito.
  Pedido e os 13 sinos apagados depois.
- Revisão (padrões e spec): sem bloqueio. Ficaram de fora: `caminhoDoPedido` e
  `variaveisDoPedido` seguem fora do `try` (puras, risco baixo); `financeiro()` repete a
  consulta de pessoas ativas de `pessoasAtivas`.

