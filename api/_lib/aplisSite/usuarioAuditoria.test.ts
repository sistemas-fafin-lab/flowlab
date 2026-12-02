import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AuditoriaIndisponivel,
  TentativaAnterior,
  registrarDesfecho,
  reservar,
  tentativaAnterior,
  type BaseTentativa,
} from './usuarioAuditoria.js';

interface Opcoes {
  linhas?: unknown[];
  erroSelect?: { message: string };
  erroInsert?: { code?: string; message: string };
  erroUpdate?: { message: string };
}

/** Cliente Supabase falso, só com o que a auditoria usa. Guarda o que foi inserido e atualizado. */
function clienteFalso(o: Opcoes = {}) {
  const inserts: Record<string, unknown>[] = [];
  const updates: { patch: Record<string, unknown>; id: unknown }[] = [];
  const cliente = {
    from: (tabela: string) => {
      expect(tabela).toBe('aplis_usuario_criacao');
      return {
        select: () => ({
          eq: () => ({ in: () => ({ limit: async () => ({ data: o.linhas ?? [], error: o.erroSelect ?? null }) }) }),
        }),
        insert: (linha: Record<string, unknown>) => {
          inserts.push(linha);
          return { select: () => ({ single: async () => (o.erroInsert ? { data: null, error: o.erroInsert } : { data: { id: 41 }, error: null }) }) };
        },
        update: (patch: Record<string, unknown>) => ({
          eq: async (_coluna: string, id: unknown) => {
            updates.push({ patch, id });
            return { error: o.erroUpdate ?? null };
          },
        }),
      };
    },
  } as unknown as SupabaseClient;
  return { cliente, inserts, updates };
}

const BASE: BaseTentativa = {
  userId: 'admin-1',
  loginAplis: 'maria.silva',
  modeloLogin: 'ana.modelo',
  idModelo: 7,
  grupos: 1,
  funcionalidades: 3,
  setores: 1,
};

describe('tentativaAnterior', () => {
  it('null quando não há tentativa que bloqueie', async () => {
    expect(await tentativaAnterior('maria.silva', clienteFalso().cliente)).toBeNull();
  });
  it('devolve por que bloqueia', async () => {
    expect(await tentativaAnterior('maria.silva', clienteFalso({ linhas: [{ resultado: 'INCERTO' }] }).cliente)).toBe('INCERTO');
  });
  it('sem poder ler o rastro, não adivinha: AuditoriaIndisponivel', async () => {
    await expect(tentativaAnterior('maria.silva', clienteFalso({ erroSelect: { message: 'caiu' } }).cliente)).rejects.toBeInstanceOf(AuditoriaIndisponivel);
  });
});

describe('reservar', () => {
  it('grava PENDENTE sem nenhum campo de senha', async () => {
    const { cliente, inserts } = clienteFalso();
    expect(await reservar(BASE, cliente)).toEqual({ id: 41 });
    expect(inserts).toEqual([
      {
        user_id: 'admin-1',
        login_aplis: 'maria.silva',
        modelo_login: 'ana.modelo',
        id_modelo: 7,
        resultado: 'PENDENTE',
        grupos: 1,
        funcionalidades: 3,
        setores: 1,
      },
    ]);
    expect(Object.keys(inserts[0]).join(' ')).not.toMatch(/senha/i);
  });

  it('violação do índice único (23505) = já houve tentativa', async () => {
    await expect(reservar(BASE, clienteFalso({ erroInsert: { code: '23505', message: 'duplicate key' } }).cliente)).rejects.toBeInstanceOf(TentativaAnterior);
  });

  it('qualquer outra falha = sem auditoria, nada deve ser enviado', async () => {
    await expect(reservar(BASE, clienteFalso({ erroInsert: { code: '42501', message: 'rls' } }).cliente)).rejects.toBeInstanceOf(AuditoriaIndisponivel);
  });
});

describe('registrarDesfecho', () => {
  it('atualiza a linha reservada', async () => {
    const { cliente, updates } = clienteFalso();
    await registrarDesfecho(41, 'CRIADO', { idUsuarioAplis: 123, mensagem: 'ok' }, cliente);
    expect(updates).toHaveLength(1);
    expect(updates[0].id).toBe(41);
    expect(updates[0].patch).toMatchObject({ resultado: 'CRIADO', id_usuario_aplis: 123, mensagem: 'ok' });
  });

  it('nunca lança: a escrita falhar não pode virar erro depois de criar', async () => {
    await expect(registrarDesfecho(41, 'CRIADO', {}, clienteFalso({ erroUpdate: { message: 'caiu' } }).cliente)).resolves.toBeUndefined();
  });

  it('corta a mensagem em 500 caracteres', async () => {
    const { cliente, updates } = clienteFalso();
    await registrarDesfecho(41, 'RECUSADO_SITE', { mensagem: 'x'.repeat(900) }, cliente);
    expect(String(updates[0].patch.mensagem)).toHaveLength(500);
  });
});
