# ocorrencia-registro-fluxo Specification

## Purpose
TBD - created by archiving change qualidade-ocorrencias-tratativa. Update Purpose after archive.
## Requirements
### Requirement: Registro de ocorrência pela Qualidade
Usuários com `canManageQualidade` SHALL poder criar um registro de ocorrência do zero ou a partir de uma ocorrência sincronizada do apLIS, e editá-lo enquanto estiver em rascunho. O registro SHALL receber o número `OC-AAAA-NNNN`, sequencial por ano. O formulário SHALL ter data do fato, unidade, motivo (`qa_motivos_ocorrencia`), descrição, providências imediatas, impactos (opcional), requisição (opcional), setor (departamento do RH), setores relacionados (opcional), colaboradores envolvidos (colaboradores do RH), classificação Baixo, Médio, Alto ou Crítico, justificativa da classificação e evidências (opcional). Ao partir de uma linha sincronizada, o sistema SHALL trazer data, requisição, motivo e os textos curados pela Qualidade, e MUST NOT copiar o texto bruto do apLIS.

#### Scenario: Criar rascunho do zero
- **WHEN** a Qualidade abre Novo registro, preenche a descrição e salva o rascunho
- **THEN** o registro é criado com número `OC-2026-NNNN` e status Rascunho, visível só para quem tem acesso à Qualidade

#### Scenario: Abrir registro a partir da linha sincronizada
- **WHEN** a Qualidade clica em Abrir registro na curadoria de uma ocorrência sincronizada
- **THEN** o formulário abre com a data, a requisição, o motivo e o resumo curado preenchidos, sem a descrição bruta do apLIS

#### Scenario: Usuário sem permissão de gestão
- **WHEN** alguém sem `canManageQualidade` tenta criar ou editar um registro
- **THEN** o banco recusa a operação com "Só a Qualidade (Gerenciar Qualidade) pode fazer isso."

### Requirement: Evidências do registro
A Qualidade SHALL poder anexar evidências (PDF, PNG, JPEG ou WEBP, até 10 MB cada) enquanto o registro está em rascunho, marcar cada uma como visível ou não ao colaborador e removê-la. Os arquivos MUST ficar em bucket privado, legíveis só por quem pode ver o registro; o colaborador SHALL ver apenas as marcadas como visíveis, a partir do envio para ciência.

#### Scenario: Evidência oculta ao colaborador
- **WHEN** a Qualidade anexa um print e desmarca "visível ao colaborador"
- **THEN** supervisor, Qualidade e Diretoria abrem o arquivo, e o colaborador não o vê na tela nem consegue baixá-lo

### Requirement: Envio ao supervisor do setor
A Qualidade SHALL poder enviar o rascunho ao supervisor quando data do fato, motivo, descrição, setor, classificação, justificativa e ao menos um envolvido estiverem preenchidos. O supervisor SHALL ser um responsável do departamento em `departamento_responsaveis` que não esteja entre os envolvidos; com mais de um candidato, a Qualidade MUST escolher quem recebe. Supervisor e envolvidos MUST ter conta no FlowLab e e-mail. O supervisor escolhido SHALL ficar gravado no registro no momento do envio.

#### Scenario: Setor com um responsável
- **WHEN** a Qualidade envia um registro do Cadastro, que tem só Ana Paula como responsável
- **THEN** o registro passa a Com o supervisor, com Ana Paula fixada como supervisora e o prazo calculado

#### Scenario: Setor com mais de um responsável
- **WHEN** o setor tem dois responsáveis e a Qualidade não escolhe um
- **THEN** o envio é bloqueado com "O setor tem mais de um responsável: escolha quem recebe."

#### Scenario: O envolvido é o único responsável
- **WHEN** o único responsável do setor está entre os envolvidos
- **THEN** o envio é bloqueado com a orientação de cadastrar outro responsável no RH

#### Scenario: Envolvido sem conta
- **WHEN** um envolvido não tem conta no FlowLab ou não tem e-mail
- **THEN** o formulário mostra o aviso ao escolhê-lo e o envio é bloqueado, nomeando quem está sem conta

### Requirement: Tratativa do supervisor
Somente o supervisor fixado no registro SHALL poder registrar a tratativa enquanto o registro está Com o supervisor: análise, conversa com o colaborador (realizada ou não), orientação dada e se precisa de treinamento. O supervisor SHALL poder salvar e continuar depois, e enviar para ciência quando análise e orientação estiverem preenchidas.

