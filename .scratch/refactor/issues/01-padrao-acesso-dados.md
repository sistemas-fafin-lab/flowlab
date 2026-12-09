# 01 — Padrão de acesso a dados: react-query ou hooks com `useDataCache`

**What to decide:** como as telas buscam e gravam dados daqui em diante. Hoje convivem
dois jeitos:
- **react-query** (`@tanstack/react-query`): usado de fato só no módulo Qualidade (29 arquivos).
- **Hooks próprios** com `useEffect`, `useState` e o `useDataCache`
  (`src/hooks/useDataCache`): todo o resto.

As issues 02 a 05 levam as consultas para fora das telas e precisam saber para onde
levá-las. Escolher um padrão evita uma terceira variação.

Plano: §1 (tabela do diagnóstico), §2 Fase 2.

**Blocked by:** —

**Status:** ready-for-human

- [ ] Comparar os dois padrões num caso real (sugestão: um hook da Qualidade e o `useCostControl.ts`): cache entre telas, recarregar depois de gravar, carregando/erro e quanto código cada um pede.
- [ ] Decidir com o usuário e registrar em ADR (`docs/adr/0002-...`).
- [ ] Se for react-query, dizer o que acontece com o `useDataCache` (convive, ou sai aos poucos).
- [ ] Atualizar `docs/CLAUDE.md` ("Data Fetching with Hooks") com o padrão escolhido.

## Comments
