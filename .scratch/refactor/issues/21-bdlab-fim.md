# 21: Consultas ao MySQL: fim do arquivo único

**What to build:** os importadores passam a importar dos módulos novos e o arquivo único deixa de existir.

**Blocked by:** 18, 19, 20

**Status:** ready-for-agent

- [ ] Nenhuma consulta SQL muda; os testes existentes do Faturamento passam sem alteração.
- [ ] Roteiro: Faturas, Contas a Receber, Glosas e Recursos, Indicadores, Calendário de envios, Comparativos e Situação de Guias.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
