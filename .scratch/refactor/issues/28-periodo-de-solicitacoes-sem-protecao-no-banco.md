# 28: Período de solicitações sem proteção no banco

**What to build:** o Período de solicitações passa a valer também no banco, e não só na
tela. Só quem tem `canConfigureRequestPeriods` muda o período, e o departamento da Área
Técnica deixa de ter duas linhas.

**Blocked by:** None (can start immediately)

**Status:** ready-for-human — testado logado no teste; falta só produção (`20261217150000` e depois `20261217170000`).

- [x] Conferir na **produção**, só leitura, as políticas da tabela de períodos e as linhas
      que existem: iguais ao teste (09/12).
- [ ] Política de gravação exigindo `canConfigureRequestPeriods`
      (`current_user_has_permission`); leitura para qualquer usuário logado.
- [ ] Decidir com o usuário o que fazer com a linha `Área Técnica` (com T maiúsculo), que
      o app não lê, e tornar o departamento único sem diferenciar maiúsculas.
- [ ] Decidir com o usuário se o banco deve barrar SM fora do período (hoje só a tela
      barra), e se o período pode virar o mês (início maior que o fim, hoje nunca abre).
- [ ] Ensaiar no banco de teste com `ROLLBACK` antes de aplicar.

## Achado (09/Dez/2026)

Na pesquisa da issue 01, no banco de teste:
- A única política da tabela de períodos libera todos os comandos para qualquer usuário
  logado. A tela confere `canConfigureRequestPeriods`, mas qualquer logado consegue mudar
  o período pela API do Supabase.
- Existem as linhas `Área técnica` (dias 1 a 5) e `Área Técnica` (dias 1 a 20). O app lê
  só a primeira; o único do departamento diferencia maiúsculas.
- Nenhuma migration do repositório cria a tabela, e nada no banco impede uma SM fora do
  período.

**Produção (09/12/2026, só leitura pelo Supabase CLI):** a mesma política única
(ALL para `authenticated`, `true`/`true`) e as mesmas três linhas: `Área técnica` 1 a 5,
`Área Técnica` 1 a 20 e `general` 20 a 25. O papel anônimo tem permissões concedidas na
tabela, mas a política só vale para `authenticated`, então sem login a leitura e a
gravação são barradas.

## Comments

**17/Dez/2026 — pesquisa (produção só leitura, `supabase db query --linked`, e código).**

Produção hoje:
- `request_periods`: a mesma política única de 09/12 (`ALL` para `authenticated`, `true`/`true`).
  `anon` e `authenticated` têm todos os privilégios de tabela, inclusive `TRUNCATE`. O índice
  `unique_department` diferencia maiúsculas. Os CHECK só limitam cada dia a 1–31; nada impede
  início maior que o fim, nem no banco nem na tela (`RequestPeriodConfig.tsx`).
- Linhas: `general` 20–25 (alterada em 07/12/2026), `Área técnica` **15–20** (alterada em
  15/12/2026; era 1–5 em 09/12) e `Área Técnica` 1–20 (de 04/08/2025, nunca mais mexida).
  Nenhum usuário ativo tem o departamento `Área Técnica` com T maiúsculo (10 têm `Área técnica`),
  e o app só lê `Área técnica` (`PERIODO_AREA_TECNICA`): a segunda linha é lixo.
- Quem configura (`canConfigureRequestPeriods`): Administrador (1 ativo), Analista Financeiro
  (2), Compras e Estoque (2), Desenvolvedor Master 1 (3) e II (2), Diretor (2) e Operador (0).
  Não há registro de quem fez as mudanças de 07/12 e 15/12.

SM fora do período:
- A SM é gravada direto em `requests` pelo navegador (`useInventory.addRequest`); só a tela
  (`GestaoDeSolicitacoes`, `podeAbrirSolicitacao`) barra, e quem tem `canApproveRequests` não é
  barrado.
- São 421 SMs desde o início, 81 nos últimos 6 meses. Muitas caem fora do período *atual*,
  mas o período mudou e não há histórico, então isso não prova que alguém passou pela API.
  Desde a última mudança de cada período: 3 SMs, todas dentro.

