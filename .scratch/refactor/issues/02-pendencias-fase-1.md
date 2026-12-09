# 02: Pendências da Fase 1

**What to build:** dois pontos que a revisão do PR #44 deixou. (1) O TypeScript volta a checar as props das telas carregadas sob demanda: hoje o auxiliar converte cada tela para um tipo genérico e, por exemplo, o `children` do provedor da Qualidade não é checado. (2) No `npm run dev`, quando um handler da API não carrega por falta de pacote, a resposta 500 diz qual pacote falta e sugere `npm install`.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] O auxiliar de telas sob demanda mantém o tipo das props de cada tela.
- [ ] Erro de módulo ausente no repassador de dev nomeia o pacote, com teste pelo HTTP como os que já existem.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
