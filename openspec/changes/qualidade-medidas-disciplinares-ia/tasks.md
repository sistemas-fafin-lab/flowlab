## 1. Banco (migration aditiva)

- [x] 1.1 Criar as tabelas `qa_medidas_disciplinares` (departamento_id, nome, ordem, descricao, reincidencias_a_partir, risco_minimo, ativo; unique por departamento e ordem entre os ativos) e `qa_departamento_config` (departamento_id, janela_meses padrão 12, pastas_pop text[])
- [x] 1.2 Criar a tabela `qa_pops` (notion_page_id unique, pasta, titulo, url, conteudo, notion_editado_em, ativo, sincronizado_em) e o parâmetro do POP de critérios em `qa_parametros`
- [x] 1.3 Criar as tabelas `qa_importacao_lotes` e `qa_importacao_itens` (D4)
- [x] 1.4 Adicionar colunas em `qa_ocorrencia_envolvidos`: classificacao, medida_id, medida_outra_texto, justificativa, ia_sugestao jsonb, ia_divergencia_justificativa. Backfill da classificação a partir do registro
- [x] 1.5 Adicionar `origem` (padrão 'flowlab', check flowlab/importada) e `registrado_originalmente_por` em `qa_ocorrencia_registros`
- [x] 1.6 Funções de escrita das medidas e da config (Manage), com desativação em vez de delete quando o degrau está em uso
- [x] 1.7 Ajustar `qa_oc_salvar_rascunho` para receber os dados por envolvido e derivar a classificação e a justificativa do registro. Bloquear o envio sem a justificativa de divergência
- [x] 1.8 Adicionar a guarda `origem = 'flowlab'` nas funções de transição existentes
- [x] 1.9 Criar `qa_oc_possiveis_duplicatas` e `qa_oc_confirmar_importacao` (D7)
- [x] 1.10 Storage: incluir o mime do DOCX no bucket, criar policies de insert e select para `importacoes/` (Manage) e estender `qa_oc_pode_ver_anexo` aos anexos importados
- [x] 1.11 `qa_oc_minhas_ciencias`: devolver a classificação e a medida só do próprio envolvido, sem `ia_sugestao`. Registros importados ficam de fora
- [ ] 1.12 RLS de leitura (View/Manage) para as tabelas novas, GRANTs e teste da migration no projeto de teste

## 2. POPs do Notion

- [x] 2.1 Adicionar `@notionhq/client` e as variáveis `NOTION_TOKEN` e `NOTION_POPS_PAGE_ID`
- [x] 2.2 `api/_lib/qualidade/popsNotion.ts`: percorrer pastas e páginas, converter blocos em markdown e fazer o upsert incremental por `last_edited_time`, desativando as páginas que sumiram. Deve ser retomável, com orçamento de ~45 s por chamada e retorno `{concluido, pendentes}`. Com teste da conversão e da regra incremental
- [x] 2.3 Ação `pops-sincronizar` no dispatcher (Manage ou `CRON_SECRET`) e cron diário em `vercel.json`. O botão do front repete a chamada até `concluido`

## 3. Classificação por IA (servidor)

- [x] 3.1 `classificacaoRisco.ts`: funções puras para montar o histórico (janela, cancelados, próprio registro), contar reincidência total e por motivo, escolher a escada e calcular o degrau-base (reincidência efetiva = mesmo motivo + ⌊outros ÷ 2⌋). Com testes
- [x] 3.3 Prompt e cliente Gemini com saída JSON estruturada, `QUALIDADE_GEMINI_MODEL` e timeout de 40 s. Parser que valida a `medida_id` contra a escada, com o degrau-base como reserva. Com teste do parser
- [x] 3.4 Ação `classificar-envolvido` no dispatcher (Manage), devolvendo a sugestão com os POPs usados e os avisos (sem escada, sem POP)

## 4. Medidas Disciplinares (front)

- [x] 4.1 Cliente de dados das medidas, da config e dos POPs no módulo de qualidade
- [x] 4.2 `MedidasDisciplinaresPage` em `/qualidade/riscos/medidas`: lista de departamentos com degraus, janela, data dos POPs e aviso "Sem escada"
- [x] 4.3 Drawer de edição da escada e da config (pastas do Notion), com o botão "Sincronizar POPs". Somente leitura sem Manage
- [x] 4.4 Rota em `App.tsx`, card no `RiscosDashboardPage` e item de menu se couber

## 5. Etapa Classificação do registro (front)

- [x] 5.1 Card por envolvido com risco, seletor de medida (escada resolvida), justificativa e selo "Sugerido pela IA"
- [x] 5.2 Disparo automático, "Reclassificar", estado "Sugestão desatualizada" e fallback manual com "Tentar novamente"
- [x] 5.3 Campo obrigatório de divergência quando o valor final difere da sugestão. Gravar a sugestão no payload do rascunho
- [x] 5.4 Exibir risco e medida por envolvido no detalhe do registro e na revisão (passo 4)

- [x] 5.5 Em Minhas ocorrências, mostrar ao colaborador a própria classificação e medida na leitura antes do termo

## 6. Documentos assinados

- [x] 6.1 `pdfOcorrencia.ts`: incluir a classificação e a medida do próprio colaborador no termo de ciência, e de todos os envolvidos no Registro final. Atualizar `pdfOcorrencia.test.ts`

## 7. Importação de ocorrências antigas (servidor)

- [x] 7.1 Adicionar `mammoth`. `leituraOcorrenciaAntiga.ts` com o prompt do de-para, o schema JSON e o parser. Com teste usando o modelo de documento
- [x] 7.2 Casamento de colaborador por nome: similaridade, prioridade ao departamento, inativos inclusos. Com teste
- [x] 7.3 Ação `importacao-ler-item` (caminho imediato, um item por chamada)
- [x] 7.4 Ação `importacao-preparar-item` (sobe o arquivo à File API ou extrai o texto do DOCX, um item por chamada) e ação `importacao-criar-batch` (`ai.batches.create` com `fileData`). Verificar antes o suporte do modelo a batch com `responseSchema`
- [x] 7.5 Ação `importacao-consultar-batches` (Manage ou `CRON_SECRET`) e cron diário: grava os itens e notifica no sino quem criou o lote, com `INSERT` em `user_notifications`
- [x] 7.6 Workflow do GitHub Actions a cada 10 min chamando `importacao-consultar-batches`, com o secret `CRON_SECRET`

## 8. Importação (front)

- [x] 8.1 Botão "Importar ocorrências antigas" com upload (PDF/JPG/PNG/DOCX, 10 MB) e escolha automática do caminho (≤15 imediato com progresso, >15 batch)
- [x] 8.2 Aba "Importações" em `OcorrenciasPage`: lotes com status e itens, consultando os lotes em batch a cada 60 s enquanto a aba estiver aberta
- [x] 8.3 Tela de revisão em duas colunas (DOCX exibido em HTML com `mammoth`): campos editáveis, casamento de colaboradores, medida da época por envolvido, assinatura, aviso de duplicata, "Juntar com…", "Confirmar" e "Descartar"
- [x] 8.4 Selo "Importada" e "Registrado originalmente por" na lista e no detalhe de registros

## 9. Entrega

- [ ] 9.1 Variáveis de ambiente na Vercel (produção e preview) e checklist da integração do Notion para o admin
- [ ] 9.2 Gerar a lista de departamentos de produção e os campos da escada para a Speaker A
- [ ] 9.3 `npm run build`, testes e verificação manual dos fluxos (classificação, lote ≤15, lote >15, revisão) no projeto de teste