Achado ao lado: a política de INSERT de `requests` é `WITH CHECK (true)`. Qualquer logado grava
uma solicitação em nome de outra pessoa (`requested_by_user_id` livre). O único lugar que cria
solicitação já grava `session.user.id`, então exigir `requested_by_user_id = auth.uid()` não
quebra nada.

Proposta (a decidir):
1. `request_periods`: leitura para logado; gravação só com `canConfigureRequestPeriods`; tirar
   os privilégios de `anon` e o `TRUNCATE`.
2. Apagar a linha `Área Técnica` e trocar o índice por um único em `lower(department)`.
3. Período que vira o mês: ou o banco recusa início maior que o fim (CHECK, e a tela avisa), ou
   a regra passa a aceitar a virada (ex.: 25 a 5). Hoje um período assim nunca abre.
4. SM fora do período no banco: gatilho no INSERT de `requests` com `type = 'SM'`, que usa o
   departamento do perfil de quem grava e o dia em `America/Sao_Paulo`, e deixa passar quem tem
   `canApproveRequests`. É o mesmo que a tela faz hoje.
5. Junto: INSERT de `requests` só em nome próprio.

**17/Dez/2026 — decisões do usuário e implementação.** Tudo da proposta, e o período que vira
o mês passa a valer (25 a 5 = do dia 25 ao fim do mês e do 1 ao 5).
- Migration `20261217150000_periodo_de_solicitacoes_no_banco.sql`: leitura do período para
  logado e gravação só com `canConfigureRequestPeriods`; `anon` sem privilégios; sai a linha
  `Área Técnica` e entra um único em `lower(department)` (o `unique_department` fica, porque o
  upsert da tela usa `ON CONFLICT (department)`); o gatilho `trigger_requests_sm_no_periodo`
  recusa SM fora do período (mesma regra da tela, dia de São Paulo, quem tem
  `canApproveRequests` passa); INSERT de `requests` só em nome próprio.
- `periodoAberto` aceita o período que vira o mês (com teste). A mensagem do banco chega à tela
  ao criar a solicitação (`useInventory.addRequest` e `NovaSolicitacaoForm`).
- Ensaiada no teste com `ROLLBACK` e aplicada/registrada: o usuário comum é barrado na SM fora
  do período, abre SC, não grava em nome de outro e não altera o período; quem configura
  altera; quem aprova abre SM fora do período; com o período aberto, o comum abre SM.
- **Falta:** produção e o teste logado (configurar o período e abrir SM dentro e fora dele).

**17/Dez/2026 — revisão de código.**
- "Em nome próprio" só conferia `requested_by_user_id`; nome (`requested_by`), departamento e
  data aceitavam qualquer valor. A migration `20261217170000_solicitacao_dados_do_solicitante.sql`
  preenche os três no INSERT a partir do perfil de quem grava e do dia de hoje em São Paulo (o app
  mandava a data UTC, que depois das 21h já era o dia seguinte). Ensaiada (nome, departamento e
  data falsos viraram os do perfil e o de hoje) e aplicada/registrada no teste.
- Trocar SC por SM depois de gravar, para fugir do período, já era recusado pelo
  `requests_proteger_decisao_sc` (20261020230000): achado da revisão descartado.
- **Produção:** `20261217150000` e depois `20261217170000`.

**17/Dez/2026 — teste logado no `npm run dev` contra o banco de teste.** Usuários `teste.calendario.*` com cargos trocados só durante o teste (Administrador, Solicitante e RH) e devolvidos no fim; os dados criados foram apagados.
- Solicitante de Faturamento no dia 17 (período 20 a 25): a tela marca a SM como "Período fechado"; pela API a SM é recusada com a mensagem do período; gravar em nome de outro é recusado; SC com nome, departamento e data falsos foi gravada com os do perfil e a data de hoje; trocar SC por SM é recusado; alterar o período é ignorado (0 linhas).
- Gestor salvou pela tela um período que vira o mês (25 a 18): aparece "Dia 25 ao dia 18" e o Solicitante abriu SM pela tela.
- Com o formulário aberto, o período fechou por trás: a tela mostrou "Solicitações de Material só são permitidas entre os dias 20 e 25 de cada mês." O período voltou a 20 a 25.
