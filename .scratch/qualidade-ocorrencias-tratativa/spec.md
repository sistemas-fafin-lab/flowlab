> Plano original da Qualidade (cópia de "Ocorrências no FlowLab — planejamento redefinido.md"). As decisões do grilling de 14/12/2026 — todas as assinaturas pelo Autentique, prazos e papéis — estão em openspec/changes/qualidade-ocorrencias-tratativa/ e prevalecem sobre este texto.

# Ocorrências no FlowLab — planejamento redefinido

Dec 11, 2026 · @Lab

## Resumo

A primeira entrega é o ciclo de tratativa e assinaturas de uma ocorrência, construído sobre a aba Ocorrências que o FlowLab já tem em `/qualidade/ocorrencias`. O projeto original (Gestão Inteligente de Ocorrências, v1.0, dez/2026) descreve 35 entregas; este plano redefine as que tratam do fluxo e adia o restante.

O fluxo passa a ter cinco etapas: a Qualidade registra, o supervisor do setor trata em 3 dias e envia ao colaborador, o colaborador assina, o supervisor registra o que fez e assina, e a Qualidade assina junto com a Diretoria administrativa.

| Tema | Projeto original | Redefinição para o FlowLab |
| --- | --- | --- |
| Onde vive | Nova aba Ocorrências, com 14 itens de menu | A aba já existe. Ganha o Registro de ocorrência, que é a tratativa formal, e uma tela Minhas ocorrências fora da Qualidade |
| Origem | Fila de validação do apLIS mais cadastro manual | A sincronização do apLIS já existe. A Qualidade abre o registro a partir de uma ocorrência sincronizada ou do zero |
| Assinaturas | Quatro em sequência: colaborador, supervisor, Qualidade, Diretoria | Colaborador, depois supervisor com o registro da resolução, depois Qualidade e Diretoria administrativa na mesma etapa |
| Assinatura eletrônica | Nativa ou Autentique, a avaliar | Nativa, com reconfirmação de senha e hash do conteúdo. Autentique fica fora |
| Supervisor do setor | Cadastro próprio de supervisores por setor | Os responsáveis de departamento que o RH já mantém |
| Colaborador | Pasta privada dentro da Qualidade | Tela Minhas ocorrências, aberta a qualquer usuário logado, que só mostra o que é dele |
| Classificação de risco | Matriz 5×5 com sugestão por IA | Baixo, Médio, Alto ou Crítico, escolhido pela Qualidade com justificativa, como no POP-QL-01. A matriz 5×5 continua no módulo de Riscos |
| Prazo do supervisor | 3 dias úteis, com feriados | 3 dias, com a contagem (úteis ou corridos) em parâmetro. Ver decisões em aberto |
| IA, importação de 2026, relatórios | Parte do escopo | Fases seguintes |

## O que o FlowLab já tem

Quase toda a infraestrutura que o projeto original pede já está no repositório; o que falta é o registro com tratativa, as transições de etapa e as assinaturas. Levantamento feito no commit `a214770` de `sistemas-fafin-lab/flowlab`, de 10/12/2026.

| Peça existente | Onde | Uso neste plano |
| --- | --- | --- |
| Aba Ocorrências com worklist e curadoria | `src/modules/qualidade/components/OcorrenciasPage.tsx`, `ocorrencias/CuradoriaDrawer.tsx` | Ponto de partida: a linha sincronizada ganha a ação Abrir registro |
| Ocorrências sincronizadas do apLIS | Tabela `qa_ocorrencias`, action `sync-ocorrencias` | Fica como está. O status dela continua vindo do apLIS; o registro tem status próprio |
| Motivos de ocorrência | `qa_motivos_ocorrencia` | Reaproveitado no formulário |
| Colaboradores, departamentos e responsáveis | `colaboradores`, `departamentos`, `departamento_responsaveis` (RH) | Define quem é o supervisor e liga o colaborador à conta de login |
| Permissões por cargo e RLS | `canViewQualidade`, `canManageQualidade`, `current_user_has_permission()` | Base do acesso da Qualidade |
| Auditoria por trigger | `qa_auditoria` | Histórico de alterações dos campos |
| Parâmetros de negócio | `qa_parametros` | Guarda o prazo do supervisor |
| Central de notificações e e-mail | `user_notifications`, `useNotificationCenter`, `/api/notifications/email` | Avisos de cada etapa |
| Rota aberta a qualquer usuário, autorizada por RPC | Minhas aprovações de cotação (`/quotations/aprovacoes`) | Modelo para Minhas ocorrências |
| Hash de assinatura em aprovação | `signature_hash` nas cotações | Modelo para a assinatura do registro |
| PDF | `jspdf`, `domain/pdfRelatorioEpi.ts` | Documento do registro |
| Dias úteis | `src/modules/eva/domain/datas.ts` | Cálculo do prazo. Hoje conta de segunda a sexta, sem feriados |
| Tarefas agendadas | `crons` em `vercel.json` | Alerta diário de prazo |
| Risco a partir da ocorrência | `qa_riscos.ocorrencia_origem_id`, ação Gerar risco a partir desta ocorrência | Liga o registro à matriz de riscos, sem refazer a matriz |

