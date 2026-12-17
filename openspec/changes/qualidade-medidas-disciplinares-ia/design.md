## Context

O registro de ocorrência (`qa_ocorrencia_registros`, wizard em `RegistroFormDrawer.tsx`) já tem `classificacao` (baixo/médio/alto/crítico) e `justificativa_classificacao` no nível do registro, mas nenhum campo de medida disciplinar. Os envolvidos ficam em `qa_ocorrencia_envolvidos`, que aponta para `public.colaboradores`. O colaborador está ligado a um departamento por `colaboradores.departamento_id`, que aponta para `departamentos`. Toda escrita nessas tabelas passa por funções `SECURITY DEFINER qa_oc_*`, e a leitura é limitada por `qa_oc_pode_ver_registro`.

A IA do projeto é o Gemini (`@google/genai`). O padrão usado hoje é uma chamada `generateContent` com o arquivo embutido em base64 e `AbortSignal.timeout` (ver `api/_lib/atendimento/geminiPedidoMedico.ts`). A Batch API e o Notion nunca foram usados. O plano Hobby da Vercel limita o projeto a 12 functions, por isso toda rota da Qualidade passa pelo dispatcher `api/qualidade/[action].ts` (`maxDuration: 60`). Já existem notificações no sino (`qa_oc_notificar` → `user_notifications`) e 10 crons em `vercel.json`.

O modelo de documento antigo, um DOCX com seções I a IX, foi lido na sessão de definição. O de-para das seções está em specs/qualidade-importacao-ocorrencias-antigas.

## Goals / Non-Goals

**Goals:**
- Escada de medidas por departamento, com medida e risco gravados por envolvido.
- A IA sugere e o humano decide. Sugestão e valor final ficam gravados separados, para auditoria.
- Importar o histórico em papel e DOCX para que ele conte na reincidência.
- POPs do Notion disponíveis para a IA sem depender do Notion no momento da classificação.

**Non-Goals:**
- Incluir no histórico as ocorrências sincronizadas do apLIS (`qa_ocorrencias`).
- Gerar documento de advertência para o RH ou aplicar a medida no cadastro do colaborador.
- Editar registros importados (para corrigir, cancela-se e reimporta-se).
- Busca semântica ou embeddings sobre os POPs. O texto vai inteiro no prompt (ver D5).
- Classificação por IA de registros já enviados ou concluídos.

## Decisions

### D1. Risco e medida por envolvido, com o registro derivado
Colunas novas em `qa_ocorrencia_envolvidos`:
- `classificacao`, `medida_id` (FK `qa_medidas_disciplinares`, nullable), `medida_outra_texto` e `justificativa`;
- `ia_sugestao jsonb`, com risco, medida_id, justificativa, modelo, pops_usados [{id, editado_em}], historico_ids e gerado_em;
- `ia_divergencia_justificativa`.

`qa_ocorrencia_registros.classificacao` passa a ser o maior risco entre os envolvidos. A justificativa do registro passa a ser a junção das justificativas, calculadas em `qa_oc_salvar_rascunho`. Assim, PDFs, filtros e dashboards que já leem a coluna continuam funcionando.

- *Alternativa descartada:* uma tabela separada `qa_ocorrencia_classificacoes`. É desnecessária, porque a relação é 1:1 com o envolvido.

### D2. A regra da escada é escrita em código, a IA só justifica e ajusta
`api/_lib/qualidade/classificacaoRisco.ts` concentra a regra que não precisa de IA, como função pura e testada:
- monta o histórico (janela, exclusão de cancelados e do próprio registro);
- conta a reincidência total e a com o mesmo motivo;
- escolhe a escada (a do departamento do colaborador, senão a do departamento da ocorrência);
- calcula o **degrau-base**: o maior degrau em que `reincidencias_a_partir <= reincidência efetiva` (mesmo motivo + ⌊outros motivos ÷ 2⌋) e `risco_minimo <= risco`.

O Gemini recebe o contexto e o degrau-base. Ele devolve um JSON validado: `{risco, medida_id, justificativa}`. A `medida_id` precisa pertencer à escada enviada. Fora dela, o sistema cai no degrau-base.

- *Por quê:* o comportamento fica previsível e auditável, e a IA não inventa medida.
- *Alternativa descartada:* deixar a IA escolher livremente, o que é imprevisível e difícil de contestar.

### D3. Classificação num handler síncrono, um envolvido por chamada
Nova ação `classificar-envolvido` no dispatcher. A autorização é `autorizarQualidade` com Manage. O front chama em paralelo, uma vez por envolvido, com timeout de 40 s no servidor. O histórico é montado no servidor com o service role e vai ao prompt sem mascaramento de nomes (decisão da Qualidade em 16/12/2026). A sugestão só é gravada quando o rascunho é salvo, porque ela vai no payload de `qa_oc_salvar_rascunho`. Por isso não existe escrita fora das funções de transição.

