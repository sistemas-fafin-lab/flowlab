## ADDED Requirements

### Requirement: Upload de ocorrências antigas
Usuários com `canManageQualidade` SHALL poder enviar um lote de arquivos de ocorrências antigas a partir de "Importar ocorrências antigas", na página de Ocorrências. Os formatos aceitos SHALL ser PDF, JPG, PNG e DOCX, com até 10 MB por arquivo. Os arquivos MUST ficar no bucket privado da Qualidade, sob `importacoes/<lote>/<item>`, e MUST NOT ser movidos ao confirmar; o anexo do registro aponta para esse caminho.

#### Scenario: Formato recusado
- **WHEN** a Qualidade inclui um arquivo .xlsx no lote
- **THEN** o arquivo é recusado na tela com a lista de formatos aceitos, e os demais seguem

### Requirement: Leitura imediata até 15 arquivos
Lotes com até 15 arquivos SHALL ser lidos na hora, um arquivo por chamada, com progresso arquivo a arquivo. A falha de um arquivo MUST NOT interromper os demais; o arquivo com falha SHALL ficar com status Erro e a opção de reprocessar. O texto de arquivos DOCX SHALL ser extraído antes de ir à IA.

#### Scenario: Lote de 8 arquivos
- **WHEN** a Qualidade envia 8 PDFs
- **THEN** a tela mostra o progresso de 0/8 a 8/8, e cada arquivo lido entra na fila de revisão

#### Scenario: Um arquivo ilegível
- **WHEN** um dos arquivos falha na leitura
- **THEN** ele fica com status Erro e Reprocessar, e os outros seguem para a revisão

### Requirement: Leitura em lote acima de 15 arquivos
Lotes com mais de 15 arquivos SHALL ser enviados à Batch API do Gemini como um único job assíncrono. O lote SHALL passar pelos status Enviado → Processando → Pronto para revisão → Concluído, ou Erro. Os jobs abertos SHALL ser consultados por um agendador periódico (ver design) e também enquanto a aba Importações estiver aberta; a consulta grava o resultado de cada arquivo. Quando a consulta encontrar o job terminado, quem iniciou o lote SHALL receber uma notificação no sino do FlowLab com link para a fila de revisão.

#### Scenario: Lote de 40 arquivos
- **WHEN** a Qualidade envia 40 arquivos
- **THEN** o lote aparece como Processando na aba Importações, e quem enviou recebe "Importação de 40 ocorrências pronta para revisão" no sino quando o Gemini termina

#### Scenario: Job expira ou falha
- **WHEN** o job do Gemini termina com erro ou expira
- **THEN** o lote fica com status Erro, a mensagem é mostrada e a Qualidade pode reenviar os arquivos

### Requirement: Campos extraídos
A IA SHALL extrair de cada documento:
- data do fato;
- responsável pelo registro original;
- números de requisição;
- título;
- motivo sugerido (da lista `qa_motivos_ocorrencia`);
- descrição e providências imediatas;
- análise;
- impactos (incluindo o tempo dedicado);
- classificação e justificativa;
- medida disciplinar aplicada na época;
- nomes dos envolvidos;
- departamento;
- se o documento tem assinaturas.

#### Scenario: Documento no modelo padrão
- **WHEN** a IA lê o registro "Troca de lâminas entre pacientes", com duas requisições, Sophia e Cristina envolvidas, classificação Crítico e advertência
- **THEN** o rascunho de revisão traz as duas requisições separadas por vírgula, as duas envolvidas, Crítico com a justificativa e "Advertência" como medida da época

### Requirement: Fila de revisão
Todo arquivo lido SHALL entrar numa fila de revisão, que mostra o documento original ao lado dos campos extraídos (PDF e imagem como estão; DOCX convertido para leitura em HTML). Os campos SHALL ser editáveis. Nenhum registro SHALL ser criado sem a confirmação do revisor. O revisor SHALL poder descartar um item.

#### Scenario: Revisar e confirmar
- **WHEN** o revisor corrige a data extraída e confirma
- **THEN** o registro é criado com a data corrigida, e o item sai da fila como Confirmado

### Requirement: Casamento de colaboradores
Para cada nome de envolvido, o sistema SHALL sugerir o colaborador mais parecido do RH, priorizando o departamento da ocorrência e incluindo inativos. O revisor SHALL confirmar ou trocar a escolha. Enquanto algum envolvido não estiver casado com um colaborador do RH, a confirmação do item MUST ficar bloqueada. O sistema MUST NOT criar colaborador.

#### Scenario: Só o primeiro nome
- **WHEN** o documento cita "Sophia" e há uma Sophia ativa na Histologia e uma inativa no Atendimento
- **THEN** a sugestão é a Sophia da Histologia, e o revisor pode trocar pela outra

#### Scenario: Ex-colaboradora sem cadastro
- **WHEN** nenhum colaborador do RH corresponde ao nome
- **THEN** o item fica bloqueado com "Colaborador não encontrado no RH" até o revisor escolher alguém ou descartar o item

### Requirement: Medida da época na escada
O revisor SHALL associar a medida aplicada na época a um degrau da escada do departamento de cada envolvido, ou marcar "Outra" com texto livre. A medida sugerida para o documento SHALL ser pré-preenchida para todos os envolvidos, e o revisor SHALL ajustar por pessoa.

#### Scenario: Advertência para duas envolvidas
- **WHEN** o documento aplica advertência e cita duas colaboradoras
- **THEN** as duas aparecem com o degrau Advertência pré-selecionado, e o revisor pode mudar só uma delas

### Requirement: Assinatura, versões e duplicatas
A IA SHALL indicar se o documento está assinado, e o revisor SHALL confirmar. O revisor SHALL poder juntar dois itens da fila que sejam a mesma ocorrência; o assinado fica como documento principal e o outro como anexo. Antes de confirmar, o sistema SHALL avisar quando já existir um registro (importado ou não) com a mesma data do fato e a mesma requisição, ou com o mesmo envolvido, o mesmo motivo e a mesma data. O revisor SHALL escolher entre descartar o item ou confirmar mesmo assim.

#### Scenario: DOCX e escaneado da mesma ocorrência
- **WHEN** o revisor junta o DOCX sem assinatura com o PDF escaneado assinado
- **THEN** o registro criado tem o PDF como "Ocorrência assinada antiga" e o DOCX como anexo complementar

#### Scenario: Ocorrência já importada
- **WHEN** um item tem a mesma data e requisição de um registro existente
- **THEN** a revisão mostra "Possível duplicata de OC-2026-0042" com Descartar e Confirmar mesmo assim

### Requirement: Registro importado
Confirmar um item SHALL criar um registro de ocorrência com status Concluída e origem Importada, sem supervisor, prazos nem documentos do Autentique. O número `OC-AAAA-NNNN` SHALL usar o ano da data do fato. O registro SHALL ter "Criado por" igual ao revisor, "Registrado originalmente por" com o nome do documento, e o arquivo anexado com o nome "Ocorrência assinada antiga" ou "Ocorrência antiga (sem assinatura)". Envolvidos, riscos e medidas confirmados SHALL contar no histórico usado pela classificação por IA.

#### Scenario: Registro importado no histórico
- **WHEN** um registro importado de março aplica advertência a Cristina e, em dezembro, um novo registro envolve Cristina
- **THEN** a classificação por IA do novo registro considera a ocorrência de março como reincidência
