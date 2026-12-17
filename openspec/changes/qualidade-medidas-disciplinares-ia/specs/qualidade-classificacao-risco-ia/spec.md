## ADDED Requirements

### Requirement: Disparo da classificação por IA
Na etapa Classificação do registro, o sistema SHALL pedir à IA uma sugestão para cada envolvido quando o registro tiver motivo, setor e ao menos um envolvido. Envolvidos sem sugestão disparam o pedido ao abrir a etapa. O botão "Reclassificar" SHALL refazer o pedido para todos. Uma sugestão SHALL ficar marcada como desatualizada quando o motivo, o setor ou o envolvido mudar depois dela.

#### Scenario: Primeira abertura da etapa
- **WHEN** a Qualidade chega à Classificação com motivo, setor e dois envolvidos preenchidos
- **THEN** cada envolvido mostra o carregamento e depois o risco, a medida e a justificativa sugeridos

#### Scenario: Motivo alterado depois da sugestão
- **WHEN** a Qualidade volta ao passo 1 e troca o motivo
- **THEN** a Classificação mostra "Sugestão desatualizada" com o botão Reclassificar

### Requirement: Fontes da classificação
A IA SHALL receber, para cada envolvido:
- o histórico de ocorrências do colaborador dentro da janela de reincidência do departamento dele: registros do FlowLab que não foram cancelados e ocorrências importadas confirmadas, cada uma com data, motivo, descrição, classificação e medida aplicada;
- as contagens de reincidência total e com o mesmo motivo;
- os POPs vinculados ao departamento;
- o POP de critérios de risco;
- a escada de medidas do departamento.

O registro em edição MUST NOT entrar no próprio histórico. Ocorrências sincronizadas do apLIS (`qa_ocorrencias`) MUST NOT entrar no histórico.

#### Scenario: Reincidência no mesmo motivo
- **WHEN** Cristina teve 1 ocorrência de "Falha de identificação" há 4 meses e a nova também é "Falha de identificação"
- **THEN** a IA recebe reincidência total 1 e mesmo motivo 1, e a justificativa cita essa reincidência

#### Scenario: Ocorrência fora da janela
- **WHEN** a única ocorrência anterior tem 14 meses e a janela do departamento é 12
- **THEN** ela não conta como reincidência

### Requirement: Escada usada para cada envolvido
A medida sugerida e as opções do seletor SHALL vir da escada do departamento do colaborador no RH. Quando esse departamento não tiver degraus ativos, SHALL valer a escada do departamento da ocorrência. Quando nenhum dos dois tiver degraus, a IA SHALL sugerir só risco e justificativa, e o seletor de medida SHALL ficar vazio com o aviso "Setor sem escada de medidas".

#### Scenario: Colaborador de outro setor
- **WHEN** um colaborador da Triagem é envolvido numa ocorrência do setor Análises Clínicas e a Triagem tem escada
- **THEN** o seletor de medida desse envolvido mostra os degraus da Triagem

#### Scenario: Nenhuma escada
- **WHEN** nem o departamento do colaborador nem o da ocorrência têm degraus
- **THEN** a sugestão traz risco e justificativa, sem medida, e o aviso aparece

### Requirement: Sugestão editável e auditada
A sugestão SHALL pré-preencher risco, medida e justificativa de cada envolvido, e todos os campos SHALL ser editáveis. O sistema SHALL gravar a sugestão original da IA (risco, medida, justificativa, modelo e versões dos POPs usados) separada do valor final. Quando o risco ou a medida final for diferente do sugerido, a justificativa da divergência MUST ser preenchida para enviar o registro ao supervisor. O risco do registro (`classificacao`) SHALL ser o maior risco entre os envolvidos.

#### Scenario: Aceitar a sugestão
- **WHEN** a Qualidade mantém Crítico e Advertência escrita sugeridos para Sophia
- **THEN** o envio não pede justificativa de divergência, e o registro fica com classificação Crítico

#### Scenario: Divergir da IA
- **WHEN** a Qualidade troca o risco de Sophia de Alto para Médio
- **THEN** o campo "Por que diverge da IA" se torna obrigatório, e o envio fica bloqueado até ser preenchido

### Requirement: Classificação nunca bloqueia o registro
Falha, tempo esgotado ou ausência de configuração da IA MUST NOT impedir que se salve ou envie o registro. Nesses casos, os campos SHALL ficar vazios para preenchimento manual, com a mensagem do motivo e o botão "Tentar novamente". Sem POP vinculado, a sugestão SHALL vir com o aviso "Sem POP vinculado ao setor".

#### Scenario: Gemini fora do ar
- **WHEN** a chamada à IA falha ou passa do tempo limite
- **THEN** o envolvido mostra "Não foi possível sugerir. Preencha manualmente." e a Qualidade consegue enviar o registro preenchendo risco e justificativa à mão