### D4. Importação em dois caminhos, com um único formato de item
Tabelas `qa_importacao_lotes` (status, total, modo `imediato|batch`, `gemini_batch_name`, criado_por) e `qa_importacao_itens`. Cada item guarda:
- o caminho no storage e o tipo;
- o status: `pendente|lido|erro|confirmado|descartado`;
- os dados extraídos (`extraido jsonb`) e as edições do revisor (`revisado jsonb`);
- `assinado`, `item_principal_id` (para juntar versões) e `registro_id`.

**Storage:**
- Os arquivos sobem para o bucket `qa-ocorrencias-anexos`, em `importacoes/<lote_id>/<item_id>.<ext>`. A migration acrescenta o mime do DOCX ao bucket.
- Novas policies de storage permitem a quem tem Manage inserir e ler sob o prefixo `importacoes/`.
- `qa_oc_pode_ver_anexo` passa a resolver também os caminhos `importacoes/…` através de `qa_ocorrencia_anexos.caminho`.
- Ao confirmar, o arquivo **não é movido**: a linha de anexo aponta para o caminho original.

**Leitura:**
- **Até 15 arquivos:** o front chama `importacao-ler-item` uma vez por item, em sequência. Cada chamada cabe nos 60 s.
- **Mais de 15:**
  - O front chama `importacao-preparar-item` uma vez por item. Essa ação sobe o PDF ou a imagem à File API (`ai.files.upload`), ou extrai o texto do DOCX com `mammoth`, e guarda o `file_uri`. Fazer isso por item evita estourar os 60 s com 40 arquivos de 10 MB.
  - Depois, `importacao-criar-batch` cria o job com `ai.batches.create`, com as requisições inline referenciando `fileData`. O SDK instalado (`@google/genai` 1.52.0) tem `ai.batches.create/get/list/cancel`.
  - O suporte do modelo escolhido a batch com `responseSchema` e `fileData` é verificado na tarefa 7.4. Se não houver, o prompt pede JSON e o parser valida à mão.
- **Consulta do job:** `importacao-consultar-batches` chama `ai.batches.get` nos lotes abertos e grava `extraido` de cada item. Ver D6 para quem dispara essa consulta.
- **Notificação:** é feita por `INSERT` direto em `user_notifications`, com o service role. `qa_oc_notificar` tem EXECUTE revogado de todos e não é chamada da API.

**Extração:**
- **Nomes:** os textos são gravados como estão no documento, sem mascarar nomes (decisão da Qualidade em 16/12/2026).

O limiar de 15 é uma constante no código. O mesmo prompt e o mesmo parser (`leituraOcorrenciaAntiga.ts`) servem aos dois caminhos.

- *Alternativa descartada:* sempre usar o batch. Isso piora a experiência em lotes pequenos, que são o caso comum.

### D5. POPs copiados para o banco, com o texto inteiro no prompt
Tabela `qa_pops`: notion_page_id (unique), pasta, título, url, conteúdo em markdown, `notion_editado_em`, ativo e sincronizado_em.

A sincronização usa `@notionhq/client`. A estrutura foi conferida no Notion em 16/12/2026:
- A raiz "Procedimentos Operacionais Padrão (POPs)" tem cerca de 30 **subpáginas-pasta**: Análises Clínicas, Histologia, Triagem, Núcleo de Notificações, Gestão da Qualidade, Biossegurança (GERAL) etc. São páginas, não bancos de dados.
- Cada pasta tem as páginas de POP como filhas. A Histologia, por exemplo, tem 28.
- A raiz também tem páginas que não são POP, como Lab Points e Convênios. Só entram as pastas vinculadas a algum departamento ou ao POP de critérios.

A sincronização é **retomável**. Cada chamada trabalha cerca de 45 s e devolve `{concluido, pendentes}`:
1. Lista as pastas e as páginas, e compara `last_edited_time` com `notion_editado_em`.
2. Baixa os blocos das páginas alteradas até o tempo acabar.
3. Desativa as páginas que não vierem mais.

O botão "Sincronizar POPs" repete as chamadas até `concluido`. O cron diário faz uma passada por dia e termina o que faltar nos dias seguintes. A primeira carga completa é feita pelo botão.

`qa_departamento_config` guarda o departamento, a janela em meses e `pastas_pop text[]`. O POP de critérios fica em `qa_parametros`.

Os POPs de um setor cabem na janela de contexto do Gemini. O texto vai inteiro, cortado em ~200 mil caracteres com aviso no log. *Shortcut:* sem RAG. Se os POPs de algum setor passarem desse corte, aí vale indexar.

- *Alternativa descartada:* MCP ou Notion ao vivo. O MCP não roda na Vercel, e consultar o Notion ao vivo esbarra em limite de uso e em quedas.

### D6. Crons pelo dispatcher, com agendamento limitado pelo plano Hobby
Os crons novos apontam para `/api/qualidade/pops-sincronizar` e `/api/qualidade/importacao-consultar-batches`. Os handlers aceitam `Authorization: Bearer $CRON_SECRET`, o mesmo padrão de `api/_lib/faturamento/autorizacao.ts`, além do usuário com Manage. Nenhuma function nova é criada.

