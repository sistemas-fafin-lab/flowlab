> Cópia de `~/projects/projeto-admissao/docs/apLIS_Site_Interno.md` (13/10/2026). A versão no repositório é a mantida — se ela for mais nova, prefira-a.

# apLIS — chamadas internas do site

Levantamento das chamadas que o **site** do apLIS (`https://lab.aplis.inf.br`) faz por
trás das telas, para uso pelo backend quando a [API de integração](apLIS_API_Integracao_v2.md)
não cobre o que é preciso. Feito em 05/10/2026 a partir de capturas HAR do navegador
e de testes somente-leitura.

> ⚠️ **Sem contrato.** Nada aqui é API documentada pelo fornecedor: pode mudar sem aviso
> e o uso deve ser combinado com o apLIS. Tudo que o backend usa daqui precisa ter
> desligamento (ver `APLIS_WEB_IMAGENS`) e tratar qualquer falha como "sem dados".

O catálogo completo (561 funções em 105 módulos, extraído dos JavaScripts do site) está
em [`apLIS_Site_Endpoints.json`](apLIS_Site_Endpoints.json), no formato
`{ "<módulo>": ["<f>", ...] }` — cada função é chamada como `<módulo>.php?f=<f>`.

## Em uso no backend

| O quê | Onde |
|---|---|
| Fallback de imagens quando o S3 ainda não sincronizou | `backend/src/clients/aplisWebClient.ts`, `backend/src/clients/imagensAplisWeb.ts` |

O S3 (`lab/Arquivos/Foto/<4 dígitos>/<CodRequisicao>_<n>.<EXT>`) só recebe as fotos na
sincronização diária (~05:03 UTC). A API `requisicaoImagem` devolve **só os tipos 1
(pedido) e 5 (documento)** e ignora qualquer filtro de tipo. Pelo site vêm todas
(frasco, guia, CPF…), com conteúdo, nome e ETag (MD5) idênticos aos do S3.

Variáveis (`.env`): `APLIS_WEB_URL`, `APLIS_WEB_USUARIO`/`APLIS_WEB_SENHA` (sem elas usa
`APLIS_USUARIO`/`APLIS_SENHA` — o `api.lab` entra no site), `APLIS_WEB_IMAGENS=0` desliga.

## Sessão

### Login

1. `GET /index.php` → recebe o cookie `PHPSESSID` (mais `aplis_attempt`, `aplis_lgpd`) e
   três campos ocultos: `#ck` (chave AES, hex), `#ci` (IV, hex) e `#auth_token` (o `au`).
2. `POST /areas/shared/autenticar.php?f=prosseguir` com `Prosseguir=1` — aceite da
   política de cookies (LGPD). **Não** é aviso de sessão já aberta.
3. `POST /areas/shared/autenticar.php` (form) com:
   - `l` / `s`: login e senha cifrados como no `encriptar` do `js/index.js`
     (`CryptoJS.AES`, CBC, PKCS7, chave `ck` e IV `ci` em hex → Base64);
   - `t`: o `au`; `w`: largura da janela; `f`: código 2FA; `c`: captcha.
   - Resposta: `{"sucesso":true,"url":"…","tfa":0,"vc":false}`. `tfa` pede 2FA; `vc`
     ativa captcha (após falhas seguidas — **não repetir login recusado**).
4. Logout: `GET /areas/shared/logoff.php`.

### Regras observadas

- **O `au` sozinho não autentica**: sem o cookie `PHPSESSID` toda chamada responde
  `302` para `../../index.php`. Cada login gera um `au` novo.
- O servidor não confere `Referer` nem `X-Requested-With`.
- **Duas sessões do mesmo usuário convivem** — logar pelo backend não derruba ninguém.
- **A sessão ociosa cai em menos de 5 minutos.** O site se mantém vivo com
  `tarefas-ajax.php?f=verificar` (telas normais, a todo momento) e
  `mobile-ajax.php?f=alive` (app mobile, a cada 60 s). O backend não imita isso: refaz o
  login ao receber o `302` (~1 s).