#### Scenario: Enviar para ciência
- **WHEN** o supervisor preenche análise e orientação e clica em Enviar para ciência
- **THEN** o registro passa a Aguardando ciência e cada envolvido recebe um aviso na central de notificações

#### Scenario: Outro usuário tenta tratar
- **WHEN** um usuário que não é o supervisor fixado chama a tratativa
- **THEN** o banco recusa com "Só o supervisor que recebeu o registro ... pode fazer isso."

### Requirement: Devolução à Qualidade
O supervisor SHALL poder devolver o registro à Qualidade enquanto ele está Com o supervisor, informando o que falta. O registro MUST voltar a Rascunho, com o motivo visível para a Qualidade, e o prazo MUST ser zerado; um novo prazo começa no reenvio.

#### Scenario: Devolução por falta de informação
- **WHEN** o supervisor devolve com "Falta o número da guia reemitida"
- **THEN** o registro volta a Rascunho, a Qualidade vê "Devolvido pelo supervisor: Falta o número da guia reemitida" em Pede sua atenção e o prazo fica vazio até o reenvio

### Requirement: Ciência de cada envolvido
Cada envolvido SHALL cumprir a etapa de ciência de uma de duas formas: o Termo de ciência assinado por ele e pelo supervisor, ou a recusa registrada (pelo próprio colaborador no Autentique, ou pelo supervisor no FlowLab, com motivo). Ninguém MUST assinar em nome do colaborador. O registro SHALL passar a Aguardando resolução quando todos os envolvidos tiverem cumprido a ciência.

#### Scenario: Dois envolvidos, um assinou
- **WHEN** um de dois envolvidos tem o termo assinado e o outro ainda não
- **THEN** o registro continua Aguardando ciência e o supervisor vê a pendência do segundo

#### Scenario: Impedimento registrado pelo supervisor
- **WHEN** o supervisor registra "Colaborador afastado" para o único envolvido pendente
- **THEN** a recusa fica gravada com autor e data, e o registro passa a Aguardando resolução

### Requirement: Resolução do supervisor
Enquanto o registro está Aguardando resolução, o supervisor fixado SHALL registrar o que foi feito para resolver e as ações tomadas (Orientação à equipe, Revisão de procedimento, Treinamento, Outra). Com a resolução preenchida, o supervisor SHALL poder concluí-la, o que gera o Registro final e muda o registro para Assinatura final.

#### Scenario: Resolução sem texto
- **WHEN** o supervisor tenta concluir sem descrever o que foi feito
- **THEN** a operação é recusada com "Registre o que foi feito para resolver antes de assinar."

### Requirement: Devolução ao supervisor na etapa final
A Qualidade SHALL poder devolver o registro ao supervisor enquanto ele está em Assinatura final, informando o que falta na resolução. O registro MUST voltar a Aguardando resolução com a versão incrementada, o Registro final em andamento MUST ser cancelado no Autentique, e os termos de ciência MUST continuar valendo.

#### Scenario: Resolução insuficiente
- **WHEN** a Qualidade devolve com "A resolução não diz como a equipe vai conferir pacientes com dois cadastros"
- **THEN** o supervisor recebe a pendência com esse motivo, o Registro final anterior aparece como cancelado e a ciência dos colaboradores continua registrada

### Requirement: Conclusão
O registro SHALL passar a Concluída quando o Registro final tiver as assinaturas do supervisor, da Qualidade e da Diretoria administrativa, com Qualidade e Diretoria em qualquer ordem.

#### Scenario: Diretoria assina por último
- **WHEN** a Qualidade já assinou e a Diretoria assina o Registro final
- **THEN** o registro fica Concluída com a data de conclusão, e a Qualidade e o supervisor são avisados

### Requirement: Cancelamento
Somente a Qualidade SHALL poder cancelar um registro antes da conclusão, com justificativa obrigatória. O registro MUST ficar Cancelada, sem nada excluído, e os documentos pendentes no Autentique MUST ser cancelados.

#### Scenario: Cancelar registro duplicado
- **WHEN** a Qualidade cancela com "Duplicado da OC-2026-0150"
- **THEN** o registro aparece como Cancelada no histórico, com a justificativa na linha do tempo

#### Scenario: Cancelar depois de concluído
- **WHEN** a Qualidade tenta cancelar um registro Concluída
- **THEN** a operação é recusada

