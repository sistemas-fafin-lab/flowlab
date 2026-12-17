# 25: Agendamentos dividido

**What to build:** a tela de Agendamentos de Análises Clínicas (cerca de 2400 linhas) fica com a lista; os modais de detalhe, novo agendamento, edição e edição da coleta vão para arquivos próprios. As validações de CPF, telefone e nascimento vão para o domínio do módulo, e a de CPF reaproveita a validação comum do sistema em vez da cópia local.

**Blocked by:** None (can start immediately)

**Status:** ready-for-human — criar agendamento e anexar documento serão testados em produção, depois do deploy (decisão do usuário em 17/Dez/2026).

- [x] Validações com teste; a de CPF continua rejeitando sequências repetidas (conferir se a comum já rejeita).
- [ ] Roteiro: listar por posto, criar agendamento no LAB-HUB, editar, editar coleta, anexar documento.
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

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

**16/Dez/2026 — roteiro no dev, sem o LAB-HUB (combinado com o usuário).** Feito em
`localhost:5173`, logado, contra o banco de teste:
- Listar por posto: Todos (7), Unidade Centro (7) e Unidade Asa Sul (0, "Nenhum agendamento").
  O telefone na lista sai formatado: `(61) 9999-9999`.
- Detalhe de um "Recebido" e de um "Coletado": os dados, o resumo da coleta e as observações
  aparecem.
- Editar agendamento: a máscara do telefone é progressiva. Telefone incompleto dá "Telefone
  inválido — inclua o DDD". O valor válido foi salvo, a lista mostrou `(46) 1 9876-5321`, e depois
  voltei o telefone para vazio, como estava.
- Editar coleta: telefone incompleto é recusado. Uma observação foi salva, apareceu no detalhe e
  depois foi apagada. O nome não foi alterado, então nada foi enviado ao LAB-HUB.
- Criar agendamento: o modal abre, mas não foi enviado. CPF `111.111.111-11`, nascimento em 2030 e
  telefone `(61) 98` ficam com borda vermelha. CPF válido, nascimento em 1985 e celular completo
  ficam verdes com o ✓.
- **Fora deste teste:** criar agendamento e anexar documento, porque ambos gravam no LAB-HUB. A
  lista de documentos do detalhe dá 504 em `/api/analises-clinicas/get-documentos`, porque o
  LAB-HUB não respondeu no dev. Os únicos erros no console são esses.

**17/Dez/2026 — status atualizado.** Resta só a parte do roteiro que grava no LAB-HUB (criar agendamento e anexar documento), deixada de fora por combinação com o usuário.

**17/Dez/2026 — pesquisa: como testar o que grava no LAB-HUB.**
- O dev do FlowLab carrega o `.env` (`vite.config.ts`, `loadEnv` sem prefixo), que aponta
  `LABHUB_API_URL` para `http://localhost:3333`. O 504 em `get-documentos` de 16/Dez aconteceu
  porque não havia nada rodando nessa porta.
- O LAB-HUB local (`~/projects/LAB-HUB`, `npm run dev:api:solo`, porta 3333) grava no Supabase
  `rhiopafwojxujghscavi`, que é **o mesmo da produção do LAB-HUB** (a própria spec deles diz
  "Local e produção compartilham o mesmo projeto Supabase"). Não existe banco de teste do LAB-HUB.
- Criar agendamento por ali grava um paciente (às vezes um paciente "fantasma") e um agendamento
  que **ocupa um horário real** na produção do LAB-HUB. Anexar documento sobe o arquivo para o
  storage de produção. Enquanto isso, o lado do FlowLab grava no banco de teste: os dois lados
  ficam com dados que não batem.
- O código desses dois caminhos foi conferido contra o original (`164e3cda^`): o envio do
  `NovoAgendamentoModal` e o upload do `DetalheAgendamentoModal` são linha a linha iguais. A
  única diferença é `validarCpf` → `validateCPF`, que era a mudança pretendida e tem teste.
- Opções: (1) fechar a issue com essa conferência, sem gravar no LAB-HUB; (2) testar em
  produção, com um paciente de teste combinado com quem cuida do LAB-HUB, apagando depois;
  (3) esperar um banco de teste do LAB-HUB.

**17/Dez/2026 — decisão do usuário:** esperar. O teste de criar agendamento e anexar documento
fica para quando houver um banco de teste do LAB-HUB. Até lá, nada é gravado no LAB-HUB de
produção.

**17/Dez/2026 — decisão do usuário.** Não esperar um banco de teste do LAB-HUB: criar agendamento e anexar documento serão testados em produção depois do deploy. O código desses dois caminhos é idêntico ao original, conferido linha a linha (ver o comentário de pesquisa acima).