- Sessão expirada = qualquer resposta `3xx`.

## Funções testadas

Todas recebem `au` no corpo (form) ou na query, além do cookie.

### Imagens — `/areas/shared/imagem.php`

| Função | Parâmetros | Resposta |
|---|---|---|
| `f=listarImagem&id=<IdRequisicao>&rn=<aleatório>` | corpo: `au` | `{Lista:[{IdRI, NomArquivo, Tipo, DesTipo, TipoDado, Chave, Inativo, Retificacao, Url}], Info:{CodRequisicao, NomPaciente}, Percentual}` |
| `f=downloadImagem&id=<IdRI>&nom=<NomArquivo>&au=<au>` | GET | O arquivo (`image/jpeg`, `image/png`, `application/pdf`) |

- `IdRI` = `requisicaoimagem.IdRequisicaoImagem` no banco; `IdRequisicao` vem do
  `requisicaoListar` da API.
- `Url` veio vazia em todas as imagens testadas, inclusive as já sincronizadas; quando
  preenchida, o site abre esse link em vez do `downloadImagem`.
- `Tipo`/`DesTipo` vistos: 1 Imagem do PEDIDO, 2 FRASCO, 5 Documento, 15 Guia ASSINADA,
  16 Guia AUTORIZADA, 21 CPF, 26 Elegibilidade.
- Outras do módulo: `configTelaImagem`, `permissao` (o `api.lab` só lê: `Inserir/Alterar/Excluir: 0`),
  `laminas`, `getRequisicao`, e de gravação: `salvarImagem`, `deleteImagem`, `inativarImagem`, `girarImagem`…

### Ficha da requisição — `/areas/admissao/admissao-ajax.php?f=dadosRequisicao`

Parâmetros: `au`, `codBarra` (CodRequisicao), `pesqID`. É o que a tela de admissão
carrega ao abrir a requisição. Resposta `{sucesso, msg, dados:{…}}` com ~110 campos:

| Grupo | Campos |
|---|---|
| Identificação | `IdRequisicao`, `CodRequisicao`, `IdLaboratorio`/`NomLaboratorio`, `IdUnidade`/`NomUnidade` |
| Datas | `DtaSolicitacao`, `DtaPrevista`, `DtaFinalizacao`, `DtaColeta`, `HorColeta`, `HorChegada`, `HorAtendimento` |
| Status atual | `CodEvento`/`DesEvento`, `CodEventoFatur`/`DesEventoFatur`, `StatusExame` |
| Paciente | `CodPaciente`, `NomPaciente`, `NomSocial`, `DtaNascimento`, `Idade`, `Consentimento`, `AutorizaContatoPaciente` |
| Convênio / origem | `IdConvenio`/`NomConvenio`, `MatConvenio`, `ValidadeMatricula`, `NumGuiaConvenio`, `IdPlano`/`NomPlano`, `IdLocalOrigem`/`NomLocalOrigem`, `IdLocalSetor`/`NomLocalSetor`, `IdFontePagadora`/`NomFontePagadora` |
| Médicos | `CodMedico`, `NomMedico`, `CRM`, `CRMUF`, `CodConselho`, `IdCBO`/`DesCBO`; participante em `CodMedico2`, `NomMedico2`, `CRM2`… |
| Exame e cobrança | `CodExame`/`NomExame`, `ExameTipo` (`[{ID}]` = `fatexametipo.IdExameTipo`), `TestesPatClin`, `HtmlCampoExame` |
| Campos extras | `CampoExtra` `[{Id, Vlr}]` — Ids 3, 4, 6, 8 (ver abaixo) |
| Autorização | `NumGuiaPrincipal`, `DtaAutorizacao`, `SenhaAutorizacao`, `RespAutorizacao`, `NumGuiaPrestador`, `Token` |
| Material | `QtdSaco`, `QtdFrasco`, `QtdBloco`, `QtdLamina`, `AmostraPrincipal`, `Suspeita`, `IndicacaoClinica`, `Especialidade` |
| Indicadores | `PossuiImagem`, `PossuiTarefa`, `PossuiOcorrencia`, `PossuiContato`, `PossuiTermo`, `PossuiTermoRevogado`, `PossuiAnterior`, `PossuiRevisao`, `PossuiRetirada`, `PossuiProcEsp`, `PossuiPatClin`, `PossuiColoracao`, `PossuiMaterialExterno` |
| Correlação | `CorrelacaoGrupo`, `CorrelacaoReqs` |
| Pagamento | `IdFormaPagamento`/`DesFormaPagamento`, `Pagamento` (`{Bloqueado, Particular, IdInstituicao, Lote, Tabela:{Nome, Procedimentos:[{IdCP, Codigo, Descricao, ValorTabela…}]}}`), `Recibo`, `RPS`, `FormaPagto` |
| Outros | `Lote`, `CodPrioridade`/`DesPrioridade`, `Vip1/2/3`, `ExaAlvaro`, `Tipo`, `CampoTopo`, `AbaExterna` |