O plano Hobby **só permite cron diário**: todos os 10 crons atuais rodam no máximo uma vez por dia. Por isso a consulta do lote em batch tem três gatilhos:
1. **Aba aberta:** enquanto a aba Importações está aberta, o front chama a consulta a cada 60 s.
2. **Cron diário:** um cron da Vercel roda uma vez por dia, como reserva.
3. **Agendador externo (aprovado):** um workflow do GitHub Actions com `schedule` a cada 10 minutos, que chama a consulta com `CRON_SECRET`. É grátis e faz o aviso no sino chegar até ~10 min depois do fim do job, mesmo com a aba fechada.

### D7. Registro importado criado por uma função própria
`qa_oc_confirmar_importacao(p_item_id, p_dados)`, `SECURITY DEFINER`:
- valida Manage e confere que todo envolvido tem um `colaborador_id`;
- cria o registro com `origem='importada'`, `status='concluida'`, `registrado_originalmente_por` e o número com o **ano da data do fato**;
- insere envolvidos com classificação e medida, cria as linhas de anexo apontando para os caminhos `importacoes/…` (sem mover arquivo), com os nomes da spec, e marca o item como confirmado.

`qa_oc_minhas_ciencias` passa a devolver a classificação e a medida **só do próprio envolvido**, nunca `ia_sugestao` nem dados de outros envolvidos.

As funções de transição existentes ganham a guarda `origem = 'flowlab'`. A detecção de duplicata é uma função de leitura separada (`qa_oc_possiveis_duplicatas`), chamada na revisão.

### D8. Front
- **Página de Medidas:** `MedidasDisciplinaresPage` (lista de departamentos + drawer da escada), seguindo os drawers de Riscos.
- **Etapa 3 do wizard:** passa a ter um card por envolvido, com risco (os botões atuais), seletor de medida, justificativa, selo "Sugerido pela IA", o campo de divergência quando o usuário diverge, e "Reclassificar".
- **Aba Importações em `OcorrenciasPage`:** lista de lotes, e uma tela de revisão em duas colunas com "Confirmar", "Descartar" e "Juntar com…". À esquerda fica o documento: o PDF e a imagem são exibidos como estão, e o DOCX é convertido para HTML com `mammoth` no front, para leitura. À direita ficam os campos.
- **Cores:** seguem a skill `flowlab-cores`. O visual será trabalhado com `frontend-design` na implementação.

### D9. Modelo
`QUALIDADE_GEMINI_MODEL`, com padrão `gemini-3.8-flash`, usado na classificação e na importação. A saída é estruturada (`responseMimeType: application/json` + `responseSchema`), e o parser também é validado à mão, como em `leituraPedidoMedico.ts`.

## Risks / Trade-offs

- **[Transcrição errada de manuscrito alimentando reincidência]** → A revisão humana é obrigatória, com o documento ao lado. Nada vira registro sem confirmação.
- **[Batch do Gemini pode levar até 24 h ou expirar]** → O status fica visível no lote. Em caso de erro, o lote vai para Erro com a opção de reenviar. Os arquivos ficam no storage até a confirmação.
- **[Nomes de colaboradores e pacientes vão ao Gemini e ficam nos textos]** → Aceito pela Qualidade, igual ao que já se escreve à mão nos registros.
- **[Departamento do RH sem pastas de POP vinculadas]** → A IA classifica com o aviso "Sem POP vinculado", e a página de Medidas mostra a pendência.
- **[Colaborador sem `departamento_id`]** → Usa a escada do departamento da ocorrência (é a reserva da D2).
- **[Plano Hobby: 12 functions]** → Nada de function nova, só ações no dispatcher (D6).

## Migration Plan

1. Migration única, aditiva:
   - tabelas novas e colunas em envolvidos e registros, com `origem` padrão 'flowlab';
   - funções e guardas;
   - RLS de leitura por View/Manage.
   Registros existentes: `classificacao` do envolvido = `classificacao` do registro (backfill).
2. Deploy da API e do front. Variáveis `NOTION_TOKEN`, `NOTION_POPS_PAGE_ID` e `QUALIDADE_GEMINI_MODEL` em produção e preview.
3. Um admin do Notion cria a integração interna e compartilha a página de POPs. Depois disso, rodar "Sincronizar POPs".
4. A Qualidade cadastra as escadas e vincula as pastas. Até lá, a IA sugere só o risco.
5. **Rollback:** reverter o deploy do front e da API. As colunas novas são aditivas, então podem ficar no banco sem efeito.

## Open Questions

- Nenhuma. Decidido em 16/12/2026: GitHub Actions a cada 10 min (D6); reincidência efetiva = mesmo motivo + ⌊outros motivos ÷ 2⌋, janela padrão 12 meses, canceladas fora (D2).
- **Departamentos para a Speaker A:** a lista sai do banco de produção (`SELECT nome FROM departamentos WHERE ativo ORDER BY nome`). Ainda não foi gerada.