Duas lacunas pedem atenção. Os setores e colaboradores da curadoria (`qa_setores`, `qa_colaboradores`) são listas de nomes sem vínculo com o RH nem com login, então não servem para encaminhar nem para assinar. E os planos de ação existentes (`qa_planos_acao`) pertencem a um risco, não a uma ocorrência.

## Fluxo redefinido

O registro passa por cinco etapas e muda de mãos quatro vezes; cada assinatura libera a etapa seguinte.

&#91;embedded content: fluxo da ocorrência · 5 etapas, 4 papéis\]

O supervisor aparece duas vezes: antes do colaborador, para tratar, e depois dele, para registrar a resolução e assinar. Na etapa 5 as duas assinaturas são exigidas, sem ordem entre elas.

| Etapa | Quem age | O que faz | Status ao sair |
| --- | --- | --- | --- |
| 1 | Qualidade | Escreve a ocorrência: fato, data, setor, colaboradores envolvidos, motivo, classificação e anexos. Envia ao supervisor do setor | `com_supervisor` |
| 2 | Supervisor | Analisa, conversa com o colaborador, registra orientação e envia para ciência. Prazo de 3 dias a partir do envio | `com_colaborador` |
| 3 | Colaborador | Lê o registro, escreve sua manifestação se quiser e assina a ciência | `aguardando_resolucao` |
| 4 | Supervisor | Registra o que fez para a ocorrência ser resolvida e assina | `validacao_final` |
| 5 | Qualidade e Diretoria administrativa | Cada uma assina; a segunda assinatura conclui o registro | `concluida` |

Caminhos fora da linha principal:

- **Devolução à Qualidade.** Na etapa 2, o supervisor devolve com justificativa quando o setor está errado ou falta informação. O registro volta a `rascunho` e o prazo recomeça no próximo envio.
- **Devolução ao supervisor.** Na etapa 5, a Qualidade devolve quando a resolução é insuficiente. A assinatura do supervisor é invalidada; a ciência do colaborador permanece.
- **Recusa ou impedimento do colaborador.** O supervisor registra o motivo e o registro segue para a etapa 4. Ninguém assina em nome do colaborador.
- **Cancelamento.** Só a Qualidade, com justificativa, antes da conclusão. Nada é excluído.
- **Atraso.** É um marcador calculado a partir do prazo, não um status.

## Telas por perfil

São duas superfícies: a aba da Qualidade, que já existe, e uma tela nova fora dela para quem não tem acesso à Qualidade.

| Perfil | Tela | O que faz nela |
| --- | --- | --- |
| Qualidade | `/qualidade/ocorrencias`, com um seletor entre Sincronizadas do apLIS e Registros | Abre registro a partir de uma linha sincronizada ou em branco, salva rascunho, anexa evidências, envia ao supervisor, acompanha a linha do tempo, devolve, cancela, assina na etapa 5 e baixa o PDF |
| Supervisor | `/minhas-ocorrencias`, seção Do meu setor | Vê os registros dos departamentos pelos quais responde, com o prazo restante. Preenche a tratativa, envia ao colaborador, registra recusa, registra a resolução e assina |
| Colaborador | `/minhas-ocorrencias`, seção Para minha ciência | Lê o registro liberado, escreve a manifestação, assina e consulta o que já assinou |
| Diretoria administrativa | `/minhas-ocorrencias`, seção Aguardando a Diretoria | Lê o registro completo e assina |

