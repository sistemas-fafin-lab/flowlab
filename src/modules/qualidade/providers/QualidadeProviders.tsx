// O cliente do react-query é o único do app, montado na parte logada (ADR 0002):
// o cache da Qualidade sobrevive à troca de tela entre as rotas dela.
//
// PeriodoProvider é o estado de "período atual" compartilhado entre as telas
// deste módulo (worklist ↔ indicadores ↔ cotas) — específico do módulo, também
// namespaced aqui, não no app inteiro (design.md D7).

import type { ReactNode } from 'react';
import { PeriodoProvider } from './PeriodoProvider';

export function QualidadeProviders({ children }: { children: ReactNode }) {
  return <PeriodoProvider>{children}</PeriodoProvider>;
}
