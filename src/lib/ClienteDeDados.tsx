// O cliente único do react-query (ADR 0002). Fica dentro da parte logada do app
// e nasce de novo quando o usuário muda: no logout a parte logada é desmontada e
// o cache vai junto, e quem entrar depois no mesmo navegador nunca vê, nem por um
// instante, dado do usuário anterior. Os padrões do cliente são os da biblioteca.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

function Cliente({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

export function ClienteDeDados({ usuarioId, children }: { usuarioId: string; children: ReactNode }) {
  // A chave pelo usuário recria o cliente (e tudo abaixo dele) quando o usuário muda.
  return <Cliente key={usuarioId}>{children}</Cliente>;
}