#### Comparação com as exportações em CSV do apLIS

| | `pesquisa_exame.csv` | `patologia_molecular.csv` | `analise_faturamento.csv` | `dadosRequisicao` |
|---|---|---|---|---|
| Escopo | Muitas requisições, período fechado | idem | idem, uma linha por cobrança | Uma requisição, ao vivo |
| Foco | Laudo: diagnóstico, macro/micro, topografia, patologistas, blocos/lâminas, CID | Resultado molecular: teste, controle, resultado, conclusão | Faturamento: lote, pré-fatura, NF/RPS, valores, glosa | Admissão: status, IDs, indicadores, correlação, pagamento |
| Status | `DesEvento` | `StatusRequisicao` | código + texto | código + texto ao vivo |
| IDs de convênio/local/fonte/médico | só nomes | só nomes | ✅ | ✅ |
| CPF, RG, sexo | ✅ | sexo, endereço, telefones | — | ❌ (só `CodPaciente`) |
| Campos extras | `Campo3/4/6/8` | — | `Campo3/4/6/8` | `CampoExtra` 3/4/6/8 |
| Indicadores `Possui*` e correlação | ❌ | ❌ | ❌ | ✅ |
| Requisições do dia | ❌ | ❌ | ❌ | ✅ |

`CampoExtra`/`CampoN`, pelos valores das exportações: **3** = sítio de coleta
("24-TGI", "8-ENDO/ECTOCERVICAL"), **4** = meio de preservação ("3-Gynoprep",
"2-Cellpreserv"), **6** = uma quantidade ("1", "01", "2" — significado não confirmado),
**8** = quase sempre vazio.

### Pacientes — `/areas/shared/autocomplete.php` (testado em 06/10/2026)

`GET autocomplete.php?f=paciente&au=<au>&term=<texto>` (o site manda também `_=<timestamp>`)
→ `[{id, value, cpf, dtNasc, nomSocial}]`, no máximo **100** itens.

- `id` = `CodPaciente`; `value` = nome; `dtNasc` em dd/mm/aaaa; `nomSocial` veio `null` em todos.
- `term` com nome: busca pelo **começo do nome completo** e ignora acento ("joao" acha
  "JOÃO…"; "joao medei" acha "JOAO MEDEIROS…"; "medeiros dantas" não acha nada).
- `term` com CPF: só **dígitos** (CPF formatado não acha). Encontra o paciente mesmo sem requisição.
- A tela de admissão usa `f=pacienteinativo`; nos testes devolveu o mesmo que `f=paciente`.
  O backend deve usar `f=paciente` (só ativos).
