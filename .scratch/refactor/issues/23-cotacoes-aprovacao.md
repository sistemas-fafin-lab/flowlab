# 23: Cotações: aprovação, alçadas e notificações

**What to build:** aprovação do gestor, decisão por alçada, devolução, cancelamento e os avisos (e-mail e notificação) viram um hook próprio que o hook de Cotações compõe. Reaproveita os dados de alçada da issue 08, se ela já estiver pronta.

**Blocked by:** 22

**Status:** done (na branch `refactor/plano-arquitetura`, 16/12/2026; falta ir ao ar)

- [x] O hook de Cotações devolve a mesma interface às telas de Cotações e de Aprovação do gestor.
- [x] Roteiro: criar cotação, convidar fornecedores, registrar proposta, escolher vencedora, aprovar como gestor e por alçada, converter em compra.
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments

**11/Dez/2026 — análise da Fase 3 (antes de começar).**

- Funções do `useQuotation.ts` que são desta issue: `submitForApproval`,
  `changeRequesterManager`, `clearManagerApproval`, `notifyAlcadaApprovers`, `notifyUser`,
  `applyManagerDecision`, `applyQuotationDecision`, `approveQuotation`, `rejectQuotation`,
  `revertStatus` e `cancelQuotation`. `fetchUserApprovalLimit` também entra.
- A issue 08 (cargos e alçadas) já está feita: dá para reaproveitar os dados de alçada dela.
- Mesmo risco da 22: sem teste do hook. Já existem testes de `approvalOutcome`,
  `countQuotationsAwaitingMyApproval` e `resolveRequesterManagerChoice`; estender esses testes
  em vez de criar regras novas.

**16/Dez/2026 — aprovação, alçadas e avisos em hooks próprios; roteiro completo.**

- `hooks/useQuotationApproval.ts`: `submitForApproval`, `changeRequesterManager`,
  `clearManagerApproval`, `applyManagerDecision`, `applyQuotationDecision`, `approveQuotation`,
  `rejectQuotation`, `revertStatus` e `cancelQuotation`. Compõe `useQuotationNotifications`.
  `useQuotation` passa `quotations`, `setQuotations`, `getPermissions` e `addAuditLog`, e devolve
  as mesmas chaves de antes.
- `hooks/useQuotationNotifications.ts`: `emailWarning`, `sendEmailNotifications`, `notifyUser`,
  `notifyRequesterManager`, `notifyBuyerOfManagerRejection` e `notifyAlcadaApprovers`.
- `hooks/useMyApprovalLimit.ts`: `fetchUserApprovalLimit`, separado do hook de aprovação porque
  `getPermissions` (que fica em `useQuotation`) precisa da alçada antes.
- **Alçada da issue 08 reaproveitada:** `buscarAlcadaDoUsuario` (em `usuarios/services/alcadas.ts`)
  lê a view e aplica `calcularLimiteEfetivo`. Usam a mesma leitura o `useMyApprovalLimit` e o
  card da Home (`useQuotationsAwaitingApprovalCount`). Saiu o caminho alternativo que lia a tabela
  quando a view falhava, como na issue 08: se a view falhar, a pessoa fica sem alçada (só no
  console).
- **Diferença pequena, aceita:** uma linha de alçada com `can_approve = true` e valores nulos
  antes virava "sem alçada". Agora vira "aprova até R$ 0" (regra única da 08), o que mostra o
  botão Rejeitar na etapa de alçada. A RPC continua decidindo quem pode.
- Regras com teste em `utils/approvalOutcome.ts` (testes estendidos, como pedido):
  `approvalsAfterManagerDecision` (linhas depois da decisão do gestor, com e sem etapa 2
  dispensada) e `quotationAfterRevert` / `revertsToReview` (a cotação depois de voltar etapa). O
  setter aplica sobre o estado mais recente, como antes. `getRequiredApprovalLevel` foi para
  `utils/approvalLevel.ts` (com teste dos limites) e `triggerRuleMessage` para
  `utils/triggerRuleMessage.ts`. `useQuotation.ts`: 2.028 → 1.246 linhas.
