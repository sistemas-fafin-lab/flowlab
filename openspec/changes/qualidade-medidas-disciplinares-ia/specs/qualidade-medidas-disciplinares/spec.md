## ADDED Requirements

### Requirement: Escada de medidas por departamento
Cada departamento do RH (`public.departamentos`) SHALL ter a sua própria escada de medidas disciplinares, com degraus ordenados. Cada degrau SHALL ter nome, ordem, descrição de quando aplicar, número de reincidências a partir do qual vale (inteiro ≥ 0) e risco mínimo (Baixo, Médio, Alto ou Crítico). Dois degraus do mesmo departamento MUST NOT ter a mesma ordem. Um degrau em uso por algum registro MUST NOT ser apagado; ele SHALL ser desativado e sair das novas escolhas, continuando visível nos registros antigos.

#### Scenario: Cadastrar a escada da Histologia
- **WHEN** a Qualidade cadastra para Histologia os degraus 1 Orientação verbal (0 reincidências, Baixo), 2 Advertência escrita (1, Médio), 3 Suspensão (2, Alto)
- **THEN** a escada da Histologia mostra os três degraus em ordem, e a dos outros departamentos continua vazia

#### Scenario: Ordem repetida
- **WHEN** a Qualidade tenta salvar um segundo degrau com ordem 2 na Histologia
- **THEN** o banco recusa com uma mensagem dizendo que a ordem já está em uso no departamento

#### Scenario: Desativar degrau em uso
- **WHEN** a Qualidade remove "Advertência escrita", que já foi aplicada em um registro
- **THEN** o degrau é desativado, some do seletor de novos registros e continua aparecendo no registro antigo

### Requirement: Configuração de reincidência e POPs por departamento
Cada departamento SHALL ter uma janela de reincidência em meses (padrão 12, de 1 a 120) e uma lista de pastas de POP do Notion vinculadas. A configuração SHALL também ter um único POP de critérios de risco, comum a todos os departamentos.

#### Scenario: Janela padrão
- **WHEN** um departamento nunca teve a configuração salva
- **THEN** o sistema usa 12 meses como janela de reincidência

#### Scenario: Vincular pastas do Notion
- **WHEN** a Qualidade vincula as pastas "Histologia" e "Macroscopia" do Notion ao departamento Anatomia Patológica
- **THEN** a classificação por IA de envolvidos desse departamento usa os POPs dessas duas pastas

### Requirement: Página de Medidas Disciplinares
O sistema SHALL oferecer a página `/qualidade/riscos/medidas`, acessível a partir de um card no painel de Riscos, que lista os departamentos com o número de degraus, a janela e a data dos POPs vinculados, e que permite editar a escada e a configuração de cada um. Só usuários com `canManageQualidade` SHALL editar; os usuários com `canViewQualidade` SHALL apenas visualizar.

#### Scenario: Usuário só de leitura
- **WHEN** um usuário com `canViewQualidade` e sem `canManageQualidade` abre a página
- **THEN** ele vê as escadas sem botões de edição, e o banco recusa qualquer escrita com "Só a Qualidade (Gerenciar Qualidade) pode fazer isso."

#### Scenario: Departamento sem escada
- **WHEN** a página lista um departamento sem degraus cadastrados
- **THEN** o departamento aparece com o aviso "Sem escada: a IA não sugerirá medida"
