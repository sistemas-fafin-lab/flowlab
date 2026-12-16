# 20: Consultas ao MySQL: Glosas e Recursos, e Lotes

**What to build:** as consultas de lotes, glosas e recursos (inclusive o histórico do legado, a foto do dashboard, as tarefas e as imagens da requisição) vão para módulos próprios. O arquivo atual reexporta.

**Blocked by:** 17

**Status:** done

- [x] Nenhuma consulta SQL muda; os testes existentes do Faturamento passam sem alteração.
- [x] Roteiro: Faturas, Contas a Receber, Glosas e Recursos, Indicadores, Calendário de envios, Comparativos e Situação de Guias.
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments

**11/Dez/2026 — análise da Fase 3 (antes de começar).**

- É a maior da fase: cerca de 2.350 linhas do `bdLab.ts` depois da 18, quase o dobro da 19.
  São quatro assuntos:
  1. lotes e Faturas (listagem, detalhe, fontes pagadoras, locais de origem, cobranças de
     testes, recebidos e saldos dos lotes, dados para os títulos, responsáveis pelo fechamento);
  2. "Lotes enviados no mês" do Calendário de envios (ficou no `bdLab.ts` na 18);
  3. foto de Glosas e Recursos (glosas e recursos do período, requisições ainda glosadas,
     detalhe do recurso, tarefas e imagens da requisição);
  4. histórico do legado (glosas e recursos do apLIS).
- Proposta: dois commits, um para lotes (1 e 2) e outro para glosas e recursos (3 e 4).
- Decidir aqui a casa definitiva de `SQL_JOIN_LOTE_RECURSO` e `SQL_REQUISICAO_GLOSADA`, que a 18
  deixou em `bdLab/sql.ts`: podem ir para o módulo de glosas e recursos, que a Pontuação
  importaria.
- "Lotes enviados no mês" usa `STATUS_ENVIADOS_PADRAO`, que já está em `bdLab/sql.ts`.

**11/Dez/2026 — feito.** Dois commits, como proposto.

- Lotes (commit 1):
  - `bdLab/lotes.ts` (968 linhas): listagem, detalhe de um e de vários lotes, lotes fechados
    da prévia, fontes pagadoras, locais de origem e cobranças com testes, com `MAX_TAMANHO` e
    `MAX_LOTES_TITULO`.
  - `bdLab/lotesTitulos.ts` (276): o que os títulos leem dos lotes, ou seja, recebidos,
    recebidos por data, saldos, `dadosDosLotes` e `responsaveisFechamento`. Esse corte não
    estava na análise e foi feito porque `lotes.ts` passaria de 1.200 linhas.
  - `bdLab/lotesEnviados.ts` (60).
  - `BLOCO_RECEBIDOS` foi para `bdLab/sql.ts`, porque os títulos e a foto usam.
- Glosas e recursos (commit 2):
  - `bdLab/glosasRecursos.ts` (foto do período, requisições ainda glosadas, detalhe do recurso).
  - `bdLab/glosasRecursosLegado.ts` (histórico do apLIS).
  - `bdLab/tarefasImagensRequisicao.ts`.
- Casa definitiva de `SQL_JOIN_LOTE_RECURSO` e `SQL_REQUISICAO_GLOSADA`: `glosasRecursos.ts`.
  A Pontuação importa de lá, e `sql.ts` deixou de importar `STATUS_FOTO`.
- Imports entre módulos, declarados no cabeçalho de quem importa:
  - `statusLabelRecurso` passou a ser exportado de `glosasRecursos.ts`, porque o legado usa.
  - O legado importa `type LotesMeta` de `lotes.ts`.
  - A foto importa `textoDaMensagemTarefa` de `tarefasImagensRequisicao.ts`.
  - Nenhum desses imports forma ciclo.
- `bdLab.ts` caiu de 2438 para 219 linhas: só o cabeçalho e os reexports. Os 148 nomes
  públicos continuam e nenhum importador mudou.
- Movido por faixa de linhas com script. Conferido que toda linha não vazia do original aparece
  nos arquivos novos; as diferenças são imports, cabeçalhos, `export` nos itens compartilhados e
  comentários que diziam "acima" ou "bdLab.ts" e agora apontam o arquivo.
- Para a 21 (vistos na revisão, não bloqueiam):
  - `BLOCO_RECEBIDOS` agora também fatia ids de requisição e de lote de recurso; um nome
    genérico ficaria melhor.
  - O laço por blocos se repete 8 vezes (`lotesTitulos.ts` e `glosasRecursos.ts`); dá para
    extrair um `emBlocos`.
  - `LotesMeta` pode ir para um módulo comum.
  - `lotes.ts` e `conexao.ts` remetem ao cabeçalho do `bdLab.ts`, que a 21 apaga.

**Verificação:**
- `tsc` com tsconfig temporário que inclui `api/`: os mesmos 5 erros antigos (os 2 `replaceAll`
  foram junto para `lotes.ts`). Com `--noUnusedLocals`, nada novo em `bdLab/`.
- `eslint` em `bdLab.ts` e `bdLab/`: limpo.
- `npm test`: 328 arquivos e 3881 testes passando, sem alteração em teste.
- Mesmas consultas antes e depois: 27 funções movidas rodadas contra o MySQL no código de
  54e8fcdd e no novo. O JSON das saídas é idêntico (882 KB). Foram comparados:
  - lotes de nov/2026 e dez/2026, detalhe do 7461, vários lotes, fechados desde 15/11;
  - fontes, locais e cobranças;
  - recebidos, saldos, dados, recebidos por data e responsáveis de 60 lotes;
  - lotes enviados de nov/2026;
  - foto de out/2026, ainda glosadas, detalhe do recurso, glosas e recursos do legado, detalhe
    de um recurso;
  - tarefas, imagens e arquivo (hash) de duas requisições;
  - glosa por convênio da Pontuação.
- `npm run dev` contra o banco de teste, logado como administrador (link mágico). Chamadas
  `/api` em 200, sem erro no console nem no log do dev:
  - Faturas: 68 lotes de dez/2026, "dados até 10/12/2026"; lote 7461 com 44 requisições.
  - Contas a Receber: Total das requisições R$ 4.073.644,18 / 13.085; saldo por operadora;
    "Conferir baixas com o apLIS" em 200.
  - Glosas e Recursos: Dashboard, Glosas recentes, Acompanhamento dos recursos e Calendário de
    recursos (342 atrasados).
  - Indicadores de nov/2026: R$ 1.232.142,54 e 4.017 requisições; Pontuação em 200.
  - Calendário de envios: 19 atrasados.
  - Recebimento de guias e Situação das guias.

**16/Dez/2026 — "Atualizar" de Glosas e Recursos.** Liberado pelo usuário, porque o banco de
teste existe para isso. Rodei no `npm run dev`, logado como administrador:
- Dezembro/2026: `glosas-recursos-sincronizar` em 200. Vieram 0 requisições e 0 lotes de
  recurso, porque ainda não há glosa nos lotes do mês.
- Outubro/2026: 507 requisições e 10 lotes de recurso sincronizados, apLIS até 15/12/2026. A
  sincronização anterior era de 13/11.
  - O Dashboard continua com R$ 3.878,52 glosados em 19 requisições.
  - Glosas sem recurso com prazo vencido foi de R$ 146.994,88 (2.025 requisições) para
    R$ 147.283,77 (2.029), porque o backup é mais novo.
  - Aging e Saldo por operadora (CASSI, AMIL) foram preenchidos.
- Sem erro no console nem no log do dev.
