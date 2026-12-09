# 25: Agendamentos dividido

**What to build:** a tela de Agendamentos de Análises Clínicas (cerca de 2400 linhas) fica com a lista; os modais de detalhe, novo agendamento, edição e edição da coleta vão para arquivos próprios. As validações de CPF, telefone e nascimento vão para o domínio do módulo, e a de CPF reaproveita a validação comum do sistema em vez da cópia local.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Validações com teste; a de CPF continua rejeitando sequências repetidas (conferir se a comum já rejeita).
- [ ] Roteiro: listar por posto, criar agendamento no LAB-HUB, editar, editar coleta, anexar documento.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
