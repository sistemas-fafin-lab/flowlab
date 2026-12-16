## Context

- A aba `/qualidade/ocorrencias` lista `qa_ocorrencias`, sincronizada do apLIS, com curadoria. Ela não muda: o registro com tratativa é uma entidade nova que pode apontar para uma linha sincronizada.
- Supervisor e colaborador vêm do RH: `departamentos`, `departamento_responsaveis` e `colaboradores.user_profile_id`. `colaboradores` só pode ser lida com `canViewColaboradores`, e `qa_motivos_ocorrencia` só pela Qualidade.
- O repositório já segue estes padrões:
  - Transições atômicas por função `SECURITY DEFINER`, como `quotation_record_manager_decision`.
  - Rotas de servidor concentradas no dispatcher `api/qualidade/[action].ts`, por causa do limite de functions na Vercel.
  - Webhook público validado: `ti-waha-webhook`.
  - Avisos na central de notificações: `INSERT` em `user_notifications`.
  - PDF com `jspdf`: `pdfRelatorioEpi.ts`.
- O Autentique é novo no projeto. A API é GraphQL (`https://api.autentique.com.br/v2/graphql`), com token Bearer, criação de documento por upload multipart e webhooks de assinatura e recusa.
- O working tree já tem uma versão com assinatura nativa (senha + hash), sem commit e sem migração aplicada: a migração `20261211120000_qa_ocorrencia_registros.sql`, testada em PGlite, `ocorrenciaRegistros.ts` e os componentes em `components/registros/`. Ela será adaptada, não descartada.

## Goals / Non-Goals

**Goals:**
- Fluxo de 5 etapas, com o status sempre decidido no banco e uma linha do tempo completa.
- As quatro assinaturas pelo Autentique, com o PDF assinado guardado no FlowLab.
- Visibilidade por papel garantida por RLS e por leitura projetada do colaborador.
- Um só prazo parametrizável (tratativa, ciência e resolução), com marcador de atraso.

**Non-Goals:**
- E-mail próprio, tarefa diária de prazo, prorrogação, feriados.
- Importação de histórico, análise por IA, indicadores e relatórios (fases 2 a 4).
- Escrever de volta no apLIS, que continua só sendo lido.

## Decisions

### D1. Modelo de dados
São quatro tabelas `qa_ocorrencia_*`, mais o bucket privado `qa-ocorrencias-anexos`:

- **`registros`:** conteúdo das etapas, `status`, `versao`, `supervisor_id` e `supervisor_nome` fixados no envio, `prazo_supervisor_em` (prazo único da etapa do supervisor), `devolucao_motivo` e os nomes gravados no registro (motivo, supervisor, quem criou).
- **`envolvidos`:** colaborador, manifestação, recusa (motivo, quem registrou, origem `autentique` ou `supervisor`).
- **`documentos`:** um por PDF enviado ao Autentique. Campos: `tipo` (`termo_ciencia`, `registro_final`), `envolvido_id` (só no termo), `versao`, `autentique_id`, `status` (`em_andamento`, `assinado`, `recusado`, `cancelado`), `signatarios` em jsonb (papel, user_profile_id, nome, e-mail, assinado_em, recusado_em, motivo), `caminho_pdf_assinado`, `cancelamento_pendente`.
- **`documento_links`:** o link de assinatura de cada signatário, sem policy de leitura. Quem tem o link assina no lugar do signatário, então cada um lê só o próprio por `qa_oc_meus_links()` (e pelo `minhas_ciencias`).
- **`eventos`** e **`anexos`:** como na versão atual.

A tabela `assinaturas` e o hash próprio saem: a prova é o certificado do Autentique, e quem assinou e quando ficam em `documentos.signatarios`.

**Alternativa descartada:** manter `assinaturas` como uma linha por assinatura, preenchida pelo webhook. Ela duplicaria o estado que já existe nos signatários do documento.

**Nomes gravados no registro:** colaboradores e motivos não são legíveis por supervisor, colaborador nem Diretoria. Gravar os nomes evita abrir RLS dessas tabelas.

### D2. Estados e transições no banco
`rascunho → com_supervisor → com_colaborador → aguardando_resolucao → validacao_final → concluida`, e `cancelada` a partir de qualquer status antes de `concluida`.