### Requirement: Prazos
O prazo SHALL ser calculado no envio ao supervisor: 3 dias úteis (segunda a sexta, sem feriados) a partir da data do envio, cobrindo a tratativa, as assinaturas do Termo de ciência e a resolução concluída. Quantidade de dias e forma de contagem (úteis ou corridos) MUST vir de `qa_parametros`. Não SHALL haver prazo de resolução separado. Atraso SHALL ser um marcador calculado, nunca um status.

#### Scenario: Envio numa sexta
- **WHEN** a Qualidade envia o registro na sexta-feira 11/12/2026
- **THEN** o prazo é 16/12/2026

#### Scenario: Ciência fora do prazo
- **WHEN** em 18/12/2026 o termo de um envolvido ainda não está assinado, com prazo em 16/12/2026
- **THEN** a Qualidade e o supervisor veem o marcador "2 dias fora do prazo", e o status continua Aguardando ciência

#### Scenario: Resolução fora do prazo
- **WHEN** em 18/12/2026 a ciência está completa mas a resolução não foi concluída, com prazo em 16/12/2026
- **THEN** o registro mostra "2 dias fora do prazo", e o status continua Aguardando resolução

### Requirement: Escrita só por funções de transição
As tabelas do registro MUST aceitar apenas leitura direta (RLS). Toda mudança de conteúdo, status ou assinatura MUST passar por uma função `SECURITY DEFINER` que confere o status atual e quem chama, e que grava o evento da linha do tempo na mesma transação.

#### Scenario: Update direto pelo cliente
- **WHEN** um usuário autenticado tenta um `update` direto no status do registro
- **THEN** o banco recusa por falta de policy de escrita

### Requirement: Visibilidade por papel
A Qualidade (`canViewQualidade` ou `canManageQualidade`) SHALL ver todos os registros. O supervisor SHALL ver os registros em que está fixado, a partir do envio. A Diretoria (`canAssinarOcorrenciasDiretoria`) SHALL ver os registros em Assinatura final e Concluída. O colaborador SHALL ver, dos registros em que é envolvido e a partir do envio para ciência, apenas descrição, orientação, evidências liberadas e a própria manifestação e ciência; MUST NOT ver análise, classificação, outros envolvidos nem as manifestações deles.

#### Scenario: Colaborador consulta o registro
- **WHEN** um envolvido abre o registro liberado para ciência
- **THEN** ele vê a descrição, a orientação e as evidências liberadas, e não vê a análise do supervisor nem os outros envolvidos

#### Scenario: Usuário sem vínculo
- **WHEN** um usuário que não é da Qualidade, nem supervisor, envolvido ou Diretoria lista os registros
- **THEN** nenhum registro é retornado

### Requirement: Permissão da Diretoria
O catálogo de permissões SHALL ter `canAssinarOcorrenciasDiretoria`, concedida por migração apenas ao cargo Administrador; a TI atribui aos demais cargos.

#### Scenario: Catálogo e cargo Administrador
- **WHEN** o teste de permissões roda
- **THEN** a chave está no catálogo e a migração do registro a concede ao Administrador

### Requirement: Linha do tempo e auditoria
Cada transição, devolução, recusa, assinatura, alteração de prazo e cancelamento SHALL gerar um evento com ação, status anterior e novo, autor, data e justificativa quando houver. Alterações do registro SHALL também ir para `qa_auditoria`.

#### Scenario: Consultar histórico
- **WHEN** a Qualidade abre um registro concluído
- **THEN** a linha do tempo mostra, em ordem, criação, envio, devoluções, assinaturas e conclusão, com autor e justificativas

### Requirement: Notificações de etapa
O sistema SHALL avisar pela central de notificações do FlowLab, com link para a tela correta e sem dados da ocorrência no texto: o supervisor quando recebe o registro, quando uma ciência é cumprida e quando a resolução é devolvida; a Qualidade quando o registro é devolvido, quando a resolução é concluída e quando o registro é concluído; os envolvidos quando o registro é liberado para ciência; e a Diretoria quando há Registro final para assinar.

#### Scenario: Supervisor recebe
- **WHEN** a Qualidade envia o registro OC-2026-0152
- **THEN** o supervisor recebe "OC-2026-0152 chegou para você tratar até 16/12/2026." com link para Minhas ocorrências