- Para comparar: o `requisicaoListar` da API aceita, no `nomPaciente`, a mesma busca
  (começo do nome ou CPF só com dígitos), mas só acha quem já tem requisição. Os comandos
  `pacienteListar`, `pacienteBuscar` e `pacienteBuscarCPF` **não existem** na API
  ("Comando não encontrado").

Plano de uso: `.scratch/busca-paciente-aplis/spec.md`.

### Médicos — `/areas/shared/autocomplete.php` (testado em 08/10/2026)

`GET autocomplete.php?f=medico&au=<au>&term=<texto>` → `[{id, value, crm, crmuf, conselho, email, vip, IdCbo, DesCbo}]`,
no máximo **100** itens.

- `id` = `CodMedico`; `value` = nome; `crm` é texto (pode ter zero à esquerda); `conselho` é a
  sigla (`"CRM"`, `"CRO"`…).
- `term` busca por **trecho** do nome ou do número ("199" acha 14199, 19994…), então um CRM
  curto pode encher os 100 itens.
- `f=medico` **omite os inativos**; `f=medicoinativo` devolve ativos **e** inativos (CRM 24464/DF,
  inativo no backup, só aparece no segundo). O backend usa `f=medicoinativo` para conferir se o
  médico já existe antes do `medicoSalvar` (`services/cadastroMedico.ts`).

#### Salvar paciente — `/areas/cadastro/paciente-ajax.php?f=salvar` (visto em HAR, 06/10/2026)

**Gravação — não usar sem decisão explícita** (ver "Catálogo por área"). Registrado só para
referência: é o que a tela "Cadastro de Paciente" envia ao salvar.

`POST` (form) → `{"sucesso":true,"msg":"","codPaciente":"<id>","mensagemAviso":0}`.

A tela manda **o formulário inteiro, inclusive os campos vazios**: é uma regravação do
registro, como o `pacienteSalvar` da API e o objeto `paciente` do `admissaoSalvar`. Para
alterar um campo só, é preciso ler o cadastro completo antes, com o `paciente-detail.php`
(abaixo).

| Grupo | Campos |
|---|---|
| Controle | `au`, `CodPaciente`, `CPFOriginal`, `CPFUnicoObrigatorio` (0), `mensagemAviso` (0), `Inativo` (0/1), `CPFTerc` (0/1), `DePara`, `CodExtra` |
| Identificação | `NomPaciente`, `DtaNascimento` (dd/mm/aaaa), `Sexo` (numérico, 1 = M), `NumExterno`, `CPF` (formatado), `CPFAusente`, `RGNumero`, `RGOrgao`, `RGUF`, `CNS`, `NomSocial`, `IdGenero`, `Consentimento`, `NomMae`, `EstadoCivil`, `Passaporte` |
| Convênio | `IdConvenio`, `NomConvenio`, `MatConvenio`, `ValidadeMatricula` |
| Endereço e contato | `CodCep`, `EndCep`, `EndLogradouro`, `NumEndereco`, `ComEndereco`, `EndCidade`, `EndUF`, `TelFixo`, `TelCelular`, `Email`, `Observacao` |

- `CPFOriginal` é o CPF antes da edição; com `mensagemAviso` (0 no envio visto), sugere que o
  site pede confirmação ao trocar ou repetir um CPF e reenvia com `mensagemAviso=1` (não verificado).
- `Observacao` (editor rich text) e `DePara` (tabela `#tblPacienteDePara`) são montados pelo
  JS da tela (`_g_CtrlToJson`, `_g_DePara` em `/js/admissao.js`), não são `input`s simples.

#### Ler o cadastro completo — `/areas/cadastro/paciente-detail.php` (testado em 06/10/2026)

`POST` (form) `{au, id: <CodPaciente>, req: <IdRequisicao ou vazio>}` → **HTML** do formulário
"Cadastro de Paciente" já preenchido (não é JSON; ~9 KB). É o que a tela de admissão carrega
ao abrir o cadastro (`/js/admissao.js`).

