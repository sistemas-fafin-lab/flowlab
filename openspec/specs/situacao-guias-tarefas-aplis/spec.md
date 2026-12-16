# situacao-guias-tarefas-aplis Specification

## Purpose
TBD - created by archiving change situacao-de-guias. Update Purpose after archive.
## Requirements
### Requirement: Criação automática da tarefa no apLIS
Ao confirmar Devolvido, o sistema SHALL criar no apLIS uma tarefa do tipo 43 "Guia Devolvida"; ao confirmar Não recebido, uma tarefa do tipo 32 "Guia Não recebida no Faturamento". A tarefa SHALL ser vinculada ao nº da requisição, destinada por padrão a quem admitiu a requisição (ou ao destino escolhido, ver "Destino da tarefa"), criada com a conta "Automação Faturamento", e SHALL ter como mensagem:
"Guia devolvida|Guia não recebida pelo Faturamento / Req. {requisição} · {paciente} · {convênio} / Motivo: {motivo} / Admitida por {quem admitiu} em {data/hora} / Conferida por {usuário} em {data/hora}". O código da tarefa retornado pelo apLIS SHALL ser guardado na guia.

#### Scenario: Devolução cria tarefa 43
- **WHEN** o Faturamento confirma Devolvido com motivo "Falta senha de autorização"
- **THEN** o apLIS recebe uma tarefa tipo 43 para o destino escolhido com a mensagem contendo o motivo, e a guia guarda o código da tarefa

#### Scenario: Não recebido cria tarefa 32
- **WHEN** o Faturamento confirma Não recebido
- **THEN** o apLIS recebe uma tarefa tipo 32 para o destino escolhido

### Requirement: Destino da tarefa
Ao confirmar Devolvido ou Não recebido, quem confere SHALL poder escolher para quem vai a tarefa: a pessoa que admitiu a requisição (padrão, já selecionado; pelo login do apLIS gravado na guia), o setor 2 Admissão, o setor 24 Atendimento ou outra pessoa buscada entre os usuários do apLIS. Sem registro de quem admitiu, o padrão SHALL ser o setor Admissão. O setor 37 "Protocolo/Recebimento de Requisições Autorizadas" SHALL NOT ser oferecido (descontinuado em 08/12/2026, a pedido da responsável pelo Faturamento). O destino pedido SHALL ficar no rastro da tentativa, e "Tentar de novo" SHALL repetir o mesmo destino; tentativa antiga sem destino ou com o setor 37 usa o padrão da guia.

#### Scenario: Padrão em quem admitiu
- **WHEN** a pessoa confirma Devolvido sem mexer no destino, numa guia com login de quem admitiu
- **THEN** a tarefa vai para o usuário do apLIS que admitiu a requisição

#### Scenario: Padrão sem registro de quem admitiu
- **WHEN** a guia não tem login de quem admitiu e a pessoa não muda o destino
- **THEN** a tarefa vai para o setor Admissão

#### Scenario: Para quem admitiu
- **WHEN** a pessoa escolhe "Quem admitiu" numa guia com login de admissão
- **THEN** o login é convertido no usuário do apLIS (correspondência exata) e a tarefa vai para esse usuário; sem correspondência, nada é enviado e a guia fica com "tarefa não criada"

#### Scenario: Guia sem quem admitiu
- **WHEN** a guia não tem login de quem admitiu (bipagem, pedido externo)
- **THEN** a opção "Quem admitiu" aparece desabilitada, o setor Admissão vem selecionado e o servidor recusa a escolha "Quem admitiu" antes de mudar o status

### Requirement: Conclusão automática ao receber
Quando uma guia com tarefa aberta no apLIS passar a Recebido, o sistema SHALL concluir a tarefa no apLIS com a observação "Guia recebida no Faturamento em {data/hora} por {usuário}".

#### Scenario: Guia devolvida volta corrigida
- **WHEN** uma guia Devolvido com tarefa 43 criada é bipada como Recebido
- **THEN** a tarefa 43 é concluída no apLIS com a observação de recebimento

### Requirement: Gravação auditada e sem duplicidade
Cada tentativa de criar ou concluir tarefa SHALL ser registrada antes do envio (pendente) e atualizada com o desfecho (criada/concluída, recusada pelo apLIS, não enviada, incerta). O sistema SHALL NOT enviar uma segunda criação para a mesma guia e status enquanto houver tentativa pendente, criada ou incerta. Desfecho incerto (resposta perdida após o envio) SHALL NOT ser repetido automaticamente.

#### Scenario: Duplo clique na confirmação
- **WHEN** o usuário confirma a devolução duas vezes seguidas
- **THEN** apenas uma tarefa é criada no apLIS

#### Scenario: Resposta perdida
- **WHEN** o envio ao apLIS ocorre mas a resposta não chega
- **THEN** a tentativa fica "incerta", não é repetida automaticamente, e a tela orienta a conferir no apLIS antes de tentar de novo

### Requirement: Falha na criação não bloqueia o status
Se a criação da tarefa falhar (apLIS fora do ar, sessão recusada, resposta de erro), a guia SHALL permanecer no status confirmado com a marca "tarefa não criada", e a tela SHALL oferecer "Tentar de novo" e "Copiar texto" (a mensagem da tarefa para abertura manual no apLIS).

#### Scenario: apLIS fora do ar
- **WHEN** o Faturamento confirma Devolvido e o apLIS não responde
- **THEN** a guia fica Devolvido com "tarefa não criada" e os botões "Tentar de novo" e "Copiar texto"

#### Scenario: Tentar de novo com sucesso
- **WHEN** o usuário clica "Tentar de novo" numa guia com tarefa não criada e o apLIS responde com sucesso
- **THEN** a tarefa é criada e a marca some

