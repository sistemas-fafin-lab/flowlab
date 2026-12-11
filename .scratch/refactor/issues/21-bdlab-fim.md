# 21: Consultas ao MySQL: fim do arquivo único

**What to build:** os importadores passam a importar dos módulos novos e o arquivo único deixa de existir.

**Blocked by:** 18, 19, 20

**Status:** ready-for-agent

- [ ] Nenhuma consulta SQL muda; os testes existentes do Faturamento passam sem alteração.
- [ ] Roteiro: Faturas, Contas a Receber, Glosas e Recursos, Indicadores, Calendário de envios, Comparativos e Situação de Guias.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments

**11/Dez/2026 — análise da Fase 3.**

- Hoje são 65 arquivos que importam `faturamento/bdLab.ts` (o plano dizia 56). A troca é
  mecânica, mas larga: dá para fazer por script e conferir com o typecheck.
- Pontos que a revisão da 18 deixou para cá (julgamento, não bloqueia):
  - `bdLab/sql.ts` junta assuntos diferentes e tem constantes de domínio, não só SQL; rever o
    nome e o conteúdo quando o arquivo único sair.
  - O status do lote ficou em três lugares: `STLOT_LABELS` (`bdLab.ts`),
    `STATUS_LOTE_CANCELADO`/`STATUS_ENVIADOS_PADRAO` (`bdLab/sql.ts`) e
    `STATUS_LOTE_NAO_FATURADO` (`regrasCobranca.ts`).
  - O cabeçalho do `bdLab.ts` com as peculiaridades do banco (DECIMAL como string, datas pelo
    MySQL, atraso do backup) precisa de uma casa quando o arquivo sair; `conexao.ts` é a
    candidata natural.