- Os `input`/`select` têm os **mesmos ids** dos campos que o `paciente-ajax?f=salvar` envia
  (tabela acima), com os valores atuais: `NomPaciente`, `DtaNascimento`, `CPF`/`CPFOriginal`,
  `Sexo` (select, `1` = M), `RGNumero`/`RGOrgao`/`RGUF`, `NomMae`, `IdConvenio`/`NomConvenio`,
  `MatConvenio`/`ValidadeMatricula`, endereço, telefones, `Email`, `Inativo` (checkbox)…
- É a única leitura do cadastro completo encontrada (a API não tem nenhuma). Com ela, um
  read-modify-write pelo site seria possível — mas a gravação continua sendo do site, sem contrato.

#### Dados do paciente na admissão — `/areas/admissao/admissao-ajax.php?f=dadosPaciente` (testado em 06/10/2026)

`POST` (form) `{au, CodPaciente}` → `{DtaNasc, Idade, MatConvenio, Validade, IdConvenio,
NomConvenio, NomSocial, CodMedico, NomMedico, CRM, CRMUF, CodConselho, Vip, PossuiObservacao}`.
É o que a tela de admissão preenche ao escolher o paciente. **Não traz** CPF, sexo, RG,
endereço, telefone nem e-mail — para o cadastro completo, use o `paciente-detail.php`.

### Pesquisas e listagens (vistas em HAR)

| Função | Parâmetros | Resposta |
|---|---|---|
| `shared/pesquisa-ajax.php?f=pesquisar` | `p`, `t` (paginação), `_pesqTipoData`, `_pesqDtaIni/Fim`, `_pesqCodPaciente`, `_pesqCodMedico`, `_pesqCodMedicoParticipante`, `_pesqIdFonte`, `_pesqIdLocal`, `_pesqIdConvenio`, `_pesqIdUnidade`, `_pesqIdLaboratorio`, `_pesqCodBarra`, `_pesqCodTipoExame`, `_pesqCodStatus`, `_pesqCodExame`, `_pesqNumGuia` (+ textos `_pesqPaciente`, `_pesqMedico`…) | `{page, count, total, data:[{IdRequisicao, CodRequisicao, IdLocalOrigem, DtaSolicitacao, DtaFinalizacao, DtaPrevista, NumExterno, CodPaciente, NomPaciente, IdExame, NomExame, DesEvento, StatusExame, CodMedico, CRM, CRMUF, CodPrioridade, Testes:[…]}]}` (50/página) |
| `recursos/logalteracao.php?f=pesquisar` | `logCodBarra`, `logLogin`, `logDescricao`, `logDtaIni`, `logHorIni`, `logDtaFim`, `logHorFim`, `logAntigo`, `Pagina` | `{QtdPaginas, Total, Lista:[{NumEvento, DtaEvento, Login, CodRequisicao, Evento, Dados, IdLog}]}` (100/página) — serve para auditar o que o `api.lab` gravou |
| `shared/dadosclinicos.php?f=get` | `IdRequisicao` | `{StatusExame, DadosClinicos, Observacoes}` |
| `faturamento/faturamento-ajax.php?f=listarRPS` | `DtaIni`, `DtaFim`, `Pesquisa`, `Pagina`, `Ordenar` | `{QtdPaginas, Total, Lista:[{IdRPS, NumeroRPS, DtaCriacao, ValorServicos, RazaoSocialTomador, NFeNumero, NFeCodigoVerificacao, StatusProcessamento, StatusPagamento, NomUsuario}]}` |
| `indicador/grafico.php?f=dados` | `Tipo` | `{dados:[{NomSetor, Atrasado, AtrasoSetor, NoPrazo, SemPrazo}]}` — prazos por setor |
| `histotecnica/histo-ajax.php?f=graficos` | `DtaBase`, `IdUsuario` | `{Lista:[{DtaPrevistaOrd, DtaAtual, DtaPrevistaCli, CodPrioridade, Imuno, Atraso}], Hora, Mes, Media}` |
| `imuno/imuno-ajax.php?f=graficos` | `DtaBase` | `{Lista, EquipDia, EquipMes, AnticorpoDia, AnticorpoMes}` |
| `captura`, `citologia`, `histotecnica`, `imuno` → `*-ajax.php?f=listarLote` | `Pesquisa`, `Pagina`, `Ordenar` | `{QtdPaginas, Total, Lista:[{IdLote, DtaInicio, Processo/Tipo, Responsavel, QtdReq, QtdFra/QtdBlo/QtdLam}]}` |

