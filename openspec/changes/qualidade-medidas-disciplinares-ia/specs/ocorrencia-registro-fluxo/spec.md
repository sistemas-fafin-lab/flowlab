## MODIFIED Requirements

### Requirement: Registro de ocorrência pela Qualidade
Usuários com `canManageQualidade` SHALL poder criar um registro de ocorrência do zero ou a partir de uma ocorrência sincronizada do apLIS, e editá-lo enquanto estiver em rascunho. O registro SHALL receber o número `OC-AAAA-NNNN`, sequencial por ano. O formulário SHALL ter:
- data do fato, unidade, motivo (`qa_motivos_ocorrencia`), descrição, providências imediatas, impactos (opcional) e requisição (opcional);
- setor (departamento do RH), setores relacionados (opcional) e colaboradores envolvidos (colaboradores do RH);
- para cada envolvido: classificação Baixo, Médio, Alto ou Crítico, medida disciplinar (opcional, da escada do departamento) e justificativa;
- evidências (opcional).

A classificação do registro SHALL ser o maior risco entre os envolvidos, e a justificativa do registro SHALL reunir as justificativas dos envolvidos. Ao partir de uma linha sincronizada, o sistema SHALL trazer data, requisição, motivo e os textos curados pela Qualidade, e MUST NOT copiar o texto bruto do apLIS.

#### Scenario: Criar rascunho do zero
- **WHEN** a Qualidade abre Novo registro, preenche a descrição e salva o rascunho
- **THEN** o registro é criado com número `OC-2026-NNNN` e status Rascunho, visível só para quem tem acesso à Qualidade

#### Scenario: Abrir registro a partir da linha sincronizada
- **WHEN** a Qualidade clica em Abrir registro na curadoria de uma ocorrência sincronizada
- **THEN** o formulário abre com a data, a requisição, o motivo e o resumo curado preenchidos, sem a descrição bruta do apLIS

#### Scenario: Usuário sem permissão de gestão
- **WHEN** alguém sem `canManageQualidade` tenta criar ou editar um registro
- **THEN** o banco recusa a operação com "Só a Qualidade (Gerenciar Qualidade) pode fazer isso."

#### Scenario: Risco do registro com dois envolvidos
- **WHEN** Sophia fica com Crítico e Cristina com Alto
- **THEN** o registro é salvo com classificação Crítico

### Requirement: Envio ao supervisor do setor
A Qualidade SHALL poder enviar o rascunho ao supervisor quando data do fato, motivo, descrição, setor e ao menos um envolvido estiverem preenchidos e cada envolvido tiver classificação e justificativa. Quando a classificação ou a medida final de um envolvido divergir da sugestão da IA, a justificativa da divergência MUST estar preenchida. O supervisor SHALL ser um responsável do departamento em `departamento_responsaveis` que não esteja entre os envolvidos; com mais de um candidato, a Qualidade MUST escolher quem recebe. Supervisor e envolvidos MUST ter conta no FlowLab e e-mail. O supervisor escolhido SHALL ficar gravado no registro no momento do envio.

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

#### Scenario: Envolvido sem classificação
- **WHEN** um dos dois envolvidos está sem classificação ou justificativa
- **THEN** o envio é bloqueado nomeando o envolvido pendente

#### Scenario: Divergência sem justificativa
- **WHEN** a medida final de um envolvido difere da sugerida pela IA e o campo de divergência está vazio
- **THEN** o envio é bloqueado com "Explique por que a classificação diverge da sugestão da IA."

## ADDED Requirements

### Requirement: Origem do registro
Todo registro SHALL ter origem FlowLab (criado pelo fluxo) ou Importada (criado pela importação de ocorrências antigas). Registros importados SHALL nascer com status Concluída, MUST NOT ter supervisor, prazos, ciência nem documentos do Autentique, e SHALL ser exibidos com o selo "Importada" na lista e no detalhe. Registros importados MUST NOT poder ser editados pelas funções de transição do fluxo; a correção SHALL ser feita cancelando o registro e importando de novo.

#### Scenario: Registro importado na lista
- **WHEN** a Qualidade abre a lista de registros
- **THEN** os registros importados aparecem com o selo "Importada" e o nome de quem registrou originalmente

#### Scenario: Tentar enviar importado ao supervisor
- **WHEN** alguém chama o envio ao supervisor para um registro importado
- **THEN** o banco recusa a operação, porque o registro já está concluído
