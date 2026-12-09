# 01: Cliente único do react-query, com Período de solicitações como primeira tela

**What to build:** a parte logada do app passa a ter um só cliente do react-query. A
Qualidade deixa de criar um cliente por rota e usa esse cliente: ao navegar entre as
telas da Qualidade, o que já foi carregado aparece na hora e é atualizado em segundo
plano, em vez de começar do zero. O Período de solicitações vira a primeira área fora da
Qualidade no padrão: a tela de configuração e a gestão de Solicitações leem o período pelo
mesmo hook. Quando a coordenação salva um período novo, a gestão de Solicitações já usa o
período novo, sem recarregar a página.

O padrão fica registrado na ADR 0002.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Um só cliente do react-query, montado **dentro da parte logada do app** e recriado
      quando o usuário muda (ver "Logout" abaixo). Os padrões do cliente continuam os da
      biblioteca, os mesmos que a Qualidade usa hoje.
- [ ] O provedor da Qualidade deixa de criar cliente próprio e mantém só o provedor de
      período dela, que continua guardando o período no navegador.
- [ ] Um hook do Período de solicitações: ler o período de um departamento e salvar
      (upsert); salvar invalida o cache do período.
- [ ] A tela de configuração do período e a checagem da gestão de Solicitações usam esse
      hook; nenhuma das duas chama o banco direto para o período.
- [ ] Regras puras com teste: qual período vale para o departamento do usuário (os
      departamentos que usam o período da Área Técnica) e se o período está aberto num
      dia. Sem configuração, continua aberto.
- [ ] ADR 0002: busca com `useQuery`, gravação com `useMutation`, invalidação das chaves
      afetadas no sucesso, chaves novas começando pelo nome da área (as da Qualidade
      ficam como estão) e o cliente dentro da parte logada.
- [ ] A seção "Data Fetching with Hooks" da documentação do projeto passa a mostrar o
      padrão novo; o cache caseiro aparece como legado até a issue 16.
- [ ] Conferir: entrar em Ocorrências, ir para Cortesias e voltar: a lista aparece sem o
      carregando do zero.
- [ ] Conferir: sair do sistema e entrar com outro usuário no mesmo navegador; nenhuma
      tela mostra, nem por um instante, dado do usuário anterior.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Pesquisa (09/Dez/2026)

**Como está hoje**
- react-query 5.101.4 já é dependência. Só a Qualidade usa: cerca de 30 chaves de cache
  sem prefixo de área (`['riscos']`, `['ihq', id]`, `['ocorrencia', id]`...) e cerca de
  40 chamadas de invalidação. Nenhuma tela da Qualidade muda as opções padrão do cliente,
  só uma busca pontual da tela de EPI (validade zero).
- O provedor da Qualidade cria o cliente com `useState`, mas cada rota da Qualidade monta
  o próprio provedor. O cliente nasce de novo a cada troca de tela, e o cache se perde.
  O provedor de período da Qualidade guarda o período no navegador, por isso o período
  sobrevive à troca de tela e não é afetado.
- Fora da Qualidade, a gestão de Solicitações e o modal de retirada só importam funções
  puras de EPI do domínio da Qualidade, sem react-query.

**Logout: onde montar o cliente**
- O cache caseiro de hoje fica dentro da parte logada do app e some sozinho no logout,
  porque a parte logada é desmontada. Um cliente montado no topo do app, junto da
  autenticação, sobreviveria ao logout: quem entrasse em seguida no mesmo navegador
  poderia ver dados do usuário anterior enquanto as buscas novas não chegam.
- Por isso o cliente fica dentro da parte logada, recriado quando o id do usuário muda.
  Limpar o cache no evento de logout do Supabase seria a alternativa, mas depende de
  lembrar de limpar em todo caminho de saída (há três chamadas de logout no contexto de
  autenticação).

**Período de solicitações**
- A tabela tem um período por departamento (`department` único): `general` e
  `Área técnica`. A configuração salva os dois por upsert.
- A regra mora dentro da gestão de Solicitações: os departamentos Área técnica, Biologia
  Molecular, Qualidade e Transporte usam o período da Área Técnica; os outros, o geral.
  O período está aberto quando o dia de hoje está entre o início e o fim, inclusive. Sem
  configuração, está aberto. Quem aprova solicitações não é barrado. Só a SM é barrada; a
  SC passa sempre.
- Um período que vira o mês (início 25, fim 5) nunca abre com a regra atual. A issue
  mantém isso; se for erro, vira issue própria.
- O período só é checado no navegador. Nenhuma migration do repositório cria a tabela,
  e o banco não impede uma SM fora do período (ver issue 28).
- No banco de teste existem as linhas `Área técnica` (1 a 5) e `Área Técnica` (1 a 20).
  O app só lê a primeira; a segunda está órfã porque o único é sensível a maiúsculas (ver
  issue 28).

**Documentação conferida:** guia rápido e invalidação a partir de mutação do TanStack
Query v5 (Context7): cliente via provedor, `useQuery`/`useMutation` e
`invalidateQueries` no `onSuccess`.

## Comments
