# ocorrencia-assinatura-autentique Specification

## Purpose
TBD - created by archiving change qualidade-ocorrencias-tratativa. Update Purpose after archive.
## Requirements
### Requirement: Todas as assinaturas pelo Autentique
As assinaturas do registro de ocorrência (colaborador, supervisor, Qualidade e Diretoria administrativa) SHALL ser feitas no Autentique, sobre PDFs gerados pelo FlowLab. O FlowLab MUST NOT ter assinatura nativa por senha para este fluxo. Os signatários SHALL ser identificados pelo e-mail da conta no FlowLab.

#### Scenario: Assinatura fora do Autentique
- **WHEN** alguém tenta concluir uma etapa de assinatura sem o retorno do Autentique
- **THEN** a etapa não avança

### Requirement: Termo de ciência por colaborador
Depois do envio para ciência, cada envolvido SHALL ler o registro no FlowLab, escrever a manifestação opcional (até 2000 caracteres) e acionar Gerar termo e assinar. O FlowLab SHALL gerar um PDF exclusivo daquele colaborador, com número do registro, fato, descrição, orientação do supervisor, a manifestação e o texto do termo ("Declaro que li o conteúdo da ocorrência ... Esta assinatura comprova ciência; não significa concordância nem reconhecimento de responsabilidade."). O PDF SHALL ser enviado ao Autentique com dois signatários em sequência: o colaborador, depois o supervisor. O termo MUST NOT conter outros envolvidos nem as manifestações deles.

#### Scenario: Colaborador gera o termo
- **WHEN** Fernanda escreve a manifestação e clica em Gerar termo e assinar
- **THEN** um documento é criado no Autentique com Fernanda e depois Ana Paula como signatárias, o link aparece na pendência de Fernanda e a manifestação não pode mais ser alterada

#### Scenario: Gerar o termo duas vezes
- **WHEN** o colaborador já tem um termo em andamento e tenta gerar outro
- **THEN** o FlowLab mostra o termo existente em vez de criar um novo

### Requirement: Registro final
Quando o supervisor conclui a resolução, a Qualidade SHALL escolher quem assina pela Diretoria, entre os usuários ativos com `canAssinarOcorrenciasDiretoria`, e o FlowLab SHALL gerar o PDF do Registro final, com identificação, descrição, impactos, classificação e justificativa, envolvidos, tratativa, ciência de cada envolvido (assinada ou recusa) com as manifestações, resolução, ações tomadas e linha do tempo resumida. O PDF SHALL ser enviado ao Autentique com o supervisor como primeiro signatário, seguido da Qualidade (quem gerou) e da pessoa escolhida da Diretoria, as duas últimas sem ordem entre si.

#### Scenario: Gerar o Registro final
- **WHEN** a Qualidade escolhe Helena Duarte para a Diretoria e gera o Registro final
- **THEN** o documento vai ao Autentique com o supervisor, a Qualidade e Helena como signatários, e o registro mostra a pendência de cada um

#### Scenario: Ninguém com a permissão da Diretoria
- **WHEN** nenhum usuário ativo tem `canAssinarOcorrenciasDiretoria`
- **THEN** a geração é bloqueada com a orientação de pedir a permissão à TI

### Requirement: Webhook do Autentique
O FlowLab SHALL receber os eventos do Autentique numa rota pública que MUST validar a autenticidade do evento (segredo do webhook) e ignorar documentos que não conhece. Ao receber uma assinatura, SHALL gravar signatário, papel e data no documento. Ao completar as assinaturas de um documento, SHALL avançar o registro: a ciência daquele colaborador fica cumprida (Termo de ciência) ou o registro fica Concluída (Registro final). Eventos repetidos MUST NOT duplicar efeitos.

#### Scenario: Termo totalmente assinado
- **WHEN** chega o evento de que Ana Paula assinou o termo de Fernanda, depois de Fernanda
- **THEN** a ciência de Fernanda fica cumprida e, se ela era a última pendente, o registro passa a Aguardando resolução

#### Scenario: Evento sem assinatura válida
- **WHEN** a rota recebe uma requisição com segredo inválido
- **THEN** responde 401 e nada muda

#### Scenario: Evento repetido
- **WHEN** o Autentique reenvia o mesmo evento de assinatura
- **THEN** o estado do registro e a linha do tempo não mudam

### Requirement: Recusa no Autentique
Quando um signatário recusa um documento no Autentique, o FlowLab SHALL encerrar aquele documento. Recusa do colaborador no Termo de ciência SHALL ser registrada como recusa daquele envolvido, com o motivo informado no Autentique, e a ciência dele fica cumprida. Recusa do supervisor, da Qualidade ou da Diretoria SHALL ser registrada na linha do tempo e deixar o documento como recusado, para a Qualidade decidir entre gerar de novo ou devolver.

#### Scenario: Colaborador recusa
- **WHEN** Fernanda recusa o termo no Autentique com "Não concordo com o relato"
- **THEN** o envolvido fica com recusa registrada e esse motivo, e o supervisor é avisado

### Requirement: Cancelamento de documentos no Autentique
O FlowLab SHALL cancelar no Autentique o Registro final em andamento quando a Qualidade devolve ao supervisor, e todos os documentos em andamento quando a Qualidade cancela o registro. Documentos já assinados MUST permanecer guardados.

#### Scenario: Cancelamento do registro com termo pendente
- **WHEN** a Qualidade cancela um registro com um termo aguardando assinatura
- **THEN** o termo é cancelado no Autentique e aparece como cancelado no registro

### Requirement: Guarda do PDF assinado
Quando um documento é totalmente assinado, o FlowLab SHALL baixar o PDF assinado do Autentique e guardá-lo no bucket privado do registro, registrando também o id e o link do documento no Autentique. Quem pode ver o registro SHALL poder baixar os PDFs assinados; o colaborador, só o próprio termo.

#### Scenario: Baixar Registro final
- **WHEN** a Qualidade abre um registro concluído
- **THEN** ela baixa o PDF do Registro final com as assinaturas, guardado no FlowLab

#### Scenario: Falha ao baixar do Autentique
- **WHEN** o download do PDF assinado falha no webhook
- **THEN** a assinatura continua registrada e o download é tentado de novo no próximo evento ou na abertura do registro