Cada ação é uma função `qa_oc_*` que trava a linha, confere o status e quem chama, grava o evento e as notificações:
- **Abertas a `authenticated`:** salvar rascunho, enviar ao supervisor, devolver à Qualidade, salvar tratativa, enviar para ciência, salvar manifestação, registrar recusa, salvar resolução.
- **Só para `service_role`:** as transições que dependem do Autentique.

Leitura:
- **Tabelas:** só policy de SELECT, via `qa_oc_pode_ver_registro()`.
- **Colaborador:** lê por `qa_oc_minhas_ciencias()`, que projeta o que ele pode ver.

Isso continua como na versão já testada; muda só o que é assinatura.

### D3. Autentique só do lado do servidor
O token do Autentique é segredo, então tudo que fala com o Autentique vai para handlers em `api/_lib/handlers/`, registrados no dispatcher `api/qualidade/[action].ts`. A exceção é o webhook, que é a function própria `api/qualidade/autentique-webhook.ts`: o HMAC é sobre o corpo cru, e o dispatcher recebe o JSON já parseado. É o mesmo motivo de `analises-clinicas/upload-documento.ts`, e o projeto passa a ter 12 functions.

| Ação | Quem chama | O que faz |
| --- | --- | --- |
| `ocorrencia-gerar-termo` | colaborador | Chama `qa_oc_preparar_termo` como o usuário (confere vínculo, trava a manifestação, devolve os dados), gera o PDF, cria o documento no Autentique e grava com `qa_oc_registrar_documento` (service role). |
| `ocorrencia-gerar-registro-final` | Qualidade | Igual, com `qa_oc_preparar_registro_final(diretoria_user_id)`. |
| `ocorrencia-devolver-supervisor` e `ocorrencia-cancelar` | Qualidade | Rodam a transição como o usuário e depois cancelam no Autentique os documentos em andamento. |
| `ocorrencia-atualizar-documentos` | qualquer sessão | Reconciliação: apaga no Autentique os cancelamentos pendentes (inclusive o termo cancelado pela recusa do supervisor), relê os documentos em andamento e baixa os PDFs que faltam. |
| `autentique-webhook` (function própria) | Autentique | Valida o segredo, relê o documento na API do Autentique e aplica o estado com `qa_oc_aplicar_documento` (service role). |

Dois cuidados nesse desenho:
- **Funções de preparação:** rodam com o JWT do usuário, para `auth.uid()` valer.
- **Gravação:** usa a service role, porque grava o que só o servidor sabe (id e link do Autentique).

**Alternativa descartada:** uma Edge Function do Supabase. O projeto já concentra integrações em `/api` na Vercel, e lá ficam as envs e o padrão de autorização.

### D4. O webhook não confia no corpo do evento
O webhook confere o HMAC-SHA256 do corpo bruto no header `X-Autentique-Signature` com `AUTENTIQUE_WEBHOOK_SECRET` (segredo do endpoint no painel de desenvolvedor do Autentique; eventos `signature.accepted`, `signature.rejected`, `document.finished`) e, para qualquer evento, busca o documento por id na API do Autentique. Aplica o estado completo de cada signatário: assinou, recusou com motivo, ou pendente.

`qa_oc_aplicar_documento` é idempotente: compara com `signatarios` e só grava eventos novos. A sequência é:
1. Documento totalmente assinado: marca `assinado`, baixa o PDF assinado para `<registro_id>/assinados/` e avança o registro (ciência cumprida ou conclusão).
2. Download falhou: a assinatura fica gravada com `caminho_pdf_assinado` vazio e o download é tentado de novo no próximo evento ou quando alguém abre o registro.

### D5. PDFs gerados no servidor
Os dois documentos são montados com `jspdf` no handler, a partir dos dados que a função de preparação devolve, e não do que o cliente envia.

O termo leva só os dados daquele colaborador. O Registro final segue as seções do POP-QL-01: identificação, descrição, impactos, classificação e justificativa, tratativa, ciência, resolução, ações e linha do tempo.

A montagem fica em funções puras em `api/_lib/qualidade/`, com teste do conteúdo, sem tela.

### D6. Ordem dos signatários
- **Termo de ciência:** colaborador, depois supervisor (ordem sequencial no Autentique).
- **Registro final:** sem ordem (`sortable: false`), porque o Autentique só ordena a lista inteira e não tem grupos; o FlowLab só conclui quando os três tiverem assinado. Na prática o supervisor já concluiu a resolução antes do documento existir.
- **Cancelamento:** `deleteDocument`. Se alguém já assinou, o Autentique só manda o documento para a lixeira e ele ainda aceita assinaturas; por isso o FlowLab ignora qualquer evento de documento marcado `cancelado`.

