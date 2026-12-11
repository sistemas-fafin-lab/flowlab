# 25: Agendamentos dividido

**What to build:** a tela de Agendamentos de Análises Clínicas (cerca de 2400 linhas) fica com a lista; os modais de detalhe, novo agendamento, edição e edição da coleta vão para arquivos próprios. As validações de CPF, telefone e nascimento vão para o domínio do módulo, e a de CPF reaproveita a validação comum do sistema em vez da cópia local.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Validações com teste; a de CPF continua rejeitando sequências repetidas (conferir se a comum já rejeita).
- [ ] Roteiro: listar por posto, criar agendamento no LAB-HUB, editar, editar coleta, anexar documento.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments

**11/Dez/2026 — análise da Fase 3 (antes de começar).**

- `AgendamentosPage.tsx`: 2.444 linhas, 44 `useState`, só 4 commits em 90 dias. É a de menor
  retorno pelo critério do plano ("os arquivos que mais mudam"), mas é fácil e independente.
- A dúvida do primeiro critério está respondida: `validateCPF` de `src/utils/cpf.ts` já rejeita
  sequências repetidas (`/^(\d)\1+$/`) e confere os dígitos verificadores. A cópia local
  (`validarCpf`, linha 110) pode sair; um teste garante as sequências repetidas.
- Vão para o domínio do módulo (`analises-clinicas/domain/`, que já tem testes de coleta, datas,
  exames e culturas): `telefoneValido`, `nascimentoValido`, e os formatadores `soDigitos`,
  `formatCpf`, `maskTelefone`, `fmtTelefone` e `fmtNasc`.
