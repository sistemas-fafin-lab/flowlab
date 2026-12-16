# minhas-ocorrencias Specification

## Purpose
TBD - created by archiving change qualidade-ocorrencias-tratativa. Update Purpose after archive.
## Requirements
### Requirement: Tela Minhas ocorrências
A rota `/minhas-ocorrencias` SHALL estar aberta a qualquer usuário logado, sem permissão específica, e mostrar só as seções que se aplicam a quem está logado: Do meu setor (supervisor fixado em algum registro), Para minha ciência (envolvido em registro liberado) e Aguardando a Diretoria (`canAssinarOcorrenciasDiretoria`). Sem nada em nenhuma seção, SHALL mostrar um estado vazio explicando que as pendências aparecem ali.

#### Scenario: Usuário sem vínculo
- **WHEN** um usuário que não é supervisor, envolvido nem Diretoria abre a tela
- **THEN** vê só o estado vazio

#### Scenario: Supervisor que também é envolvido em outro registro
- **WHEN** Ana Paula é supervisora de um registro e envolvida em outro
- **THEN** a tela mostra as seções Do meu setor e Para minha ciência

### Requirement: Seção Do meu setor
A seção SHALL agrupar os registros do supervisor em Para tratar (com prazo e marcador de atraso), Aguardando ciência (por envolvido pendente, com o link do termo e a ação Registrar recusa), Para registrar a resolução (com o aviso de devolução pela Qualidade, quando houver, e o prazo, que é o mesmo do envio) e Acompanhando (demais, só leitura). A partir dela o supervisor SHALL tratar, devolver à Qualidade, registrar recusa, registrar a resolução e abrir os documentos do Autentique pendentes com ele.

#### Scenario: Registro vencido
- **WHEN** o supervisor tem um registro para tratar com prazo vencido há 1 dia
- **THEN** a linha mostra "Venceu há 1 dia(s)" e o botão Tratar

### Requirement: Seção Para minha ciência
A seção SHALL listar os registros do colaborador liberados para ciência. Na pendência, o colaborador SHALL seguir Ler, Manifestar-se (opcional) e Gerar termo e assinar, que abre o documento no Autentique. A tela SHALL explicar que assinar comprova ciência e não concordância. Registros já cumpridos SHALL aparecer no histórico com o status e o termo assinado para baixar.

#### Scenario: Ler e dar ciência
- **WHEN** Fernanda abre a pendência, escreve a manifestação e clica em Gerar termo e assinar
- **THEN** o termo é gerado e o link de assinatura do Autentique é aberto

### Requirement: Seção Aguardando a Diretoria
A seção SHALL listar os registros em Assinatura final ainda sem a assinatura da pessoa logada, indicando se a Qualidade já assinou, e os já assinados por ela. A partir dela a Diretoria SHALL ler o registro completo e abrir o Registro final no Autentique.

#### Scenario: Qualidade já assinou
- **WHEN** a Diretoria abre a seção com um registro que a Qualidade já assinou
- **THEN** a linha mostra "a Qualidade já assinou" e a ação Revisar e assinar

### Requirement: Item de menu com contador
O menu SHALL ter o item Minhas ocorrências para qualquer usuário logado, com um contador das pendências da pessoa: registros para tratar ou resolver (supervisor), ciências pendentes (colaborador) e Registros finais aguardando a sua assinatura (Diretoria). O contador SHALL atualizar a cada troca de rota e sumir quando zero.

#### Scenario: Contador de pendências
- **WHEN** a supervisora tem um registro para tratar e um termo a assinar
- **THEN** o item Minhas ocorrências mostra 2

### Requirement: Registros na aba da Qualidade
A tela `/qualidade/ocorrencias` SHALL ter o seletor Sincronizadas do apLIS / Registros. Em Registros SHALL mostrar Pede sua atenção (devoluções, Registros finais aguardando a Qualidade, atrasos), contagem por etapa, a lista filtrável (Em andamento, Concluídas e canceladas, Todas) e o painel lateral de cada registro, com ações por etapa: continuar rascunho, enviar, gerar Registro final, devolver ao supervisor, cancelar e baixar os PDFs.

#### Scenario: Registro devolvido
- **WHEN** o supervisor devolve um registro
- **THEN** ele aparece em Pede sua atenção com o motivo e a ação Abrir

