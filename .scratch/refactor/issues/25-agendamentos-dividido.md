# 25: Agendamentos dividido

**What to build:** a tela de Agendamentos de Análises Clínicas (cerca de 2400 linhas) fica com a lista; os modais de detalhe, novo agendamento, edição e edição da coleta vão para arquivos próprios. As validações de CPF, telefone e nascimento vão para o domínio do módulo, e a de CPF reaproveita a validação comum do sistema em vez da cópia local.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] Validações com teste; a de CPF continua rejeitando sequências repetidas (conferir se a comum já rejeita).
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

**16/Dez/2026 — divisão feita; falta o roteiro logado.**

- `AgendamentosPage.tsx` ficou com a lista (2.444 → 602 linhas). Os modais foram para
  `components/agendamentos/`: `DetalheAgendamentoModal`, `NovoAgendamentoModal`,
  `EditarAgendamentoModal` e `EditarColetaModal`. O que a lista e os modais usam em comum foi
  para `compartilhado.ts` (classes de input, datas, status, constantes dos documentos) e
  `StatusChip.tsx`. As revisões confirmaram que o código foi movido sem alteração.
- `domain/paciente.ts` (com teste): `soDigitos`, `telefoneValido`, `nascimentoValido` (recebe o
  "agora" para o teste), `maskTelefone`, `fmtTelefone` e `fmtNasc`. `domain/coleta.ts` tinha uma
  terceira cópia da regra do telefone e passou a usar `telefoneValido`.
- CPF: a cópia local saiu. `validarCpf` foi trocado por `validateCPF` e `formatCpf` por
  `formatCPF`, ambos de `src/utils/cpf.ts`. A máscara comum dá a mesma saída da local de 0 a 15
  dígitos, com e sem pontuação, então não foi para o domínio, ao contrário do que dizia o
  comentário anterior. Os testes de `validateCPF` (incluindo sequências repetidas de 0 a 9) ficam
  em `src/utils/cpf.test.ts`.
- Verificação: typecheck com os mesmos 25 erros antigos, lint limpo nos arquivos tocados, suíte
  completa (329 arquivos, 3.900 testes), `npm run build` OK, e o dev transformando os módulos
  novos. **Pendente:** o roteiro logado no `npm run dev`. O login por link mágico não pôde ser
  feito nesta sessão. Além disso, "criar agendamento" e "anexar documento" gravam no LAB-HUB, e o
  `LABHUB_API_URL` não está nos `.env*.local` de dev, então precisam de confirmação sobre qual
  LAB-HUB recebe a gravação.

