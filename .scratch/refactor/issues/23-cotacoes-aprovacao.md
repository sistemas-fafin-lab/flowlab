# 23: Cotações: aprovação, alçadas e notificações

**What to build:** aprovação do gestor, decisão por alçada, devolução, cancelamento e os avisos (e-mail e notificação) viram um hook próprio que o hook de Cotações compõe. Reaproveita os dados de alçada da issue 08, se ela já estiver pronta.

**Blocked by:** 22

**Status:** ready-for-agent

- [ ] O hook de Cotações devolve a mesma interface às telas de Cotações e de Aprovação do gestor.
- [ ] Roteiro: criar cotação, convidar fornecedores, registrar proposta, escolher vencedora, aprovar como gestor e por alçada, converter em compra.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
