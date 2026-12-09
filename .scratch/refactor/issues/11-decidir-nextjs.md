# 11 — Decidir sobre o Next.js

**What to decide:** migrar ou não para o Next.js, com o código já organizado pelas Fases
2 e 3.

O que pesa (PLANO §2 Fase 4):
- O ganho de juntar o dev e a API já veio na Fase 1 (`vite.devApi.ts`).
- O sistema fica atrás de login, então renderizar no servidor ajuda pouco.
- Componentes de servidor exigiriam levar a sessão do Supabase para cookies
  (`@supabase/ssr`), mexendo em permissões e RLS.
- Se for adiante, a migração é aos poucos: o app atual dentro de `app/[[...slug]]`, só no
  navegador, depois as rotas de `api/` e depois as telas, uma a uma.

**Blocked by:** 02, 03, 04, 05, 06, 07, 08, 09

**Status:** needs-triage

- [ ] Reavaliar com os números da época (tamanho do pacote, tempo de build, dor no dev).
- [ ] Decidir com o usuário e registrar em ADR.

## Comments
