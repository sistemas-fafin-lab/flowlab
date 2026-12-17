# 02: Pendências da Fase 1

**What to build:** dois pontos que a revisão do PR #44 deixou.

1. **O TypeScript volta a checar as props das telas carregadas sob demanda.** Hoje o
   auxiliar do roteamento converte cada tela para um tipo genérico: uma prop esquecida ou
   a mais não é acusada na compilação (por exemplo, o `children` do provedor da
   Qualidade).
2. **No `npm run dev`, um pacote faltando é dito com todas as letras.** Quando um handler
   da API não carrega porque falta um pacote (como aconteceu com o `pg` em 09/12), a
   resposta 500 diz qual pacote falta e sugere `npm install`, em vez da mensagem crua do
   carregador de módulos.

**Blocked by:** None (can start immediately)

**Status:** done (09/12/2026, branch `refactor/plano-arquitetura`)

- [x] O auxiliar de telas sob demanda mantém o tipo das props de cada tela; o roteamento
      compila sem erro novo e sem `any`.
- [x] Prova de que a checagem voltou: uma tela com prop obrigatória sem a prop, ou com uma
      prop que não existe, não compila (conferir uma vez e desfazer; não precisa ficar
      teste de tipo no repositório).
- [x] No repassador de dev, um erro "Cannot find module/package '<nome>'" vira 500 com uma
      mensagem que nomeia o pacote e sugere `npm install`; outros erros continuam como
      estão.
- [x] Teste pelo HTTP, como os que já existem do repassador: um handler de exemplo que
      importa um pacote inexistente responde 500 com o nome do pacote.
- [x] Verificação do plano (§4): typecheck sem erro novo, lint nos arquivos tocados, suíte
      completa e as telas tocadas abertas logado no `npm run dev`, contra o banco de teste.

## Pesquisa (09/Dez/2026)

**Tipo do auxiliar (protótipo conferido com o typecheck e o lint do projeto).** Um tipo
condicional que extrai as props do export resolve. Com ele, o provedor da Qualidade sem
`children` e uma prop inexistente numa tela do Faturamento não compilam. O trecho veio do
protótipo:

```ts
type Tela<T> = T extends React.ComponentType<infer P> ? React.ComponentType<P> : never;

function telaSobDemanda<M, K extends keyof M>(
  carregar: () => Promise<M>,
  nome: Tela<M[K]> extends never ? never : K,
) {
  return lazy(async () => ({ default: (await carregar())[nome] as Tela<M[K]> }));
}
```

- Limite conhecido: um export que é uma função comum (por exemplo, a função de
  permissões por tela do Faturamento) também passa, porque para o TypeScript qualquer
  função de um argumento parece um componente. O nome errado continua barrado (só nomes
  que existem no módulo).
- A tentativa com `React.ComponentType<never>` não serve: ela apaga as props e quebra o
  provedor da Qualidade.

**Erro de pacote faltando.** Com o `pg` fora do `node_modules`, o carregador do Vite
devolveu `Cannot find module 'pg' imported from '<arquivo>'`. Como o dispatcher de uma
área importa todos os handlers dela, um pacote faltando derruba a área inteira no dev; a
mensagem clara é o que encurta a investigação.

## Comments

**09/Dez/2026: feita.** `telaSobDemanda` (src/App.tsx) agora usa o tipo do protótipo
(`Tela<T>`), sem `any`. Prova, conferida uma vez e desfeita: `<QualidadeProviders />` sem
`children`, `<FaturasDashboard propQueNaoExiste={1} />` e um nome de export inexistente
deram erro de compilação. No `vite.devApi.ts`, um erro "Cannot find module/package '<nome>'"
com especificador de pacote (não caminho relativo/absoluto) vira 500 com
"Falta o pacote '<nome>' no node_modules. Rode npm install…"; subcaminho e escopo são
reduzidos ao nome do pacote (`@a/b/c` → `@a/b`). Os outros erros seguem iguais. Teste novo
pelo HTTP em `vite.devApi.test.ts`. Verificação: `tsc -p tsconfig.app.json` com os mesmos
25 erros antigos, eslint limpo nos 3 arquivos, suíte 3647/3647, `/faturamento/faturas` e
`/qualidade` abertas logado no `npm run dev` (banco de teste), sem erro no console.