### Relatórios e exportações em CSV

Os CSVs que o laboratório exporta saem de duas formas.

**Exportação direta em ZIP** — Análise de Faturamento (confirmada pelo backend em 05/10/2026):

1. `POST faturamento/faturamento-ajax.php?f=validaIntervalo` — `Ini`, `Fim` (dd/mm/aaaa) → `{sucesso, msg}`.
2. `POST faturamento/faturamento-ajax.php?f=analiseFatZip` — `PeriodoIni`, `PeriodoFim`,
   `PeriodoTip` (1 = solicitação), `Cobranca` (1 = com cobranças) →
   `{sucesso, msg, arquivo: "analise_fat_<n>_<aaaammddhhmmss>_<n>"}`.
3. `GET faturamento/faturamento-ajax.php?f=analiseFatDownload&au=<au>&z=<arquivo>` →
   `analise_faturamento.zip` com `analise_faturamento.csv` (UTF-8 com BOM, `;`, 88 colunas
   — as mesmas do export manual; uma linha por cobrança; já inclui as requisições do dia).
   Demais parâmetros do `analiseFatZip` (vazios = todos): `Segmento`, `ExameTipo`,
   `Laboratorios`, `Unidades`, `Fontes`, `Convenios`, `Locais`, `Medicos`, `Exames`,
   `ExamesFat`, `Status`, `StatusFat`, `Patologistas`.

**Pesquisa de Exames** (confirmada pelo backend em 05/10/2026):

1. `POST recursos/pesquisaexame.php?f=validar` → `{sucesso, msg}`.
2. `POST recursos/pesquisaexame.php?f=zip` (mesmos parâmetros) →
   `{sucesso, msg, arquivo: "pesquisa_exame_<n>_<aaaammddhhmmss>_<n>"}`.
3. `GET recursos/pesquisaexame.php?f=download&au=<au>&z=<arquivo>` → `pesquisa_exame.zip`
   com `pesquisa_exame.csv` (UTF-8 com BOM, `;`, **69 colunas, idênticas ao export manual**;
   uma linha por peça/procedimento, então o mesmo `CodRequisicao` pode repetir).

Parâmetros (form, todos enviados mesmo vazios): `dat_PeriodoAdmIni/Fim` e
`dat_PeriodoFinIni/Fim` (dd/mm/aaaa), `int_Grupo1..3` (`01`, `0`, `0`), `bln_ExibirDetalhe`,
`bln_ExibirTopo`, os `Filtro<X>` (texto exibido, `_blank` quando vazio) com os valores em
`<X>` (`Unidade`, `Laboratorio`, `FontePagadora`, `LocalOrigem`, `Convenio`, `Medico`,
`ExameTipo`, `Exame`, `Evento`, `PatologistaResp`, `PatologistaDiag`, `Citotecnico`,
`Macroscopista`, `Especialidade`, `Diagnostico`, `Procedimento`, `Topografia`,
`TopografiaGrupo`, `Anticorpo`, `Coloracao`), `Palavra{Micro,Macro,DadosCli}[Exc]`,
`Paciente`, `IdadeIni/Fim`, `Sexo`, `bln_Consentimento`, `bln_ExameAtrasado`, `bln_Critico`,
`bln_Destaque`, `Interpretacao`, `dap_Par`, `das_Par`, `usr_Id` (`0`). Sem limite de linhas
(5 dias = 415 linhas em ~2 s) e já inclui as requisições admitidas no dia.

