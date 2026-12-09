# 26: Decidir sobre o Next.js

**What to build:** com o código organizado pelas Fases 2 e 3, decidir com números atualizados (tamanho do pacote, tempo de build, dores do dev) se vale migrar. O ganho de juntar dev e API já veio na Fase 1; o sistema fica atrás de login; componentes de servidor exigiriam a sessão do Supabase em cookies. Se for adiante, a migração é aos poucos, com o app atual inteiro dentro de uma rota que captura todos os caminhos.

**Blocked by:** 01 a 25

**Status:** ready-for-human

- [ ] Decisão registrada em ADR.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
