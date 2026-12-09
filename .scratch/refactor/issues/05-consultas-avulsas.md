# 05 — Consultas avulsas fora das telas

**What to build:** os componentes com poucas chamadas ao banco passam a usar hooks ou
serviços (padrão da issue 01). Muitos já têm um hook do módulo ao lado, onde a consulta
deve entrar.

| Arquivo | Chamadas |
|---|---|
| `components/Home.tsx` | 5 |
| `components/ProductList.tsx` | 3 |
| `components/Layout.tsx` | 3 |
| `components/NotificationAdminPanel.tsx` | 3 |
| `components/AddProduct.tsx` | 2 |
| `modules/guias/components/ConfigGuiasModal.tsx` | 7 |
| `modules/analises-clinicas/components/LaudosPage.tsx` | 5 |
| `modules/analises-clinicas/components/RecoletasPage.tsx` | 1 |
| `modules/analises-clinicas/components/CulturasPage.tsx` | 1 |
| `modules/analises-clinicas/components/ApoioImportarAgendamentoModal.tsx` | 1 |
| `modules/faturamento/components/FiltrosReceber.tsx` | 2 |
| `modules/rh/components/holerites/EnviarHoleritesSection.tsx` | 2 |

O `contexts/AuthContext.tsx` fica como está: é o próprio login.

Plano: §3 (linha Avulsos), §4.

**Blocked by:** 01

**Status:** needs-triage

- [ ] Pode ser feita em PRs separados por módulo.
- [ ] Nenhum `.from(` nos arquivos da tabela.
- [ ] Verificação do PLANO §4 em cada tela tocada.

## Comments
