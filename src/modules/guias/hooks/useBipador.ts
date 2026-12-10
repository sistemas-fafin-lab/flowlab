// Campo de bipe das duas telas. O leitor digita os 13 dígitos (com ou sem Enter): ao completar
// 13 dígitos o código sai na hora, o campo limpa e o próximo bipe já pode chegar. Os códigos
// vão para uma fila processada em ordem, então bipar várias guias em sequência não perde
// nenhuma enquanto o servidor responde. Enter com 12 dígitos completa o zero inicial (leitor que
// o descarta); com outra quantidade avisa (onInvalido).

import { useCallback, useRef, useState } from 'react';
import { lerBipe } from '../utils/dominio';

export function useBipador(processar: (cod: string) => Promise<void>, onInvalido: (digitos: string) => void) {
  const [valor, setValor] = useState('');
  const [naFila, setNaFila] = useState(0);
  const fila = useRef<string[]>([]);
  const rodando = useRef(false);
  const processarRef = useRef(processar);
  processarRef.current = processar;

  const drenar = useCallback(async () => {
    if (rodando.current) return;
    rodando.current = true;
    try {
      while (fila.current.length) {
        const cod = fila.current.shift()!;
        setNaFila(fila.current.length + 1);
        // Erros são tratados (e mostrados) por quem processa; a fila segue.
        await processarRef.current(cod).catch(() => undefined);
      }
    } finally {
      rodando.current = false;
      setNaFila(0);
    }
  }, []);

  const mudar = useCallback(
    (texto: string) => {
      const l = lerBipe(texto);
      if (l.tipo !== 'codigo') {
        setValor(texto);
        return;
      }
      setValor('');
      fila.current.push(l.cod);
      void drenar();
    },
    [drenar],
  );

  const enter = useCallback(() => {
    const l = lerBipe(valor, true);
    if (l.tipo === 'codigo') {
      setValor('');
      fila.current.push(l.cod);
      void drenar();
    } else if (l.tipo === 'digitos' && l.digitos) {
      onInvalido(l.digitos);
      setValor('');
    }
  }, [valor, onInvalido, drenar]);

  return { valor, setValor, mudar, enter, naFila };
}