**Patologia molecular / captura** (confirmada pelo backend em 05/10/2026, tela Indicador → Captura):

1. `POST indicador/captura.php?f=zip` — `Tipo` (data do período: 1 = admissão, 2 = finalização),
   `PeriodoIni`, `PeriodoFim`, `Conclusao` (resultado do teste: vazio = todos, 0 = Negativo,
   1 = Positivo, 2 = Inconclusivo; `-1`, que o relatório PDF usa, devolve CSV vazio aqui),
   `Origem` (1 = Interno, 2 = Externo), `Local`, `Medico`, `MedicoParticipante`
   (Responsáveis na tela), `Patologista`, `Exame`, `Teste` → (o Re-teste, o "Agrupar por" e o
   "Exibir Detalhes" da tela só valem para o relatório `rptIndicadorCaptura`, não para o CSV) `{sucesso, msg, arquivo: "pat_molecular_<n>_<aaaammddhhmmss>_<n>"}`.
2. `GET indicador/captura.php?f=download&au=<au>&z=<arquivo>` → `patologia_clinica.zip` com
   `patologia_molecular.csv` (UTF-8 com BOM, `;`, **35 colunas, idênticas ao export manual**).
   Admissão de 05/09 a 05/10/2026, Interno: Positivo = 463 linhas, Negativo = 27.626,
   Inconclusivo = 14, todos = 28.490 (as ~390 linhas a mais não caem em nenhuma das três conclusões — provavelmente testes ainda sem resultado, não verificado).

Nas três exportações o `<n>` do nome do arquivo é o mesmo (172) — provavelmente o id do usuário.

O mesmo padrão `…Zip` → `…Download&z=` aparece em outras telas (não testadas):
faturamento (`relatorioFatLoteZip`, `susZip`, `siscanZip`, `sespaZip`, `ipeZip`, `downloadPesq`),
indicadores (`tatZip`, `slaZip`, `zipCap`, `zipPos`, `zipCit`, `zipCnc`, `zipCcd`, `zipKap`,
`zipDig`, `zipRet`, `zipRla`, `produtividadeCsv`, `npsCsv`, `arquivoCsv`).

**Gerador de relatórios** `POST shared/relatorio.php` (Crystal Reports): `rpt` (nome do
`.rpt`), `fmt`, `dwn` e os filtros com prefixo `p_`. Com `fmt=0` responde só o nome de um
PDF de pré-visualização, baixado em `GET /tmp/<nome>.pdf`. Formatos da tela: 1 Excel,
2 Excel só dados, 3 Word, 4 RTF, 5 CSV, 6 PDF — na exportação a resposta é o próprio
arquivo, e o site detecta o fim pelo cookie `aplis_rel_dwn_<dwn>` (só `fmt=0` foi visto).

| Relatório | Tela | CSV correspondente | Filtros vistos |
|---|---|---|---|
| `rptFaturamentoAnalise.rpt` | Faturamento → Gerenciamento | `analise_faturamento.csv` (exportado via `analiseFatZip`) | `p_dat_PeriodoIni/Fim`, `p_int_PeriodoTip`, `p_bln_Detalhes`, `p_bln_Cobrancas`, `p_int_Grupo1..3`, `p_Laboratorio`, `p_Unidade`, `p_CodFontePagadora`, `p_CodConvenio`, `p_CodLocalOrigem`, `p_CodMedico`, `p_CodExame`, `p_CodEvento`, `p_CodPatologista`… |
| `rptPesquisaExame.rpt` | Recursos → Pesquisa de Exames | `pesquisa_exame.csv` (exportado via `pesquisaexame?f=zip`) | `p_dat_PeriodoAdmIni/Fim`, `p_dat_PeriodoFinIni/Fim`, `p_bln_ExibirDetalhe`, `p_bln_ExibirTopo`, `p_Filtro*` (unidade, convênio, médico, exame, evento, patologistas, topografia, diagnóstico…) |
| `rptIndicadorCaptura.rpt` | Indicador → Captura | `patologia_molecular.csv` (exportado via `captura.php?f=zip`) | `p_dat_PeriodoIni/Fim`, `p_bln_ExibirRequisicao`, `p_int_Tipo`, `p_int_Conclusao` (-1 = todas), `p_int_Origem`, `p_Teste`, `p_Reteste`, `p_Patologista`… |

