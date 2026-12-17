## Why

Hoje a Qualidade escolhe o risco e a medida disciplinar de cada ocorrência "de cabeça". Não há escada de medidas por setor, o histórico anterior ao FlowLab está em papel e nos DOCX, e ninguém confere reincidência nem o POP do setor de forma sistemática. O resultado são medidas inconsistentes entre setores e reincidências que passam sem ser notadas. Os setores fazem atividades diferentes, então a régua precisa ser por setor e precisa considerar o histórico completo do colaborador, incluindo o antigo.

## What Changes

- **Medidas disciplinares por departamento:**
  - Nova página `/qualidade/riscos/medidas`, com um card no painel de Riscos. Nela, cada departamento do RH tem uma escada progressiva de medidas. Cada degrau tem nome, ordem, descrição, reincidências a partir de qual número e risco mínimo.
  - Cada departamento tem também uma janela de reincidência (padrão: 12 meses) e o vínculo com suas pastas de POP no Notion.
  - Só `canManageQualidade` edita; `canViewQualidade` visualiza.
- **Medida por envolvido no registro:** a etapa Classificação do novo registro passa a ter, para cada envolvido, risco, medida disciplinar (da escada do departamento do colaborador, com a do departamento da ocorrência como reserva) e justificativa. O risco do registro passa a ser o maior entre os envolvidos.
- **Classificação de risco por IA:**
  - **Quando:** dispara com colaborador + motivo + setor preenchidos, e pode ser refeita pelo botão "Reclassificar".
  - **O que sugere:** risco, justificativa e medida para cada envolvido.
  - **Contexto:** histórico do colaborador (registros do FlowLab e ocorrências antigas importadas), POPs do setor, POP de critérios de risco e escada do setor.
  - **Só sugestão:** a sugestão fica gravada ao lado do valor final. Divergir da IA exige justificativa.
  - **Nunca bloqueia:** se faltar escada, POP ou a IA falhar, o formulário segue em modo manual.
- **Importação de ocorrências antigas:**
  - **Entrada:** upload de PDF, JPG, PNG e DOCX.
  - **Leitura:** até 15 arquivos, o Gemini processa na hora. Acima de 15, vai pela Batch API do Gemini, com job assíncrono consultado por cron e aviso no sino ao terminar.
  - **Revisão:** tudo cai numa fila de revisão, com o documento ao lado. Ali o revisor confirma os campos, os colaboradores (casados com o RH), a assinatura e possíveis duplicatas, e pode juntar versões da mesma ocorrência.
  - **Resultado:** ao confirmar, nasce um registro `concluida` com origem importada e anexo "Ocorrência assinada antiga" ou "Ocorrência antiga (sem assinatura)".
- **POPs do Notion:** cópia incremental dos POPs para o banco pela API oficial do Notion, com cron diário e botão "Sincronizar POPs". A IA lê essa cópia, e cada classificação guarda quais versões de POP usou.
- **Documentos assinados:** o termo de ciência mostra a medida do próprio colaborador; o registro final mostra a medida de todos.

## Capabilities

### New Capabilities
- `qualidade-medidas-disciplinares`: escada de medidas por departamento do RH, janela de reincidência, vínculo com POPs e a página de cadastro em Riscos.
- `qualidade-classificacao-risco-ia`: sugestão de risco, justificativa e medida por envolvido a partir do histórico, dos POPs e da escada, com auditoria entre sugestão e valor final.
- `qualidade-importacao-ocorrencias-antigas`: upload, leitura por IA (na hora ou em lote via Batch API), fila de revisão, casamento de colaboradores, detecção de duplicatas e criação do registro importado.
- `qualidade-pops-notion`: sincronização incremental dos POPs do Notion para o FlowLab e consulta por departamento.

### Modified Capabilities
- `ocorrencia-registro-fluxo`: a classificação passa a ser por envolvido, com medida disciplinar e sugestão da IA. Passa a existir o registro com origem importada, criado já concluído, sem supervisor nem assinaturas.
- `ocorrencia-assinatura-autentique`: o termo de ciência e o registro final passam a exibir a medida disciplinar.
- `minhas-ocorrencias`: o colaborador vê a própria classificação e medida antes de assinar o termo; nunca a sugestão da IA nem a de outros envolvidos.

## Impact

- **Banco (Supabase):**
  - Tabelas novas: `qa_medidas_disciplinares` e `qa_departamento_config` (janela, POPs vinculados), `qa_pops`, `qa_importacao_lotes` e `qa_importacao_itens`.
  - Colunas novas em `qa_ocorrencia_envolvidos`: risco, medida, sugestão da IA, justificativa de divergência.
  - Colunas novas em `qa_ocorrencia_registros`: `origem`, `registrado_originalmente_por`.
  - Novas funções `SECURITY DEFINER qa_oc_*`, e ajuste de `qa_oc_salvar_rascunho`.
- **API (Vercel):** novas ações em `api/qualidade/[action].ts` para classificar com IA, ler arquivo de importação, criar lote em batch e sincronizar POPs. Dois crons novos em `vercel.json` (consulta dos lotes e sincronização do Notion). `maxDuration` para `api/qualidade`.
- **Front:**
  - Página nova de Medidas e card no painel de Riscos.
  - Etapa 3 de `RegistroFormDrawer.tsx`.
  - Aba "Importações" com a fila de revisão em `OcorrenciasPage`.
- **PDF:** `api/_lib/qualidade/pdfOcorrencia.ts`.
- **Dependências:**
  - Novas: `@notionhq/client` e `mammoth` (DOCX).
  - Já existente: `@google/genai`, onde a Batch API passa a ser usada.
- **Variáveis de ambiente:** `NOTION_TOKEN`, `NOTION_POPS_PAGE_ID`, `QUALIDADE_GEMINI_MODEL` (padrão `gemini-3.8-flash`).
- **Fora do código:**
  - Criar a integração interna no Notion e compartilhar com ela a página "Procedimentos Operacionais Padrão (POPs)".
  - A Qualidade cadastrar as escadas por departamento.
