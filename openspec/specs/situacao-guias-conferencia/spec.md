# situacao-guias-conferencia Specification

## Purpose
TBD - created by archiving change situacao-de-guias. Update Purpose after archive.
> **Revisão 09/12/2026** (migration `20261209120000_guia_envio_setor_supervisor.sql`; protótipo `.design-sync/ProtocoloGuias_Fat.html`): o bipe marca Recebido ao completar 13 dígitos, com ou sem Enter, em fila. Recebido só volta (para qualquer status) com `canSupervisionarGuias`. "Pendentes sempre visíveis" deixou de valer: os filtros de Data de envio e Data de conferência limitam todas as guias, e as pendentes enviadas antes do período aparecem num aviso. Novos filtros: enviado por, recebido por, clínica, convênio e setor (Admissão/Atendimento/Sem setor), com o placar enviadas × recebidas por setor e a lista agrupada por envio.

## Requirements
### Requirement: Tela "Recebimento de guias"
O sistema SHALL oferecer, no submenu de Faturamento, a tela "Recebimento de guias", acessível apenas a usuários com `canConferirGuias`, com abas de situação (Todas, Aguardando, Recebido, Não recebido, Devolvido) com contadores, busca por requisição ou paciente (sem considerar acentos), filtros de convênio e período, e tabela com as colunas Requisição, Paciente, Data de envio (admitida por), Convênio, Status, Conferência e Observação, conforme o protótipo `.design-sync/ProtocoloGuias_Fat.html`. O item de menu SHALL exibir um badge com a quantidade de guias Aguardando.

#### Scenario: Usuário sem permissão
- **WHEN** um usuário sem `canConferirGuias` acessa a rota da tela
- **THEN** o acesso é negado e o item não aparece no menu

### Requirement: Bipagem marca Recebido
O sistema SHALL tratar o Enter no campo de busca com exatamente 13 dígitos como bipagem: a guia correspondente SHALL ser marcada como Recebido, com conferência registrada (data/hora e usuário logado), e o campo SHALL ser limpo. A mensagem SHALL informar requisição, paciente e convênio, e o status anterior quando era Devolvido ("a guia voltou corrigida") ou Não recebido ("a guia chegou").

#### Scenario: Bipar guia aguardando
- **WHEN** o usuário bipa uma requisição Aguardando
- **THEN** a guia passa a Recebido com a conferência do usuário logado

#### Scenario: Bipar guia já recebida
- **WHEN** o usuário bipa uma requisição já Recebido
- **THEN** nada muda e a mensagem informa que ela já estava como Recebido

#### Scenario: Bipar guia devolvida
- **WHEN** o usuário bipa uma requisição Devolvido
- **THEN** a guia passa a Recebido, a mensagem informa que voltou corrigida e a tarefa do apLIS associada é concluída (ver `situacao-guias-tarefas-aplis`)

### Requirement: Marcação em lote como Recebido
O sistema SHALL permitir selecionar guias visíveis e marcá-las como Recebido de uma vez, registrando a conferência de cada uma.

#### Scenario: Selecionar todas e marcar
- **WHEN** o usuário seleciona todas as guias da lista filtrada e clica "Marcar como recebidas"
- **THEN** cada guia selecionada passa a Recebido e a mensagem informa a quantidade

### Requirement: Não recebido e Devolvido exigem motivo e confirmação
Marcar Não recebido ou Devolvido SHALL exigir um motivo não vazio, digitado livremente com sugestões (ex.: "Falta senha de autorização", "Falta assinatura do paciente", "Pedido médico divergente", "Pedido médico sem carimbo e/ou assinatura", "Guia sem assinatura", "Biópsia com código errado", "Guia não veio no malote", "Veio só a cópia da guia"). A mudança SHALL ocorrer somente na confirmação explícita do usuário, e a confirmação SHALL disparar a criação da tarefa no apLIS.

#### Scenario: Confirmar sem motivo
- **WHEN** o usuário tenta confirmar Devolvido com motivo vazio
- **THEN** a confirmação é bloqueada e o campo é destacado como obrigatório

#### Scenario: Confirmar devolução
- **WHEN** o usuário escolhe Devolvido, escreve o motivo e confirma
- **THEN** a guia passa a Devolvido com motivo e conferência registrados, e a tarefa 43 é solicitada ao apLIS

### Requirement: Desfazer status
O sistema SHALL permitir voltar uma guia Recebido para Aguardando clicando de novo no status ativo. Para guias Não recebido ou Devolvido cuja tarefa no apLIS já foi criada, o status SHALL NOT voltar para Aguardando; só pode mudar para Recebido (pela bipagem ou marcação).

#### Scenario: Desfazer recebimento por engano
- **WHEN** o usuário clica novamente em "Recebido" numa guia Recebido
- **THEN** a guia volta para Aguardando e o evento fica no histórico

#### Scenario: Tentar desfazer devolução com tarefa criada
- **WHEN** o usuário tenta voltar para Aguardando uma guia Devolvido com tarefa criada no apLIS
- **THEN** a ação é recusada com a explicação de que a guia só sai de Devolvido ao ser recebida

### Requirement: Pendentes sempre visíveis
O filtro de período SHALL limitar apenas as guias Recebido. Guias Aguardando, Não recebido e Devolvido SHALL aparecer independentemente do período selecionado.

#### Scenario: Guia aguardando há 10 dias
- **WHEN** o período selecionado é "Últimos 7 dias" e existe uma guia Aguardando admitida há 10 dias
- **THEN** a guia aparece na lista

### Requirement: Concorrência na conferência
Mudanças de status SHALL ser aplicadas no servidor com verificação do status atual; se outra pessoa alterou a guia antes, a operação SHALL falhar com conflito e a tela SHALL recarregar a guia.

#### Scenario: Duas pessoas conferem a mesma guia
- **WHEN** dois usuários marcam status diferentes para a mesma guia quase ao mesmo tempo
- **THEN** a segunda operação recebe conflito e vê o status gravado pela primeira

