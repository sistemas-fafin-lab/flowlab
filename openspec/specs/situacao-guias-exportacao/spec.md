# situacao-guias-exportacao Specification

## Purpose
TBD - created by archiving change situacao-de-guias. Update Purpose after archive.
## Requirements
### Requirement: Exportação das guias filtradas
As duas telas do módulo SHALL oferecer "Exportar" em Excel (.xlsx), PDF e CSV, contendo exatamente as guias da lista com os filtros aplicados (aba, busca, convênio, período/mês, "Só as que eu admiti") e as colunas visíveis da tela.

#### Scenario: Exportar devolvidas do mês em Excel
- **WHEN** o usuário filtra a aba Devolvido, período "Este mês", e exporta em Excel
- **THEN** o arquivo contém apenas as guias devolvidas do mês com as colunas da tela

#### Scenario: Exportar CSV
- **WHEN** o usuário exporta em CSV
- **THEN** o arquivo usa UTF-8 com BOM e separador ";" para abrir corretamente no Excel em português

### Requirement: Histórico na exportação Excel
A exportação em Excel SHALL incluir uma segunda planilha com o histórico de eventos das guias exportadas (requisição, data/hora, usuário, status anterior, status novo, motivo, ação de tarefa).

#### Scenario: Excel com histórico
- **WHEN** o usuário exporta em Excel guias que tiveram devolução e recebimento
- **THEN** a planilha de histórico mostra os dois eventos de cada guia

