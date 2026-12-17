# 0002: react-query como padrão de busca de dados no app inteiro

Data: 2026-12-09 · Status: aceito

## Contexto

Até aqui o react-query só existia na Qualidade, com um cliente criado em cada rota: o cache se perdia ao trocar de tela dentro dela. O resto do app busca com `useEffect` em hooks próprios (cerca de 40) ou com o cache caseiro (`useDataCache`, 4 hooks), e várias telas falam direto com o banco. A cada tela nova era preciso decidir de novo como buscar dados (`.scratch/refactor/spec.md`, Fase 2).

## Decisão

- **Busca com `useQuery`, gravação com `useMutation`.** A tela não chama o banco: usa hooks do módulo da área, que fazem a consulta.
- **Invalidação no sucesso.** O `onSuccess` da mutação invalida as chaves que a gravação afeta, e quem está lendo recebe o dado novo sem recarregar a página.
- **Chaves começam pelo nome da área**, por exemplo `['solicitacoes', 'periodo', departamento]`. Invalidar pelo prefixo (`['solicitacoes', 'periodo']`) alcança todas as variações. As chaves da Qualidade (`['riscos']`, `['ihq', id]`...) ficam como estão.
- **Um só cliente, dentro da parte logada do app** (`src/lib/ClienteDeDados.tsx`, montado em `AuthenticatedApp`), recriado quando o id do usuário muda. No logout a parte logada é desmontada e o cache vai junto. Um cliente no topo do app, junto da autenticação, sobreviveria ao logout, e quem entrasse em seguida no mesmo navegador poderia ver dados do usuário anterior; limpar o cache no evento de logout dependeria de lembrar de todo caminho de saída.
- **Padrões do cliente são os da biblioteca.** Uma busca que precise de outro comportamento muda as opções nela mesma, não no cliente.
- **Regras que estavam nas telas viram funções puras do domínio do módulo, com teste.** Não se testa a sequência de chamadas ao Supabase.

## Consequências

- Primeira área no padrão: o Período de solicitações (`src/modules/solicitacoes`).
- As outras áreas migram uma por issue (`.scratch/refactor/issues/03` a `14`); o cache caseiro saiu nas issues 15 e 16 (`useDataCache` foi apagado).
- O react-query passa a fazer parte do pacote principal, porque o cliente envolve a moldura (menu), que também vai buscar dados por ele.
- Cache alimentado pelo Realtime (o chat das Solicitações e a Central de notificações, por `src/lib/realtimeNoCache.ts`) é a exceção ao "invalidar no sucesso": o evento, e o envio que o antecede, gravam no cache com `setQueryData` por uma regra pura do domínio (`juntarMensagem`), sem buscar a lista de novo. Se a lista ainda não chegou ou há uma busca em andamento, invalida, para a busca não apagar o que o evento gravou.
- Dado que precisa estar fresco na hora de gravar (por exemplo as travas contra baixa duplicada) é lido do banco na hora, por função de serviço, e não do cache.