A tela Minhas ocorrências mostra só as seções que se aplicam a quem está logado, e o item de menu traz um contador de pendências, como já acontece com as aprovações de cotação.

O formulário da Qualidade segue o modelo documental do POP-QL-01: identificação, resumo, descrição detalhada, origem do erro, impactos, classificação com justificativa e providências. O número da requisição é opcional e os dados do paciente não são copiados para o registro.

## Permissões e acesso

Só a Diretoria precisa de uma permissão nova; supervisor e colaborador são reconhecidos pelo vínculo com o registro, não por cargo.

| Papel | Como o sistema reconhece | Pode |
| --- | --- | --- |
| Qualidade (gestão) | `canManageQualidade`, que já existe | Criar, editar rascunho, enviar, devolver, cancelar, assinar pela Qualidade, ver todos os registros |
| Qualidade (leitura) | `canViewQualidade`, que já existe | Ver todos os registros |
| Supervisor | Consta em `departamento_responsaveis` do departamento do registro | Ver e tratar os registros desse departamento a partir do envio |
| Colaborador | É envolvido no registro e tem conta vinculada em `colaboradores.user_profile_id` | Ver o próprio registro depois de liberado pelo supervisor, manifestar-se e assinar |
| Diretoria administrativa | `canAssinarOcorrenciasDiretoria`, nova | Ver registros a partir da etapa 5 e assinar |

Regras de implementação, no padrão que o repositório já segue:

- A leitura é decidida por RLS nas tabelas novas. O `hasPermission()` do frontend só evita renderizar o que o banco negaria.
- Nenhuma tela altera status ou grava assinatura com `update` direto. Cada transição é uma função `SECURITY DEFINER` que confere o status atual e quem está chamando, como `quotation_record_manager_decision` faz nas cotações.
- O colaborador não vê os outros envolvidos, o histórico de terceiros nem anexos que a Qualidade não marcou como visíveis para ele.
- Os anexos ficam em bucket privado, com as mesmas regras de leitura do registro.
- Nenhum cargo recebe a permissão nova por migração; a TI atribui.

## Modelo de dados

São cinco tabelas novas com prefixo `qa_`, um bucket e um conjunto de funções de transição. A tabela `qa_ocorrencias` não muda.

| Tabela | Guarda | Campos principais |
| --- | --- | --- |
| `qa_ocorrencia_registros` | O registro e sua tratativa | `numero` (OC-AAAA-NNNN), `ocorrencia_id` opcional para `qa_ocorrencias`, `departamento_id`, `supervisor_id`, `motivo_id`, `data_fato`, `cod_requisicao`, `descricao`, `impactos`, `classificacao`, `justificativa_classificacao`, `status`, `versao`, `enviado_supervisor_em`, `prazo_supervisor_em`, `analise_supervisor`, `orientacao`, `conversa_em`, `resolucao_supervisor`, `criado_por`, `concluido_em` |
| `qa_ocorrencia_envolvidos` | Colaboradores do registro | `registro_id`, `colaborador_id` (RH), `manifestacao`, `recusa_motivo`, `recusa_registrada_por` |
| `qa_ocorrencia_assinaturas` | Uma linha por assinatura | `registro_id`, `papel` (colaborador, supervisor, qualidade, diretoria), `user_profile_id`, `assinado_em`, `versao`, `hash_conteudo`, `invalidada_em` |
| `qa_ocorrencia_eventos` | Linha do tempo | `registro_id`, `de_status`, `para_status`, `autor`, `ocorrido_em`, `justificativa` |
| `qa_ocorrencia_anexos` | Evidências | `registro_id`, `caminho`, `nome`, `enviado_por`, `visivel_colaborador` |

Funções de transição, uma por ação: enviar ao supervisor, devolver à Qualidade, enviar ao colaborador, registrar ciência, registrar recusa, assinar como supervisor, devolver ao supervisor, assinar na etapa final e cancelar. Cada uma grava o evento, a assinatura quando houver e o novo status na mesma transação.

Decisões de modelagem:

- **Setor é o departamento do RH.** O registro aponta para `departamentos`, porque é lá que estão os responsáveis. O setor da curadoria (`qa_setores`) segue valendo só para os indicadores atuais.
- **Colaborador é o do RH.** O envolvido aponta para `colaboradores`, que tem o vínculo com a conta de login. Quem não tem conta precisa ganhar uma antes de poder assinar.
- **Supervisor é fixado no envio.** A função resolve o responsável do departamento e grava em `supervisor_id`. Quando o departamento tem mais de um, a Qualidade escolhe.
- **O conteúdo trava na primeira assinatura.** Depois dela, só uma devolução reabre a edição, e isso sobe a `versao` e invalida as assinaturas daquela etapa em diante.
- **Status do registro é próprio.** `status_curadoria` de `qa_ocorrencias` continua sendo escrito só pela sincronização com o apLIS.
- **Auditoria de campos** fica com o trigger de `qa_auditoria`, estendido às tabelas novas.

## Assinaturas, prazo e notificações

### Assinatura

A assinatura é nativa do FlowLab: a pessoa logada confirma a senha de novo e o sistema grava quem assinou, quando, em que papel, sobre qual versão e o hash SHA-256 do conteúdo naquele momento. O PDF final lista as assinaturas com esses dados.

A tela do colaborador mostra, antes do botão, que a assinatura comprova ciência do conteúdo e a oportunidade de se manifestar, e não concordância nem reconhecimento de responsabilidade. Esse texto vem do projeto original e precisa da validação do RH e do jurídico, assim como o nível de assinatura.

### Prazo do supervisor

O prazo é calculado no envio e gravado em `prazo_supervisor_em`. A quantidade de dias e a forma de contagem ficam em `qa_parametros`, para a Qualidade ajustar sem mudança de código. Uma devolução à Qualidade zera o prazo; a prorrogação é da Qualidade, com justificativa registrada na linha do tempo.

Se a contagem for em dias úteis, o cálculo reaproveita `ehDiaUtil`, que hoje ignora feriados; incluir feriados exige uma tabela nova.

### Notificações

Todas saem pela central do FlowLab, com link para o registro; e-mail só onde indicado, e sem dados da ocorrência no corpo.

| Evento | Quem recebe | E-mail |
| --- | --- | --- |
| Registro enviado ao supervisor | Supervisor | Sim |
| Véspera do prazo | Supervisor | Não |
| Prazo vencido | Supervisor e Qualidade | Sim |
| Devolução à Qualidade | Qualidade | Não |
| Registro liberado para ciência | Colaborador | Sim |
| Colaborador assinou ou recusa registrada | Supervisor | Não |
| Supervisor assinou | Qualidade e Diretoria | Sim |
| Devolução ao supervisor | Supervisor | Sim |
| Registro concluído | Qualidade e supervisor | Não |

Os dois alertas de prazo vêm de uma tarefa diária em `vercel.json`, no mesmo molde das que já rodam para o Faturamento.

## Escopo

Das 35 entregas do projeto original, 14 entram nesta fase, 3 já existem no FlowLab e 18 ficam para depois. Os números são os do checklist do projeto original.

| Situação | Entregas | Observação |
| --- | --- | --- |
| Entra agora | 03 Cadastro manual, 04 Formulário padronizado, 05 Anexos, 06 PDF, 07 Acesso por perfil, 08 Acesso por setor, 09 Área dos supervisores, 10 Pasta individual, 11 Prazo, 12 Notificações, 13 Assinaturas sequenciais, 14 Aprovação da Diretoria, 15 Histórico de alterações, 32 Segurança e LGPD | A 10 vira a seção Para minha ciência; a 32 é requisito de todas as outras |
| Já existe | 01 Aba Ocorrências, 02 Integração apLIS (leitura), 25 Indicadores por setor e motivo | A integração é de leitura, por sincronização; aprovar ou rejeitar na fila do apLIS não entra |
| Fase 2: histórico e gestão | 18 Histórico individual, 19 Reincidência, 24 Dashboard gerencial, 26 e 27 Relatórios, 28 Exportação, 29 Causa raiz, 30 Plano de ações, 31 Eficácia, 35 Configurações pela Qualidade | O registro já nasce com os dados que essas telas vão ler |
| Fase 3: carga histórica | 22 Importação de 2026, 23 Modo histórico sem assinaturas | Depende do modelo de dados estabilizar |
| Fase 4: inteligência | 16 Risco por IA, 17 Avaliação automática de danos, 20 Apoio disciplinar, 21 Recomendação de treinamentos, 34 Inteligência gerencial | Exige avaliação de LGPD para IA externa e validação do RH |
| A definir | 33 Retenção documental | Prazo depende de RH, jurídico e norma sanitária |

