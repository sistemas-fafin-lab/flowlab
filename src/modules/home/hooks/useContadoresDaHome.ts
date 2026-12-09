// Contadores dos cartões da Home pelo react-query (ADR 0002). O status `low-stock` e
// `expired` dos produtos é atualizado por gatilho no banco (`update_product_status`);
// aqui só lemos as contagens exatas.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase';
import { datasDeCorteDaHome } from '../domain/datasDeCorte';

export interface ContadoresDaHome {
  pendingRequests: number;
  approvedRequests: number;
  lowStockCount: number;
  expiringCount: number;
  myPendingRequests: number;
}

export const CONTADORES_DA_HOME_VAZIOS: ContadoresDaHome = {
  pendingRequests: 0,
  approvedRequests: 0,
  lowStockCount: 0,
  expiringCount: 0,
  myPendingRequests: 0,
};

export const chavesContadoresDaHome = {
  todos: ['home', 'contadores'] as const,
  doDepartamento: (departamento?: string | null) =>
    ['home', 'contadores', departamento ?? null] as const,
};

async function lerContadoresDaHome(departamento?: string | null): Promise<ContadoresDaHome> {
  const { agora, trintaDiasAtras, emTrintaDias } = datasDeCorteDaHome();

  const [pendingRes, approvedRes, lowStockRes, expiringRes, myPendingRes] = await Promise.all([
    supabase
      .from('requests')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending'),
    supabase
      .from('requests')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'approved')
      .gte('created_at', trintaDiasAtras),
    supabase
      .from('products')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'low-stock'),
    supabase
      .from('products')
      .select('id', { count: 'exact', head: true })
      .lte('expiration_date', emTrintaDias)
      .gt('expiration_date', agora),
    departamento
      ? supabase
          .from('requests')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending')
          .eq('department', departamento)
      : Promise.resolve({ count: 0 }),
  ]);

  return {
    pendingRequests: pendingRes.count || 0,
    approvedRequests: approvedRes.count || 0,
    lowStockCount: lowStockRes.count || 0,
    expiringCount: expiringRes.count || 0,
    myPendingRequests: myPendingRes.count || 0,
  };
}

export function useContadoresDaHome(departamento?: string | null) {
  return useQuery({
    queryKey: chavesContadoresDaHome.doDepartamento(departamento),
    queryFn: () => lerContadoresDaHome(departamento),
  });
}
