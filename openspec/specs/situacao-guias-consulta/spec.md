# situacao-guias-consulta Specification

## Purpose
TBD - created by archiving change situacao-de-guias. Update Purpose after archive.
> **Revisão 09/12/2026** (migration `20261209120000_guia_envio_setor_supervisor.sql`; protótipo `.design-sync/ProtocoloGuias_Fat.html`): a tela deixou de ser só consulta: com `canEnviarGuias` ganha o bloco "Enviar ao Faturamento" (bipar, conferir a lista, Enviar), separado do bloco "Consulta", que segue só leitura e usa os mesmos filtros e setores do Recebimento. A navegação por mês virou os filtros de data com atalhos.

## Requirements
### Requirement: Tela "Situação das guias" só consulta
O sistema SHALL oferecer, em Operações, a tela "Situação das guias", acessível a usuários com `canViewSituacaoGuias` (Admissão e Atendimento), sem nenhuma ação que altere guias, conforme o protótipo `.design-sync/ProtocoloGuias_Fat.html`. A tabela SHALL exibir Requisição, Paciente, Convênio, Admitida (data e por quem), Status no Faturamento, Conferência e Observação.

#### Scenario: Usuário de consulta abre a tela
- **WHEN** um usuário com `canViewSituacaoGuias` abre a tela
- **THEN** vê as guias e seus status, sem controles de marcação, bipagem ou tarefa

### Requirement: KPIs do período
A tela SHALL exibir quatro indicadores para o período selecionado: Aguardando o Faturamento, Recebidas, Não recebidas e Devolvidas.

#### Scenario: Mudança de período
- **WHEN** o usuário muda o período de "Últimos 7 dias" para "Este mês"
- **THEN** os quatro indicadores são recalculados para o mês

### Requirement: Painel "Precisam de atenção"
A tela SHALL listar, em destaque, todas as guias Devolvido e Não recebido, independentemente do período, com requisição, paciente, convênio, motivo, quem conferiu e quando, quem admitiu, e a orientação do que fazer ("Corrija a guia e entregue de novo ao Faturamento…" / "Localize a guia e entregue ao Faturamento…"). O item de menu SHALL exibir um badge com essa quantidade.

#### Scenario: Guia devolvida aparece no painel
- **WHEN** o Faturamento marca uma guia como Devolvido
- **THEN** ela aparece no painel com o motivo e some do painel quando é recebida

### Requirement: Filtro "Só as que eu admiti"
A tela SHALL oferecer o filtro "Só as que eu admiti", que compara o login do apLIS de quem admitiu com o login do apLIS vinculado ao usuário do Flow. Se o usuário logado não tiver login do apLIS vinculado, o filtro SHALL ficar oculto.

#### Scenario: Usuário com login vinculado
- **WHEN** um usuário com login do apLIS vinculado marca "Só as que eu admiti"
- **THEN** a lista mostra apenas guias admitidas por esse login

#### Scenario: Usuário sem login vinculado
- **WHEN** o usuário logado não tem login do apLIS vinculado
- **THEN** o filtro não é exibido

### Requirement: Navegação por mês
As duas telas do módulo SHALL permitir selecionar Hoje, Últimos 7 dias, Este mês ou um mês anterior específico, mantendo a regra de pendentes sempre visíveis.

#### Scenario: Consultar mês anterior
- **WHEN** o usuário seleciona outubro/2026
- **THEN** a lista e os KPIs mostram as guias admitidas em outubro/2026, além das pendentes atuais

