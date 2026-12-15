## 1. Banco (migração 20261211120000, ainda não aplicada)

- [x] 1.1 Trocar `qa_ocorrencia_assinaturas` e o hash por `qa_ocorrencia_documentos` (tipo, envolvido_id, versao, autentique_id, link, status, signatarios jsonb, caminho_pdf_assinado, cancelamento_pendente)
- [x] 1.2 Prazo único: `prazo_supervisor_em` (3 dias úteis do envio) cobre tratativa, ciência e resolução; sem prazo de resolução separado
- [x] 1.3 Exigir e-mail em supervisor e envolvidos no `qa_oc_enviar_supervisor`
- [x] 1.4 Criar `qa_oc_salvar_manifestacao` e as funções de preparação `qa_oc_preparar_termo` e `qa_oc_preparar_registro_final(diretoria_user_id)` (rodam como o usuário, conferem vínculo e status, travam a manifestação e devolvem os dados do PDF)
- [x] 1.5 Criar as funções só para service_role: `qa_oc_registrar_documento` e `qa_oc_aplicar_documento` (idempotente: grava assinaturas e recusas novas, marca recusa do colaborador, cumpre a ciência, conclui o registro)
- [x] 1.6 Ajustar `qa_oc_devolver_supervisor` e `qa_oc_cancelar` para marcar documentos em andamento como cancelados (com `cancelamento_pendente`), e remover `qa_oc_assinar_*`
- [x] 1.7 Ajustar o marcador de pendências (`qa_oc_minhas_pendencias`) e a leitura do colaborador (`qa_oc_minhas_ciencias`) para documentos, e a policy do bucket para os PDFs assinados (colaborador lê só o próprio termo)
- [x] 1.8 Atualizar o teste em PGlite (scratchpad) para o ciclo com documentos: termo por envolvido, recusa via Autentique, devolução na etapa 5, cancelamento, prazo 11/12 → 16/12, evento repetido sem efeito, RLS por papel

## 2. Permissão

- [x] 2.1 Adicionar `canAssinarOcorrenciasDiretoria` ao catálogo (`src/utils/permissions.ts`) e ao Administrador na migração
- [x] 2.2 Registrar a chave em `CHAVES_POSTERIORES` de `src/utils/permissions.test.ts`

## 3. Autentique no servidor

- [x] 3.1 Confirmar na documentação da conta o formato da autenticação do webhook e se há grupos de ordem de signatários; registrar a resposta no design
- [x] 3.2 Cliente GraphQL mínimo em `api/_lib/qualidade/autentique.ts` (criar documento com signatários e ordem, buscar documento, cancelar documento, baixar PDF assinado) usando `AUTENTIQUE_TOKEN`
- [x] 3.3 Montagem dos PDFs em `api/_lib/qualidade/pdfOcorrencia.ts` com `jspdf` (Termo de ciência e Registro final), com teste do conteúdo (termo sem outros envolvidos; registro final com as seções do POP-QL-01)
- [x] 3.4 Handler `ocorrencia-gerar-termo` (colaborador) e `ocorrencia-gerar-registro-final` (Qualidade, com quem assina pela Diretoria)
- [x] 3.5 Handlers `ocorrencia-devolver-supervisor` e `ocorrencia-cancelar`: transição como o usuário e depois cancelamento no Autentique, com reconciliação do `cancelamento_pendente`
- [x] 3.6 Handler `autentique-webhook`: valida o segredo, relê o documento na API, aplica com `qa_oc_aplicar_documento` e baixa o PDF assinado para o bucket; teste com evento válido, segredo inválido e evento repetido
- [x] 3.7 Ação `ocorrencia-atualizar-documentos` (reconciliar sob demanda) e registro de todas as ações no dispatcher `api/qualidade/[action].ts`

## 4. Camada de dados do front

- [x] 4.1 Adaptar `src/modules/qualidade/ocorrenciaRegistros.ts`: tipos com documentos, chamadas novas (manifestação, gerar termo, gerar registro final, devolver/cancelar pela API, atualizar do Autentique, baixar PDF assinado); remover `confirmarSenha`, `assinarCiencia`, `assinarResolucao` e `assinarFinal`
- [x] 4.2 Adaptar `domain/ocorrenciaRegistro.ts` e o teste: atraso de ciência valendo em `com_supervisor` e `com_colaborador`, atraso da resolução, pendências de ciência por documento

## 5. Telas da Qualidade

- [x] 5.1 Remover o modal de senha (`ModalAssinatura`) de `components/registros/ui.tsx`
- [x] 5.2 Painel lateral: documentos (status por signatário, link, PDF assinado), botão Gerar Registro final com escolha da Diretoria, Assinar abre o Autentique, Atualizar do Autentique
- [x] 5.3 Lista Registros: Pede sua atenção com Registros finais aguardando a Qualidade e atrasos de ciência e resolução
- [x] 5.4 Conferir o seletor Sincronizadas do apLIS / Registros e a ação Abrir registro na curadoria (já escritos)

## 6. Minhas ocorrências

- [x] 6.1 Seção Para minha ciência: Ler → Manifestar-se → Gerar termo e assinar (abre o Autentique); histórico com o termo assinado para baixar
- [x] 6.2 Seção Do meu setor: Para tratar, Aguardando ciência (link do termo para o supervisor assinar e Registrar recusa), Para registrar a resolução (mesmo prazo do envio e Concluir resolução sem senha), Acompanhando
- [x] 6.3 Seção Aguardando a Diretoria: abrir o Registro final no Autentique
- [x] 6.4 Exportar a página em `src/modules/qualidade/index.ts`, rota `/minhas-ocorrencias` em `src/App.tsx` (só login, dentro de `QualidadeProviders`) e item de menu com contador em `src/components/Layout.tsx`

## 7. Verificação e entrega

- [x] 7.1 `tsc` e `vitest` limpos nos arquivos novos e alterados; eslint sem erro neles (os 4 erros do `Layout.tsx` e as 4 falhas de PDF do EPI e do gerador de orçamento já existiam)
- [x] 7.2 Copiar o plano para `.scratch/qualidade-ocorrencias-tratativa/spec.md` (convenção do repositório)
- [ ] 7.3 Criar as envs na Vercel e cadastrar o webhook no Autentique (com o usuário)
  - Ida e volta no sandbox (`AUTENTIQUE_SANDBOX=true`), antes da 7.5: `link.short_link` vem preenchido para os dois signatários do termo (ordenado) e os três do Registro final; o dono da conta aparece ou não em `signatures` (se aparecer sem `action`, deixar o filtro de `paraAssinaturas` só em `SIGN`); host de `files.signed` e se o download precisa do token; onde fica o id do documento no payload de `signature.*` e o formato do header `X-Autentique-Signature`
- [ ] 7.4 Aplicar a migração no Supabase (com confirmação do usuário)
- [ ] 7.5 Homologar com a Qualidade: um registro real nas 5 etapas, uma devolução em cada ponto e uma recusa