Concluir o registro não encerra a não conformidade: ações corretivas e avaliação de eficácia são acompanhadas à parte, na fase 2. Até lá, a Qualidade pode gerar um risco a partir da ocorrência e usar os planos de ação do módulo de Riscos.

## Etapas de entrega

A fase 1 se divide em oito issues, na convenção do repositório: especificação em `.scratch/qualidade-ocorrencias-tratativa/spec.md` e um arquivo por issue em `issues/`. Cada uma entrega algo testável de ponta a ponta.

| Nº | Issue | Entrega | Depende de |
| --- | --- | --- | --- |
| 01 | Schema, RLS e funções de transição | Migração com as cinco tabelas, o bucket, as políticas e as funções, com testes das transições permitidas e negadas | — |
| 02 | Registro pela Qualidade | Seletor Registros na aba, formulário, rascunho, anexos e envio ao supervisor | 01 |
| 03 | Minhas ocorrências: supervisor | Rota, seção Do meu setor, tratativa, envio ao colaborador e devolução à Qualidade | 01 |
| 04 | Minhas ocorrências: colaborador | Seção Para minha ciência, manifestação, assinatura e registro de recusa pelo supervisor | 03 |
| 05 | Resolução e assinatura do supervisor | Campo de resolução obrigatório e assinatura | 04 |
| 06 | Assinatura final | Permissão da Diretoria, seção Aguardando a Diretoria, assinatura da Qualidade, devolução ao supervisor e conclusão | 05 |
| 07 | Prazo e notificações | Parâmetros, cálculo do prazo, marcador de atraso, avisos de cada etapa e tarefa diária | 03 |
| 08 | PDF do registro | Documento com as seções do POP-QL-01 e o quadro de assinaturas | 06 |

As issues 02 e 03 podem andar em paralelo depois da 01, e a 07 em paralelo com 04 a 06. Homologação com a Qualidade ao fim da 06, com um registro real percorrendo as cinco etapas.

## Decisões em aberto

Nove pontos precisam de resposta antes ou durante a issue 01; cada um traz a suposição adotada neste plano.

| Decisão | Suposição adotada | Quem decide |
| --- | --- | --- |
| Os 3 dias do supervisor são úteis ou corridos? O projeto original diz úteis, a partir do encaminhamento; o POP-QL-01 diz corridos, a partir do registro no apLIS, e trata da apuração pela Qualidade | Parametrizável, começando em úteis a partir do envio | Qualidade |
| Qualidade e Diretoria assinam em qualquer ordem ou a Qualidade primeiro? | Qualquer ordem; a segunda assinatura conclui | Qualidade e Diretoria |
| Quem assina pela Diretoria administrativa, e quem substitui na ausência? | Qualquer pessoa com a permissão nova | Diretoria |
| Departamento com mais de um responsável no RH: quem recebe? | A Qualidade escolhe no envio | Qualidade |
| O envolvido é o próprio supervisor do setor: quem trata? | A Qualidade escolhe outro responsável; sem outro, vai para a Diretoria | Qualidade e RH |
| Vários colaboradores no mesmo registro: todos assinam antes da etapa 4? | Sim; cada um assina ou tem a recusa registrada | Qualidade |
| Colaborador sem conta no FlowLab | A TI cria a conta antes do envio; o sistema avisa a Qualidade ao escolher o envolvido | TI |
| Reconfirmação de senha com hash basta como assinatura? | Sim, até parecer contrário | Jurídico e RH |
| O colaborador tem prazo para assinar? | Não; a pendência aparece para o supervisor | Qualidade |

Um efeito colateral: o POP-QL-01 manda documentar a investigação no Drive institucional. Com o registro no FlowLab, o procedimento precisa de revisão pela Qualidade antes da implantação.

## Fontes

- Projeto original: Gestão Inteligente de Ocorrências, Flow LAB, Controle de Qualidade, versão 1.0, dezembro de 2026 (PDF, 17 páginas)
- Repositório [sistemas-fafin-lab/flowlab](https://github.com/sistemas-fafin-lab/flowlab), commit `a214770`
- [POP-QL-01: Gestão de Ocorrências e Não Conformidades](https://app.notion.com/p/5e4da95f855444f7acdaef0b0b692704), Notion do LAB, revisão de 31/12/2025
