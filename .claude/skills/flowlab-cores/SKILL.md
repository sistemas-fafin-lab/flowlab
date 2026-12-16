---
name: flowlab-cores
description: Regras de cor do Design System do FlowLab (Tailwind, tema claro e escuro). Use SEMPRE antes de escrever ou revisar JSX com classes de cor — telas, modais, drawers, tabelas, badges, avisos — e quando o usuário reclamar de texto escuro no tema escuro, contraste ruim ou "corrigir as cores".
---

# Cores no FlowLab

Fonte completa: `docs/DESIGN_SYSTEM_FLOWLAB.md` (seções "Paleta de Cores" e "Dark Mode"). Tailwind com `darkMode: 'class'`: o tema escuro só aparece onde há classe `dark:`.

## A regra que mais quebra

**Texto nunca herda cor do `body`.** O `body` tem texto escuro; no tema escuro, qualquer texto sem cor própria (ou sem um contêiner colorido acima) sai quase preto sobre fundo escuro. Já aconteceu em células de tabela (`<td>`), títulos `<strong>` e corpo de modal.

1. **Contêiner define a cor base:** todo painel que pinta fundo (`bg-white`/`dark:bg-gray-800`) — modal, drawer, card, linha `<tr>` — leva também `text-slate-700 dark:text-slate-300`. Os filhos herdam dali.
2. **Toda cor de texto clara tem par escuro:** `text-slate-800` sem `dark:text-…` é bug. Nunca escreva uma sem a outra.
3. **Destaques dentro do texto** (`<strong>`, título de card, número do registro): `text-slate-800 dark:text-slate-100`.

## Pares padrão

| Papel | Claro | Escuro |
|---|---|---|
| Título / destaque | `text-slate-800` | `dark:text-slate-100` |
| Texto corpo (base do contêiner) | `text-slate-700` | `dark:text-slate-300` |
| Texto secundário | `text-slate-600` | `dark:text-slate-400` |
| Texto fraco / legenda | `text-slate-500` | `dark:text-slate-400` |
| Cabeçalho de tabela | `text-slate-500` | `dark:text-slate-400` |
| Fundo de painel | `bg-white` | `dark:bg-gray-800` |
| Fundo de seção dentro do painel | `bg-gray-50` | `dark:bg-white/5` |
| Borda | `border-gray-100` / `border-slate-200` | `dark:border-white/10` |
| Divisória de linha | `border-gray-100` | `dark:border-white/5` |
| Hover de linha | `hover:bg-gray-50` | `dark:hover:bg-white/5` |
| Link | `text-blue-600` | `dark:text-blue-400` |
| Erro (texto) | `text-red-600` | `dark:text-red-400` |

Estados (badge, pílula, aviso): fundo claro `-50`/`-100` + texto `-700`/`-800` no claro; no escuro `dark:bg-<cor>-500/10 dark:text-<cor>-300 dark:border-<cor>-500/30`. Antes de criar uma pílula, procure a do módulo (ex.: `TOM` e `Pilula` em `src/modules/qualidade/components/ui/tons.tsx`) e reuse.

## Antes de entregar

1. Rode a busca de cor sem par escuro nos arquivos que você tocou:

   ```bash
   rg -nP 'className="(?![^"]*dark:text-)[^"]*\btext-(gray|slate)-[5-9]00\b' <arquivos>
   ```

   Zero resultados. (Classes em template string `` `...` `` ou `cn(...)` não entram na busca: confira à mão.)
2. Procure texto sem classe que não esteja dentro de contêiner com cor base:

   ```bash
   rg -nP '<(td|strong|h[1-6]|p|span|li)( |>)(?![^>]*className)' <arquivos>
   ```

3. Veja a tela no navegador **nos dois temas** (botão de lua no topo da sidebar). Texto escuro sobre fundo escuro só aparece olhando.

> Componentes compartilhados (`src/components/ui/DrawerLateral.tsx`, `ModalBase` da Qualidade) já definem a cor base. Componente novo que pinta fundo precisa fazer o mesmo.
