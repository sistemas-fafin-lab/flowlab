## ADDED Requirements

### Requirement: Cópia dos POPs do Notion
O sistema SHALL copiar para o banco o conteúdo em texto das páginas de POP sob a página raiz de POPs do Notion, guardando a pasta (setor do Notion), o título, a URL e a data da última edição no Notion. A IA MUST ler os POPs dessa cópia, nunca do Notion em tempo real.

#### Scenario: Primeira sincronização
- **WHEN** a sincronização roda pela primeira vez
- **THEN** todos os POPs das pastas sob "Procedimentos Operacionais Padrão (POPs)" ficam gravados, agrupados por pasta

### Requirement: Atualização incremental
Um cron diário e o botão "Sincronizar POPs" (só `canManageQualidade`) SHALL atualizar apenas as páginas editadas no Notion depois da última cópia, incluir as páginas novas e desativar as que foram arquivadas ou removidas. A página de Medidas SHALL mostrar, por departamento, a data e a hora da última sincronização dos seus POPs.

#### Scenario: POP editado no Notion
- **WHEN** o POP-T-15 é editado no Notion e a sincronização roda
- **THEN** só ele é baixado de novo, e a data dele muda na cópia

#### Scenario: POP arquivado
- **WHEN** um POP é arquivado no Notion
- **THEN** depois da sincronização ele fica inativo e deixa de ir para a IA

#### Scenario: Notion indisponível
- **WHEN** a sincronização falha por erro do Notion ou falta de token
- **THEN** a cópia anterior é mantida, a falha é registrada e o botão mostra a mensagem de erro
