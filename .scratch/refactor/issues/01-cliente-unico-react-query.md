# 01: Cliente único do react-query, com Período de solicitações como primeira tela

**What to build:** o app inteiro passa a ter um só cliente do react-query, montado junto da autenticação. A Qualidade deixa de criar um cliente por rota e usa o único: ao navegar entre as telas da Qualidade, o que já foi carregado continua em cache. A tela de Período de solicitações é a primeira fora da Qualidade a buscar e gravar pelo react-query, e serve de exemplo do padrão.

O padrão fica registrado numa ADR (0002): busca com `useQuery`, gravação com `useMutation` e invalidação das chaves afetadas no sucesso, um tempo de validade padrão no cliente e chaves de cache nomeadas pela tabela ou pelo assunto. O cache caseiro (`useDataCache`) continua funcionando até a issue 16.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Um cliente do react-query para o app inteiro; a Qualidade usa esse cliente e o seu provedor de período continua funcionando.
- [ ] Período de solicitações sem chamada direta ao banco; salvar o período atualiza a tela sem recarregar.
- [ ] A regra "hoje está dentro do período?" é função pura com teste, se ainda não for.
- [ ] ADR 0002 com o padrão, e a seção "Data Fetching" da documentação do projeto atualizada.
- [ ] Conferir: entrar em Ocorrências, ir para Cortesias e voltar sem a lista recarregar do zero.
- [ ] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Comments
