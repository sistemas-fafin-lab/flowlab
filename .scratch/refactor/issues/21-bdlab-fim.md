# 21: Consultas ao MySQL: fim do arquivo único

**What to build:** os importadores passam a importar dos módulos novos e o arquivo único deixa de existir.

**Blocked by:** 18, 19, 20

**Status:** done

- [x] Nenhuma consulta SQL muda; os testes existentes do Faturamento passam sem alteração.
- [x] Roteiro: Faturas, Contas a Receber, Glosas e Recursos, Indicadores, Calendário de envios, Comparativos e Situação de Guias.
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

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

**16/Dez/2026 — feito.** Um commit.

- `bdLab.ts` apagado. Os importadores passaram a importar direto dos módulos de `bdLab/`.
  - Foram 68 arquivos, mais `.tmp-q/lotes-out.mts`, que está versionado. A contagem anterior era
    65 porque não pegava imports de várias linhas nem o `await import()` de `bdLab.test.ts`.
  - A troca foi feita por script com a API do compilador do TypeScript. Cada nome importado foi
    mapeado para o módulo de onde o `bdLab.ts` o reexportava.
- Testes: só mudaram caminhos, nenhuma asserção.
  - Em 5 testes de handler, o `vi.mock` do arquivo único virou um `vi.mock` por módulo, com as
    mesmas chaves e valores.
  - Nos casos com constantes, isso deu `sql.js` e `lotes.js` mockados só com elas.
  - Nenhum módulo real do grafo desses testes importa outro nome desses módulos.
- O cabeçalho do `bdLab.ts` foi para `bdLab/conexao.ts`. É o que explica por que não usar a API do
  apLIS, a equivalência conferida e as peculiaridades do banco.
- Os comentários que citavam `bdLab.ts` agora apontam o módulo da função citada. Ficaram de fora,
  por serem histórico:
  - a migração de 28/09;
  - os `docs/plans`.
- Pré-existente: `supabase/scripts/acerto-titulos-planilha-pelo-aplis.ts` importava
  `diferencasDosLotes`, que não existe desde a332799e. Foi removido a pedido do usuário (16/Dez),
  porque o acerto que ele gerou já foi aplicado pela migração de 20/10/2026.
- Fora do repo: a skill global `banco-lab-mysql` ainda cita `api/_lib/faturamento/bdLab.ts`.
- Os itens de julgamento da análise e da 20 ficaram para depois:
  - nome e conteúdo de `sql.ts`;
  - status do lote em três lugares;
  - `emBlocos`;
  - nome de `BLOCO_RECEBIDOS`;
  - `LotesMeta` comum.
- Visto na revisão, também para depois: `MAX_TAMANHO` mora em `lotes.ts`, e `MAX_BUSCA` e
  `TAMANHO_PADRAO` em `sql.ts`. Os handlers de listagem importam o trio de dois lugares, e o de
  recursos do legado depende de `lotes.ts` só por essa constante. Movê-la para `sql.ts` resolve.

**Verificação:**
- `tsc` com tsconfig temporário que inclui `src/`, `api/` e `supabase/scripts/`, comparado com o
  mesmo comando num worktree do HEAD: 54 erros nos dois. A única diferença é o caminho no erro
  antigo do `diferencasDosLotes`.
- `eslint` nos arquivos tocados: limpo.
- `npm test`: 328 arquivos e 3881 testes passando.
- `npm run dev` próprio (porta 5174) contra o banco de teste, logado como administrador (link
  mágico). Todas as chamadas `/api` em 200, sem erro no console das telas nem no log do dev:
  - Faturas: 92 lotes de dez/2026, "dados até 15/12/2026"; lote 7497 com 32 requisições.
  - Contas a Receber:
    - Dashboard: Total das requisições R$ 4.240.710,42 / 13.643.
    - Envios, Pendências e Comparativos.
    - "Conferir baixas com o apLIS" (`titulos-conferencia-aplis`).
  - Glosas e Recursos: Dashboard, Glosas recentes, Acompanhamento dos recursos e Calendário de
    recursos. Dezembro ainda sem glosa.
  - Indicadores de nov/2026: R$ 1.232.092,54 e 4.017 requisições; Pontuação em 200.
  - Calendário de envios: 19 atrasados.
  - Recebimento de guias e Situação das guias (`guias-sincronizar` e `guias-envio-previa`).
