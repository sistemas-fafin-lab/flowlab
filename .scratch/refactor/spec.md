# Refactor da arquitetura

Status: ready-for-agent

> Fase 1 no ar (PR #44, 09/Dez/2026). Fases 2 a 4 abertas nas issues `01` a `26`.
> O diagnóstico com os números está em `docs/plans/refactor/PLANO_REFACTOR.md`. **Esta
> spec é a fonte da verdade para o comportamento esperado; o plano guarda os números e a
> tabela de arquivos.**

## Problem Statement

O FlowLab cresceu rápido: cerca de 261 mil linhas, mais de um commit por dia na `main` e
módulos novos entrando todo mês (Faturamento, Situação de Guias, EVA, Gerador de
Orçamento...). Isso trouxe dores que todos sentem, e não só quem programa:

- **Para quem usa o sistema:** antes de aparecer a tela de login, o navegador baixava o
  sistema inteiro (5,79 MB de JavaScript, 1,5 MB comprimido), inclusive as telas que a
  pessoa nunca vai abrir. Num computador lento ou numa rede ruim do posto de coleta, a
  primeira abertura demorava.
- **Para quem desenvolve:** cada rota nova da API precisava ser registrada em três
  lugares: o dispatcher da Vercel, um servidor Docker e um plugin de desenvolvimento
  escrito à mão para cada área. Esquecer um dos três fazia a tela quebrar só no ambiente
  de desenvolvimento ("Unexpected token '<'") ou só no Docker. O servidor Docker já não
  conhecia a maior parte das rotas, e ninguém percebia porque ele não estava em uso.
- **Para quem mantém:** parte das telas antigas (TI, Usuários, Solicitações) fala direto
  com o banco, misturando consulta, regra e desenho no mesmo arquivo. Alguns arquivos
  passam de 2 mil linhas e mudam toda semana. O de consultas do Faturamento ao MySQL do
  laboratório tem quase 5 mil linhas e 86 commits em 6 meses. Cada mudança neles é lenta
  e arriscada.
- **Para quem decide:** surgiu a ideia de migrar para o Next.js, mas sem saber se ela
  resolveria essas dores ou só trocaria de lugar o mesmo código.

## Solution

Um refactor em passos pequenos, cada um pronto para ir ao ar sozinho, sem uma branch
longa que nunca volta para a `main`, e sem trocar de stack antes de organizar o código.

1. **Fase 1, ganhos rápidos (feita e no ar):**
   - Cada tela passou a ser baixada só quando é aberta. O JavaScript antes do login caiu
     para 563 kB (168 kB comprimido). O menu continua na tela enquanto a página carrega.
   - Depois de um deploy, se uma aba aberta antes dele pedir uma tela que mudou, a página
     recarrega sozinha uma vez, em vez de ficar em branco.
   - No ambiente de desenvolvimento, um só repassador serve toda a API, rodando os mesmos
     arquivos que a Vercel roda. Rota nova passa a funcionar sem configuração extra.
   - O deploy Docker/VPS, que ninguém usava, foi removido. A Vercel é o único lugar onde
     o sistema roda.
2. **Fase 2, acesso a dados fora das telas:** um só cliente do react-query no app
   inteiro (hoje só a Qualidade usa, com um cliente por rota); depois as consultas das
   telas de Solicitações, Estoque, Usuários, TI e das telas com consultas avulsas vão
   para hooks do react-query, área por área; por fim sai o cache caseiro.
3. **Fase 3, quebrar os arquivos que mais mudam:** as consultas do Faturamento ao MySQL do
   laboratório, a gestão de Solicitações, o hook de Cotações e a tela de Agendamentos.
4. **Fase 4, decidir sobre o Next.js** com o código já organizado e números atualizados.

## User Stories

### Quem usa o sistema

1. Como colaborador do laboratório, quero que a tela de login apareça rápido mesmo num computador lento, para não perder tempo no começo do turno.
2. Como colaborador de um posto de coleta com internet fraca, quero baixar só as telas que eu abro, para o sistema não travar na primeira abertura do dia.
3. Como faturista, quero que o menu continue na tela enquanto uma página nova carrega, para não perder a referência de onde estou.
4. Como faturista, quero que as telas de Faturas, Contas a Receber, Glosas e Recursos, Indicadores e Calendário de envios continuem com as mesmas permissões por tela (ADR 0001), para não ganhar nem perder acesso com o refactor.
5. Como usuário com a aba aberta durante um deploy, quero que a página recarregue sozinha quando uma tela não puder mais ser baixada, para não ficar olhando uma tela em branco.
6. Como usuário, quero que essa recarga aconteça uma vez só, para não cair num ciclo de recargas se o erro não for do deploy.
7. Como coordenação de qualquer setor, quero que todas as rotas e o "Acesso Negado" continuem iguais, para que o refactor não mude o que cada cargo enxerga.
8. Como colaborador sem permissão de gerenciar usuários, quero continuar sem ver o CPF dos colegas depois que a tela de Usuários for reorganizada, para que a regra de privacidade de 02/12 continue valendo.
9. Como equipe de TI, quero que Kanban, Chamados, Projetos e Mind Map continuem funcionando igual depois que as consultas saírem das telas, para não parar o atendimento.
10. Como solicitante, quero criar, acompanhar e conversar sobre minha Solicitação (SC/SM) do mesmo jeito depois do refactor, incluindo o chat em tempo real e o período de solicitações.
11. Como gestor que aprova cotações, quero que a tela de aprovação do gestor e o fluxo das cotações não mudem quando o hook de Cotações for dividido.
12. Como recepção de Análises Clínicas, quero criar agendamentos no LAB-HUB, corrigir identidade e anexar documentos do mesmo jeito depois que a tela de Agendamentos for dividida.
13. Como faturista, quero que Situação de Guias, Conferência de guia e o Calendário de recursos mostrem os mesmos números depois que o módulo de consultas ao MySQL for dividido.

### Quem desenvolve

14. Como desenvolvedor, quero que `npm run dev` sirva toda a API sem eu registrar a rota num plugin, para não ver "Unexpected token '<'" depois de criar uma action.
15. Como desenvolvedor, quero que a API no dev rode exatamente o mesmo arquivo que a Vercel roda, para que o que funciona no dev funcione em produção.
16. Como desenvolvedor, quero que uma rota fixa de uma área tenha prioridade sobre o dispatcher da área, como na Vercel, para não haver diferença entre os dois ambientes.
17. Como desenvolvedor, quero que um upload que lê o corpo cru (sem interpretação de JSON) funcione no dev, para testar o envio de documentos da recepção localmente.
18. Como desenvolvedor, quero que um erro no handler responda 500 em JSON no dev, com a mensagem, para entender a falha sem abrir o terminal.
19. Como desenvolvedor, quero que o código interno da API (pasta de bibliotecas) não seja exposto como rota no dev, para não chamar por engano algo que não é endpoint.
20. Como desenvolvedor, quero registrar uma rota nova em um lugar só, para não esquecer o servidor Docker que já ninguém usava.
21. Como desenvolvedor, quero um padrão único de busca de dados, para não precisar decidir de novo a cada tela entre react-query e hooks próprios.
22. Como desenvolvedor, quero que as telas recebam dados de hooks ou serviços do módulo, para mudar o desenho da tela sem mexer na consulta e vice-versa.
23. Como desenvolvedor, quero que as regras que hoje moram dentro das telas (status, quem pode aprovar, período) virem funções puras com teste, para mudar a regra com segurança.
24. Como desenvolvedor do Faturamento, quero o módulo de consultas ao MySQL dividido por assunto, para achar a consulta de lotes, glosas, pendências ou guias sem rolar 5 mil linhas.
25. Como desenvolvedor, quero que dividir um arquivo grande não mude nenhuma consulta SQL nem comportamento, para que a revisão do PR seja só "mudou de lugar".
26. Como desenvolvedor, quero que o TypeScript continue checando as props das telas carregadas sob demanda, para pegar erro de uso na compilação.
27. Como desenvolvedor com `node_modules` desatualizado, quero que o erro do dev diga qual pacote falta, para resolver com `npm install` sem investigar.
28. Como desenvolvedor, quero importar só as constantes de rota de um módulo no menu, sem puxar as telas dele, para não desfazer o carregamento sob demanda sem perceber.

### Quem mantém e decide

29. Como responsável pelo sistema, quero cada passo do refactor num PR pequeno que vai ao ar sozinho, para não acumular uma branch que não consegue mais voltar para a `main`.
30. Como responsável pelo sistema, quero um único lugar de deploy (Vercel), para não manter infraestrutura que ninguém usa.
31. Como responsável pelo sistema, quero que a decisão "dois runtimes para a mesma API" apareça como revogada na documentação, com o motivo, para quem vier depois não recriar o Docker achando que ele existe.
32. Como responsável pelo sistema, quero decidir sobre o Next.js depois de organizar o código, com números atualizados, para não migrar por moda.
33. Como responsável pelo banco de teste, quero que as migrations aplicadas lá fiquem registradas no histórico e no guia, para saber o estado do banco sem comparar objeto a objeto.
34. Como agente de código, quero cada issue com dependências, critérios de pronto e roteiro de verificação, para trabalhar sem perguntar a cada passo.

## Implementation Decisions

### Fase 1 (feita)

- **Telas sob demanda.** O roteamento carrega cada tela com carregamento sob demanda do
  React. As telas exportadas pelo índice de um módulo são carregadas por um auxiliar que
  escolhe o export pelo nome; o nome é checado pelo TypeScript. A espera fica dentro da
  moldura (menu), não em volta dela.
- **Ficam no pacote principal** só o login, a troca de senha obrigatória e a moldura. O
  menu e o roteamento importam **só constantes de rota** e hooks do menu direto dos
  arquivos do módulo, nunca o índice dele. As rotas do módulo de Guias foram separadas
  num arquivo de constantes para isso. A regra está na documentação do projeto como
  exceção ao "cada módulo exporta pelo índice".
- **Recarga depois do deploy.** O sistema ouve o evento de falha de carga do Vite e
  recarrega a página. Uma marca na sessão do navegador impede uma segunda recarga num
  intervalo de 10 segundos, para não entrar em ciclo quando o erro não é de deploy.
- **Repassador de dev.** Um único plugin do Vite, ativo só no servidor de
  desenvolvimento, resolve `/api/<área>/<nome>` como a Vercel: primeiro o arquivo fixo da
  área, depois o dispatcher da área com `action = <nome>`. Ele adapta a requisição e a
  resposta do Node ao contrato da Vercel (`query`, `body`, `status().json()`, `send`,
  `redirect`). Respeita o `bodyParser: false` de quem lê o corpo cru. Nomes fora de
  `[a-z0-9-]` e áreas que começam com `_` não são rota.
- **Variáveis de ambiente no dev.** O repassador leva todas as variáveis do `.env` sem
  prefixo `VITE_` para o servidor de dev. Isso amplia o que antes era uma lista por área;
  nada disso chega ao navegador. Ele também completa `SUPABASE_URL` e
  `SUPABASE_ANON_KEY` a partir das versões `VITE_`.
- **Deploy.** Saem a imagem Docker, o compose do FlowLAB com ngrok e o servidor HTTP
  próprio. Fica o compose do WAHA, que está em uso na VPS. Continuam 11 funções na
  Vercel, dentro do limite de 12 do plano.
- **Banco de teste.** As 17 migrations de 27/11 a 08/12 foram aplicadas pelo transaction
  pooler, numa transação, ensaiadas antes com `ROLLBACK` e registradas no histórico. O
  acerto de baixas com IDs de produção ficou de fora, como o guia manda.

### Fases 2 a 4 (abertas)

- **Padrão de dados: react-query no app inteiro (decidido em 09/Dez/2026).** A pesquisa
  mostrou que o react-query só existe na Qualidade, com um cliente criado em cada rota (o
  cache se perde ao trocar de tela dentro dela), que o cache caseiro serve só a 4 hooks e
  que os outros cerca de 40 hooks buscam com efeito simples. A troca é em
  expande-e-contrai: primeiro o cliente único e uma tela de exemplo (issue 01), depois
  uma área por issue (03 a 14), por fim os hooks do cache caseiro e a saída dele (15 e
  16). Busca com `useQuery`, gravação com `useMutation` e invalidação das chaves
  afetadas no sucesso. O padrão vira a ADR 0002.
- **Acesso a dados.** As telas deixam de chamar o banco. As consultas vão para hooks ou
  serviços do módulo da área. O contexto de autenticação fica como está, porque é o
  próprio login. Para TI, decidir se nasce um módulo de TI ou se reaproveita o que a EVA
  já tem sobre as mesmas tabelas.
- **Divisão das consultas do Faturamento ao MySQL.** O arquivo já está separado em
  seções por assunto e tem 56 importadores. A divisão também é em expande-e-contrai: cada
  assunto vai para um módulo próprio e o arquivo atual reexporta (issues 17 a 20); no fim
  os importadores mudam e o arquivo único sai (issue 21).
- **Divisão dos arquivos grandes.** Cada divisão começa com a proposta dos módulos de
  destino (vocabulário de módulos profundos, interface e seam), combinada antes de mover.
  As consultas SQL e a interface que as telas usam não mudam. A gestão de Solicitações só
  é dividida depois que as consultas saírem dela. A tela de Dashboard fica fora: é
  grande, mas quase não muda.
- **Next.js.** Só depois das Fases 2 e 3. O maior ganho dele para este sistema já veio
  com o repassador de dev. Componentes de servidor exigiriam levar a sessão do Supabase
  para cookies, mexendo em permissões e RLS. Se for adiante, a migração é aos poucos: o
  app atual inteiro dentro de uma rota que captura todos os caminhos, só no navegador.

## Testing Decisions

- **O que é um bom teste aqui:** verifica comportamento pela interface pública, não a
  implementação. O valor esperado vem de um exemplo conhecido ou da regra, nunca
  recalculado como o código calcula. Mudar a estrutura interna sem mudar o comportamento
  não pode quebrar o teste.
- **Seams da Fase 1 (combinados com o usuário):**
  - **Repassador de dev, testado pelo HTTP:** um servidor do Vite de verdade, com uma
    pasta de API de exemplo, recebe requisições reais. Cobre: dispatcher com a action e a
    query, prioridade da rota fixa, corpo JSON, JSON malformado (400), corpo cru, bytes
    crus na resposta, variáveis do servidor, erro do handler (500 em JSON) e não exposição
    da pasta interna. Não cobre os handlers reais.
  - **Recarga depois do deploy:** a decisão de recarregar é uma função pura (primeira
    falha, falha repetida dentro do intervalo, falha depois do intervalo, marca ilegível).
  - **Telas sob demanda:** sem teste automatizado; verificadas pelo build, pelo
    typecheck e por navegação real nas 21 telas de todas as áreas, logado no dev.
- **Seams propostos para as Fases 2 e 3 (a confirmar com o usuário):**
  - **Um seam por módulo:** a interface de dados do módulo (os hooks ou serviços que as
    telas passam a usar). As regras que saírem das telas vão para funções puras do
    domínio do módulo e são testadas ali.
  - Testes que só conferem a cadeia de chamadas do cliente do Supabase ficam de fora,
    porque quebram em qualquer refactor sem mudar comportamento. Quando a função de dados
    transforma o resultado (mapeia, filtra, agrega), testa-se a transformação com o
    cliente substituído.
  - Nas divisões de arquivos grandes, os testes que já existem são a rede de segurança e
    não devem precisar de alteração.
- **Prior art:** funções puras de domínio com teste em quase todos os módulos novos
  (Faturamento, EVA, Gastos de TI, Qualidade, Gerador de Orçamento); o teste do adapter
  de API de Análises Clínicas; o teste do repassador de dev pelo HTTP.
- **Verificação de cada issue:** typecheck sem erro novo (hoje há 25 antigos), lint nos
  arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`,
  contra o banco de teste.

## Out of Scope

- Migrar para o Next.js agora (fica para a issue 11).
- Renderizar no servidor ou levar a sessão do Supabase para cookies.
- Mudar regras de negócio, permissões, RLS ou o que as telas mostram. Bug achado no
  caminho vira issue própria.
- Dividir a tela de Dashboard (quase não muda).
- Mover os domínios antigos para a estrutura de módulos só por organização, sem uma issue
  de acesso a dados ou de divisão que peça isso.
- O compose do WAHA e o timer da EVA na VPS.
- Apagar o clone antigo do FlowLAB na VPS (decisão de quem administra a máquina).
- Unificar o adaptador do repassador de dev com outro código: o único outro usuário, o
  servidor Docker, foi removido.

## Further Notes

- A primeira análise contou 188 acessos ao banco em 51 arquivos. A contagem certa é 548
  em 89 arquivos, porque muitas chamadas estão escritas em várias linhas. Desses
  arquivos, só 29 são telas; os módulos novos já usam hooks e serviços.
- Ao aplicar as migrations, o banco de teste mostrou tabelas criadas fora do histórico
  (guias, modelos de resposta de TI, criação de usuário no apLIS). As migrations eram
  idempotentes e só completaram o que faltava, mas vale lembrar que o histórico do teste
  não é a fonte da verdade do schema.
- Com `node_modules` desatualizado, o dispatcher de uma área falha inteiro no dev,
  porque importa todos os handlers da área. A issue 02 trata da mensagem.
- Issues: `01` cliente único do react-query; `02` pendências da Fase 1; `03` a `16`
  acesso a dados e fim do cache caseiro; `17` a `25` divisão dos arquivos grandes; `26`
  decisão sobre o Next.js (`ready-for-human`). As outras estão `ready-for-agent`.
- Achados da pesquisa das issues 01 a 05 que mudam comportamento e por isso ficam fora
  do refactor: `27` chat das solicitações aberto sem login e `28` período de
  solicitações sem proteção no banco (as duas `needs-triage`).
- Achados da pesquisa das issues 06 a 10, também fora do refactor (`needs-triage`): `31`
  view de alçadas lida sem login (já fechada no teste e na produção), `32` edição de usuário por quem não gerencia cargos diz
  que salvou e não grava, e `33` anexos de chamado de TI apagados pela metade e bucket
  aberto. Na mesma pesquisa: qualquer logado grava em `products` e cria projeto de TI pela
  API (a tela confere a permissão, o banco não); ficou registrado nas issues 06 e 09.
- Achados da pesquisa das issues 11 a 16 (10/Dez/2026), também fora do refactor
  (`needs-triage`): `34` comentários e anexos de chamados `novo_colaborador` legíveis por
  qualquer logado (furando `it_requests_select`), `35` arrastar card no Kanban com filtro
  move o card errado + gravações silenciosas na TI + divergência `Desenvolvedor` ×
  `canManageIT`, e `36` PDF consolidado da folha fica órfão em `_tmp/` + link do e-mail de
  holerite aponta para `/rh/holerites` em vez de `/meu-perfil`. Na mesma pesquisa:
  apareceram mais 5 `.tsx` com acesso direto fora da §3 do plano (`MotivoDialog`,
  `PainelColetasPage`, `EnvioApoioPage`, `AgingDetalheModal` e `NovoTituloModal`),
  incorporados nas issues 12, 13 e 14; e no banco de teste `quotation_items` tem uma
  política `"RLS SET"` (`ALL true/true`) anulando `canManageRoles`, `payment-attachments` e
  `request-attachments` são públicos com `DELETE` aberto, `maintenance-images` não existe no
  teste e `stock_movements` já passa de 1.000 linhas (2.844) sem paginação — tudo registrado
  nas issues 15 e 16.
- Ao propor as issues, a pesquisa também achou a validação de CPF copiada dentro da tela
  de Agendamentos, ao lado da validação comum do sistema (issue 25), e que o detalhe do
  chamado de TI é usado também pela Home da EVA (issue 10).
