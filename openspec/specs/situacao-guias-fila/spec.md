# situacao-guias-fila Specification

## Purpose
TBD - created by archiving change situacao-de-guias. Update Purpose after archive.
> **Revisão 09/12/2026** (migration `20261209120000_guia_envio_setor_supervisor.sql`; protótipo `.design-sync/ProtocoloGuias_Fat.html`): do sistema de Admissão só entram requisições com `enviada_faturamento` verdadeiro (view de contrato atualizada; a leitura relê os últimos 3 dias porque a confirmação não tem data). Guia nova de quem é do Atendimento (setor no apLIS/cargo no FlowLab) não entra sozinha: entra pelo envio bipado (`guia_registrar_envio`). Cada guia guarda clínica (Local de Origem) e setor; `data_referencia` passa a ser a data de envio.

> **Revisão 10/12/2026**: a reconciliação pelo backup do apLIS deixou de criar guias (o requisito "Reconciliação noturna pelo backup do apLIS" não vale mais). Só entram guias do sistema de Admissão (`enviada_faturamento`, sempre setor Admissão) e do envio bipado do Atendimento. A fila foi recomeçada do zero (`supabase/scripts/guias_recomecar.sql`). O bipe no Recebimento deixou de incluir na hora a requisição que não está na fila: ela é recusada como "ainda não enviada ao Faturamento" (pedido do Faturamento). No envio bipado, o setor é Admissão se quem bipa usa o sistema de Admissão, senão Atendimento.

## Requirements
### Requirement: Uma guia por requisição
O sistema SHALL manter exatamente uma guia por requisição do apLIS, identificada pelo nº da requisição de 13 dígitos (`CodRequisicao`), com: paciente, fonte pagadora (id e nome), convênio (id e nome), data/hora da admissão, login e nome de quem admitiu, origem da entrada (sistema de Admissão, apLIS, pedido externo ou bipagem) e status atual. As guias SHALL ser mantidas indefinidamente, sem exclusão.

#### Scenario: Requisição admitida duas vezes
- **WHEN** o apLIS registra dois eventos "Admissão" para a mesma requisição (ex.: duplo salvamento ou retorno à Admissão)
- **THEN** existe uma única guia, com data/hora e usuário da **primeira** admissão, e a readmissão fica registrada no histórico sem alterar o status

### Requirement: Elegibilidade por fonte pagadora
O sistema SHALL incluir na fila toda requisição que tenha fonte pagadora, exceto as fontes da lista de fontes excluídas. A lista inicial SHALL conter NEXUS (1290), Medigest (1123), ANGELO BOZA (1387) e MATER CLINICA (1014). Requisição sem fonte pagadora SHALL ficar fora da fila. A exclusão SHALL considerar apenas a fonte pagadora, nunca o local de origem.

#### Scenario: Guia de convênio coletada em clínica excluída
- **WHEN** uma requisição tem fonte pagadora CASSI e local de origem Medigest
- **THEN** a requisição entra na fila

#### Scenario: Requisição paga por clínica excluída
- **WHEN** uma requisição tem fonte pagadora NEXUS
- **THEN** a requisição não entra na fila

#### Scenario: Fonte nova no apLIS
- **WHEN** uma requisição tem uma fonte pagadora que não está na lista de excluídas (ex.: CBMDF 1210, ou uma fonte cadastrada depois do go-live)
- **THEN** a requisição entra na fila

#### Scenario: Gestor ajusta a lista
- **WHEN** um usuário com `canGerenciarGuias` acrescenta uma fonte à lista de excluídas
- **THEN** requisições dessa fonte deixam de entrar nas importações seguintes, e as guias já existentes permanecem

### Requirement: Ingestão a partir do banco do sistema de Admissão
O sistema SHALL ler as admissões registradas pelo sistema de Admissão diretamente no banco dele, por uma conexão **somente leitura** (transaction pooler), de forma incremental a partir da última admissão lida. Cada admissão SHALL trazer: nº da requisição, data/hora da admissão, quem admitiu (nome e login do apLIS), paciente, fonte pagadora e convênio. A leitura SHALL ser disparada quando uma das telas do módulo é aberta ou atualizada, no máximo uma vez a cada 5 minutos, e por uma rotina diária. O sistema SHALL NOT gravar nada no banco da Admissão.

