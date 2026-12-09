# 17: Consultas ao MySQL do Faturamento: núcleo

**What to build:** o módulo de consultas do Faturamento ao MySQL de backup do laboratório (cerca de 4800 linhas, o arquivo que mais muda no projeto) começa a ser dividido. A conexão e o código da glosa vão para um módulo próprio; o arquivo atual reexporta tudo, então nenhum dos 56 importadores muda.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Nenhuma consulta SQL muda; os testes existentes do Faturamento passam sem alteração.
- [ ] Roteiro: Faturas, Contas a Receber, Glosas e Recursos, Indicadores, Calendário de envios, Comparativos e Situação de Guias.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