Chamadas vistas no código (não testadas) que interessam à admissão:
`admissao-ajax?f=listarCorrelaciona` (`CodPac`), `pesquisa-ajax?f=examesAnteriores`
(`IdRequisicao`, `CodPaciente`), `pesquisa-ajax?f=historico*`,
`ocr?f=extrairDadosAdmissao` (`IdReq` — OCR do próprio apLIS; confirmar que não grava),
`autocomplete?f=<medico|convenio|plano|local|cbo|procedimento|paciente|cep…>` (fonte
dos autocompletes, ao vivo), `captura-ajax?f=frascoGetStatus` / `dadosFrasco`.

## Catálogo por área

Áreas mapeadas: Admissão, Faturamento, Indicador, Recursos, Captura, Citologia,
Histotécnica, Imuno, Mobile e o código compartilhado (`comum.js`). **Faltam**: Cadastro,
Macroscopia, Microscopia, Técnica, Tarefas.

| Categoria | Módulos |
|---|---|
| Leitura útil | `pesquisa-ajax`, `autocomplete`, `dadosclinicos`, `logalteracao`, `imagem` (listar/baixar), `audio` (listar/baixar), `laudo` (baixar), `grafico`, `volexame`, `painel` |
| Bancada (lotes, frascos, lâminas, blocos, reações) | `captura-ajax`, `citologia-ajax`, `histo-ajax`, `imuno-ajax`, `laminas-ajax`, `frascos-ajax`, `cassete`, `bandeja` |
| Relatórios para download (CSV/ZIP) | `turnaround`, `slaentrega`, `produtividade`, `relatorio-nps`, `concordancia`, `concordancia-diagnostica`, `positivo`, `retificacao`, `retorno-laudo`, `kappa`, `digital`, `pesquisaexame` |
| Integrações com terceiros (enviam/importam laudos e pedidos) | `tasy`, `dasa`, `labalvaro`, `matrix`, `hapvida`, `unimedrs`, `pixeon`, `pathai`, `salux`, `ipog`, `siscolo`, `omie`, `fortes`, `prevent`, `sjc`, `sishosp`, `hsvp`, `genesis`, `noraybanks`, `pathoctrl`, `syngoo`, `esw`, `intargos` |
| Gravação em geral | Qualquer `salvar*`, `excluir*`, `inserir*`, `gerarNF`, `enviar*`, `liberar`, `unificarpac`, `expurgo`… — **não usar sem decisão explícita**: passa por fora das validações da API e o log do apLIS registra o `api.lab`, não o operador |
| **Não tocar** | `logsistema` (logs PHP/SQL do servidor), `baixabackup` (download de backups do banco) — infraestrutura do fornecedor, não dados do laboratório |

## Como estender este levantamento

1. No navegador, DevTools → Network com **Preserve log**, navegar pelas telas desejadas
   e exportar **Save all as HAR** para fora do repositório.
2. Extrair do HAR as chamadas `<módulo>.php?f=<função>` (dos JS e das requisições
   gravadas) e somar ao `apLIS_Site_Endpoints.json`.
3. Testar só leitura, com login e logout explícitos, ocultando dados de pacientes.
4. **Apagar o HAR** e fazer logout: ele contém o cookie de sessão, o login cifrado (que
   pode ser decifrado com a chave da página) e dados de pacientes.