#### Scenario: Admissão feita há poucos minutos
- **WHEN** o sistema de Admissão admite uma requisição elegível e, 5 minutos depois, alguém abre a tela de Recebimento de guias
- **THEN** a guia aparece como Aguardando com quem admitiu e a data/hora da admissão

#### Scenario: Aberturas seguidas da tela
- **WHEN** duas pessoas abrem a tela com 1 minuto de diferença
- **THEN** só a primeira abertura dispara leitura do banco da Admissão

#### Scenario: Banco da Admissão indisponível
- **WHEN** a conexão com o banco da Admissão falha
- **THEN** as telas continuam funcionando com as guias já importadas, a falha é registrada e a próxima leitura recupera o intervalo pendente

### Requirement: Reconciliação noturna pelo backup do apLIS
O sistema SHALL importar diariamente, a partir do backup MySQL do apLIS, as requisições elegíveis cujo primeiro evento "Admissão" (`requisicaohistorico.CodEvento = 1`) ocorreu desde a última reconciliação e que ainda não estão na fila — cobrindo admissões feitas direto no apLIS. Requisições de pedido externo/portal que nunca recebem o evento "Admissão" SHALL entrar usando como marco o primeiro evento de recebimento na triagem. Guias já existentes SHALL NOT ter status alterado. Cada execução (de qualquer fonte) SHALL registrar início, fim, fonte, quantidade importada e erro.

#### Scenario: Admissão feita direto no apLIS
- **WHEN** uma requisição elegível foi admitida na tela do apLIS, sem passar pelo sistema de Admissão
- **THEN** a guia entra na fila na reconciliação seguinte, com origem "apLIS"

#### Scenario: Importação repetida
- **WHEN** as duas fontes trazem a mesma requisição, ou a importação roda duas vezes sobre o mesmo intervalo
- **THEN** nenhuma guia é duplicada e o status das guias existentes não muda

#### Scenario: Pedido externo sem evento de Admissão
- **WHEN** uma requisição elegível entrou pelo portal e tem evento de recebimento na triagem, mas nenhum evento "Admissão"
- **THEN** a guia entra na fila com origem "pedido externo" e a data/hora do recebimento na triagem

### Requirement: Inclusão ao vivo na bipagem
Quando o Faturamento bipar uma requisição que não está na fila, o sistema SHALL consultar a requisição ao vivo no apLIS e, se a fonte pagadora for elegível, SHALL criar a guia com origem "bipagem" e já marcá-la como Recebido. Os dados de admissão (data/hora e quem admitiu) SHALL ser completados pela próxima leitura do banco da Admissão ou pela reconciliação noturna.

#### Scenario: Guia admitida hoje chega ao Faturamento
- **WHEN** o Faturamento bipa uma requisição elegível admitida hoje, ainda fora da fila
- **THEN** a guia é criada como Recebido e a mensagem informa que ela foi incluída na hora

#### Scenario: Requisição não elegível bipada
- **WHEN** o Faturamento bipa uma requisição de fonte pagadora não elegível
- **THEN** nenhuma guia é criada e a mensagem informa que a fonte pagadora não exige conferência de guia

#### Scenario: apLIS indisponível na bipagem
- **WHEN** a consulta ao vivo ao apLIS falha
- **THEN** nenhuma guia é criada e a mensagem informa que a requisição não está na fila e que o apLIS não respondeu

### Requirement: Histórico de eventos da guia
O sistema SHALL registrar um evento imutável para cada entrada na fila, readmissão, mudança de status (com status anterior, status novo, motivo, usuário e data/hora) e ação de tarefa no apLIS. Eventos SHALL NOT ser alterados nem excluídos.

#### Scenario: Guia devolvida e depois recebida
- **WHEN** uma guia é marcada Devolvido por um usuário e dias depois bipada como Recebido por outro
- **THEN** o histórico contém os dois eventos, cada um com seu usuário, data/hora e status anterior/novo

