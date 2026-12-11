# 17: Consultas ao MySQL do Faturamento: núcleo

**What to build:** o módulo de consultas do Faturamento ao MySQL de backup do laboratório (cerca de 4800 linhas, o arquivo que mais muda no projeto) começa a ser dividido. A conexão e o código da glosa vão para um módulo próprio; o arquivo atual reexporta tudo, então nenhum dos 56 importadores muda.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Nenhuma consulta SQL muda; os testes existentes do Faturamento passam sem alteração.
- [x] Roteiro: Faturas, Contas a Receber, Glosas e Recursos, Indicadores, Calendário de envios, Comparativos e Situação de Guias.
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments

**11/Dez/2026 — feito** (não commitado).

- `api/_lib/faturamento/bdLab/conexao.ts` (171 linhas): pool e `comConexao`, `bdLabConfigurado`,
  `dadoAte`, as conversões (`numero`, `inteiroOuNulo`, `texto`, `dataIso`), `ParametroSql` e o
  cache em memória (`EntradaCache`, `doCache`, `daCache`, `TTL_PADRAO`). É o que todos os
  assuntos das issues 18 a 20 vão importar.
- `api/_lib/faturamento/bdLab/glosa.ts` (238 linhas): `resolverCodigoGlosa`,
  `procedimentoTemGlosa`, `glosasDoDemonstrativo` + `chaveGlosaDemonstrativo`,
  `calcularPendenciaProcedimento` e `glosasDasRequisicoes` (ranking de códigos dos
  Comparativos: é só código de glosa, sem dependência de comparativos).
- `bdLab.ts` caiu de 4793 para 4428 linhas; importa os dois módulos e reexporta o que já era
  público (`bdLabConfigurado`, `comConexao`, as funções de glosa e seus tipos). Nenhum dos
  importadores mudou. O rótulo do log (`[faturamento/bdLab]`) e a mensagem de erro são os
  mesmos.
- Movido por faixa de linhas com script: toda linha não vazia do original aparece uma vez nos
  três arquivos (só ganhou `export` onde o outro arquivo precisa); as únicas linhas novas são
  imports, reexports e o cabeçalho dos módulos novos. Nenhum SQL mudou.

**Verificação:**
- `tsc` com um tsconfig temporário que inclui `api/` (nenhum tsconfig do projeto inclui):
  mesma contagem de erros por arquivo antes e depois (os 5 antigos de `bdLab.ts`, `replaceAll`
  e `{}`). `tsc -p tsconfig.app.json`: os 25 antigos.
- `eslint` em `bdLab.ts` e `bdLab/`: limpo.
- `npm test`: 328 arquivos, 3881 testes passando (`bdLab.test.ts` e `bdLabErro.test.ts` sem
  alteração).
- `npm run dev` contra o banco de teste, logado como administrador (link mágico), todas as
  chamadas `/api` em 200 e sem erro no console nem no log do dev:
  - Faturas: 68 lotes de dez/2026, "dados até 10/12/2026"; lote 7461 aberto (44 requisições,
    pendência por procedimento).
  - Contas a Receber: Dashboard, Envios, Pendências (sem NF) e Comparativos. O ranking de
    códigos de glosa de 10/2026 veio com 1705 "VALOR APRESENTADO A MAIOR" e 1426.
  - Glosas e Recursos: Dashboard (pendências de todo o período), Glosas recentes,
    Acompanhamento dos recursos e Calendário de recursos (342 lotes atrasados, com os códigos).
    Dezembro ainda não sincronizado no banco de teste; não cliquei em "Atualizar".
  - Indicadores (novembro), Calendário de envios (19 atrasados) e Situação de Guias.
