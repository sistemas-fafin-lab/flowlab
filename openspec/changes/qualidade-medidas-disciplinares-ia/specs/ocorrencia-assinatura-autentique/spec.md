## MODIFIED Requirements

### Requirement: Termo de ciência por colaborador
Depois do envio para ciência, cada envolvido SHALL ler o registro no FlowLab, escrever a manifestação opcional (até 2000 caracteres) e acionar Gerar termo e assinar. O FlowLab SHALL gerar um PDF exclusivo daquele colaborador, com:
- número do registro, fato, descrição e orientação do supervisor;
- a classificação e a medida disciplinar aplicadas a ele, quando houver medida;
- a manifestação;
- o texto do termo ("Declaro que li o conteúdo da ocorrência ... Esta assinatura comprova ciência; não significa concordância nem reconhecimento de responsabilidade.").

O PDF SHALL ser enviado ao Autentique com dois signatários em sequência: o colaborador, depois o supervisor. O termo MUST NOT conter outros envolvidos, as manifestações deles nem as medidas deles.

#### Scenario: Colaborador gera o termo
- **WHEN** Fernanda escreve a manifestação e clica em Gerar termo e assinar
- **THEN** um documento é criado no Autentique com Fernanda e depois Ana Paula como signatárias, o link aparece na pendência de Fernanda e a manifestação não pode mais ser alterada

#### Scenario: Gerar o termo duas vezes
- **WHEN** o colaborador já tem um termo em andamento e tenta gerar outro
- **THEN** o FlowLab mostra o termo existente em vez de criar um novo

#### Scenario: Medida no termo
- **WHEN** Sophia recebeu Advertência escrita e Cristina Orientação verbal, e Sophia gera o termo
- **THEN** o PDF de Sophia mostra "Advertência escrita" e não menciona Cristina nem a medida dela

### Requirement: Registro final
Quando o supervisor conclui a resolução, a Qualidade SHALL escolher quem assina pela Diretoria, entre os usuários ativos com `canAssinarOcorrenciasDiretoria`, e o FlowLab SHALL gerar o PDF do Registro final. O PDF SHALL conter:
- identificação, descrição, impactos, classificação e justificativa;
- os envolvidos, cada um com sua classificação e medida disciplinar;
- a tratativa e a ciência de cada envolvido (assinada ou recusa), com as manifestações;
- a resolução, as ações tomadas e a linha do tempo resumida.

O PDF SHALL ser enviado ao Autentique com o supervisor como primeiro signatário, seguido da Qualidade (quem gerou) e da pessoa escolhida da Diretoria, as duas últimas sem ordem entre si.

#### Scenario: Gerar o Registro final
- **WHEN** a Qualidade escolhe Helena Duarte para a Diretoria e gera o Registro final
- **THEN** o documento vai ao Autentique com o supervisor, a Qualidade e Helena como signatários, e o registro mostra a pendência de cada um

#### Scenario: Ninguém com a permissão da Diretoria
- **WHEN** nenhum usuário ativo tem `canAssinarOcorrenciasDiretoria`
- **THEN** a geração é bloqueada com a orientação de pedir a permissão à TI

#### Scenario: Medidas no Registro final
- **WHEN** o registro tem dois envolvidos com medidas diferentes
- **THEN** o Registro final lista cada envolvido com a sua classificação e a sua medida