Signatários são identificados pelo e-mail de `user_profiles`; o envio ao supervisor já bloqueia quem está sem conta ou sem e-mail.

### D7. Prazos
- **Ciência:** `prazo_supervisor_em = qa_oc_somar_dias(envio, N, úteis)`, com N e a forma de contagem em `qa_parametros` (`ocorrencias.prazo_supervisor_dias = 3` e `..._contagem = "uteis"`). O mesmo prazo cobre a tratativa, as assinaturas do termo e a resolução (decisão da Qualidade em 14/12/2026). A tela mostra o atraso enquanto o status for `com_supervisor`, `com_colaborador` ou `aguardando_resolucao` e a data tiver passado. Não há prazo de resolução separado nem prorrogação.

### D8. Telas
O que já foi escrito no working tree é reaproveitado:
- **Qualidade:** seletor Sincronizadas do apLIS / Registros, lista e painel lateral, formulário em 4 passos.
- **`/minhas-ocorrencias`:** a tela com as seções por papel.
- **Removido:** o modal de senha.
- **Assinatura:** "Assinar" passa a abrir o link do Autentique, ou gerar o documento e depois abri-lo.
- **Novos campos:** a escolha de quem assina pela Diretoria ao gerar o Registro final.
- **Pós-assinatura:** ao voltar do Autentique, a tela recarrega.
- **Rota e menu:** a rota entra em `App.tsx` sem permissão, e o item de menu entra no `Layout` com contador de `qa_oc_minhas_pendencias()`, no mesmo molde de `useContadorAtrasados`.

## Risks / Trade-offs

- **Webhook atrasa ou não chega:** a etapa fica parada. → Ao abrir o registro, um botão "Atualizar do Autentique" chama a mesma reconciliação do webhook.
- **Falha ao cancelar no Autentique depois da transição no banco:** o documento fica vivo lá. → O documento é marcado `cancelado` no FlowLab com `cancelamento_pendente`, e a reconciliação tenta de novo. Assinatura chegando para documento cancelado é ignorada.
- **Custo por documento:** cada registro gera no mínimo N+1 documentos (um termo por envolvido mais o final), e uma devolução na etapa 5 gera mais um. → Fica visível no plano do Autentique; vale avaliar com a Qualidade.
- **E-mail do colaborador:** se mudar no FlowLab depois do envio, o documento já criado continua no e-mail antigo. → É o mesmo documento, e a Qualidade pode cancelar e gerar de novo.
- **Prova jurídica:** depende do Autentique. → Validação com jurídico e RH, como o plano já previa.
- **Dados sensíveis no PDF:** o termo e o registro final vão para um terceiro. → Não levam dados do paciente; a requisição é opcional e só o número aparece.

## Migration Plan

1. Ajustar a migração ainda não aplicada `20261211120000_qa_ocorrencia_registros.sql` (assinaturas → documentos, funções de serviço) e repetir o teste em PGlite.
2. Criar as envs na Vercel (`AUTENTIQUE_TOKEN`, `AUTENTIQUE_WEBHOOK_SECRET`, opcional `AUTENTIQUE_SANDBOX=true` na homologação) e cadastrar o endpoint `/api/qualidade/autentique-webhook` no painel de desenvolvedor do Autentique com os eventos `signature.accepted`, `signature.rejected` e `document.finished`.
3. Aplicar a migração no Supabase.
4. Publicar o front e a API. Homologar com a Qualidade: um registro real percorrendo as 5 etapas, uma devolução em cada ponto e uma recusa.
5. **Rollback:** o fluxo é isolado (tabelas e rotas novas). Basta esconder o seletor Registros e o item de menu; os dados ficam.

## Open Questions

- Confirmado na documentação (14/12/2026): webhook com HMAC em `X-Autentique-Signature`, entregas repetidas e fora de ordem, 60 req/min, `sandbox: true` para testes sem crédito. Ordem só sequencial para a lista inteira.
- O POP-QL-01 precisa de revisão pela Qualidade (investigação no FlowLab, não no Drive).
- O texto do termo de ciência precisa de validação do RH e do jurídico.