- **Continua fora do ADR 0002**, como na 22: gravações com `useCallback` + `setQuotations` e a
  leitura da alçada com `useState` + `useEffect`. A troca para `useQuery`/`useMutation` vale para
  o módulo inteiro e fica para depois desta issue.
- Verificação: typecheck com os mesmos 25 erros antigos; lint limpo nos arquivos novos
  (`useQuotation.ts` passou de 17 para 16 erros antigos, nenhum novo); suíte completa (332
  arquivos, 3.929 testes).
- Roteiro em `localhost:5173`, logado como Gabriel Queiroz (administrador, com alçada), contra o
  banco de teste. **Os e-mails foram interceptados no navegador** (`/api/notifications/email`
  respondia 200 sem chamar o SMTP), conferindo o destinatário de cada um:
  - Criar `COT-202612-POPS` (10 un de Luva Multiuso Amarela, AC COELHO e ATACADAO convidados),
    3 propostas (ATACADAO R$ 30, AC COELHO R$ 40, A&B R$ 50, que entrou pelo convite
    automático), avançar para análise e escolher a ATACADAO.
  - Enviar para aprovação com "TESTE Gestor A (sem alçada)": status "Aprovação do Gestor", 1
    e-mail para o gestor A.
  - Rejeitar como gestor (admin no lugar dele): volta para "Em Análise", a rejeição aparece na
    etapa 1, 1 e-mail para o comprador. Reenviar: a rejeição anterior some.
  - Trocar o gestor para "TESTE Gestor B": o nome muda na cotação, 1 e-mail para o gestor B.
  - Reverter Etapa na etapa do gestor: volta para "Em Análise" sem a vencedora.
  - Escolher a ATACADAO de novo, reenviar ao gestor A e aprovar como gestor: como quem decidiu tem
    alçada para R$ 30, a RPC dispensou a etapa 2. Ficou "Aprovada" com as linhas do gestor e de
    N1 assinadas, e sem e-mail de alçada, como deve ser.
  - Reverter Etapa na aprovada: a RPC devolveu para "Aprovação do Gestor" e as duas linhas
    sumiram. Aprovar de novo e converter: pedido `PED-202612-AYDF`, R$ 30,00, fornecedor
    ATACADAO, Pix em 30 dias, entrega em 3 dias.
  - **Aprovação por alçada** (`applyQuotationDecision`) na `COT-TESTE-C3` (R$ 12.000, que estava
    em "Aguardando Aprovação"): o banco aceitou, gravou a linha N2 com assinatura e a cotação
    ficou "Aprovada". **Esse dado de teste foi devolvido** pela própria tela (Reverter Etapa):
    voltou para "Aguardando Aprovação" com a linha do gestor B intacta. Ficaram as entradas
    de histórico dessa ida e volta.
  - Cancelar: `COT-202612-H2UH` (rascunho criado para isso) ficou "Cancelada".
  - As telas "Minhas aprovações de cotação" e a Home abrem sem erro. A Home mostra "1 aguardando
    sua aprovação" (a C3).
- **Não exercitado no navegador:** o e-mail para os aprovadores por alçada
  (`notifyAlcadaApprovers`). Ele só sai quando o gestor aprova sem ter alçada para o valor. Com
  um administrador com alçada decidindo, a etapa 2 é sempre dispensada. O código foi movido sem
  mudança (a revisão de spec comparou com a versão anterior), mas falta entrar como um gestor
  sem alçada (ex.: "TESTE Gestor A") para ver esse caminho.
- **Achado antigo, fora desta issue:** `createQuotation` não grava `estimated_total`. Depois de
  um `refresh()` sem vencedora, o "Valor Estimado" da cotação aparece R$ 0,00 (visto em
  `COT-202612-POPS` depois do Reverter Etapa). Virou a issue 40.
- Registros criados no banco de teste: `COT-202612-POPS` (convertida, pedido
  `PED-202612-AYDF`), `COT-202612-H2UH` (cancelada), as propostas e `quotation_approvals` da
  POPS, e entradas de `quotation_audit_logs` da POPS, da H2UH e da `COT-TESTE-C3`.
