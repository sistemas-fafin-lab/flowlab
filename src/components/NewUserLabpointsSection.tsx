import React from 'react';
import { Loader2, AlertTriangle } from 'lucide-react';
import type { SetorLabpoints } from '../utils/labpointsUsuario';
import type { EstadoDestino } from '../utils/acessosUsuario';
import { DetalheSistema, SeloSistema } from './NewUserSeloSistema';

// Seção "Criar também no LabPoints" do modal Novo Usuário (NewUserForm). Só apresentação: o estado e as chamadas
// à API ficam no formulário. A conta de lá nasce com o mesmo e-mail e a mesma senha temporária do FlowLab, e o
// e-mail de boas-vindas é um só. O setor é o do LabPoints, lido do próprio LabPoints (modo `setores_labpoints`):
// só se envia um valor que existe lá.

const selectClass =
  'w-full px-3 py-2 text-sm border rounded-xl focus:ring-2 transition-all duration-200 bg-white dark:bg-gray-900/50 text-slate-800 dark:text-gray-100 border-slate-300 dark:border-gray-600 hover:border-slate-400 dark:hover:border-gray-500 focus:ring-blue-500/30 focus:border-blue-500 disabled:opacity-60';
const labelClass = 'block text-xs font-medium text-slate-600 dark:text-gray-400 mb-1';

/** `nao-configurado`: o servidor não tem a integração ligada (LABPOINTS_API_URL/KEY); a seção fica desligada. */
export type StatusSetoresLabpoints = 'carregando' | 'ok' | 'erro' | 'nao-configurado';

interface Props {
  ativo: boolean;
  onAtivo: (v: boolean) => void;
  setor: string;
  onSetor: (v: string) => void;
  setores: SetorLabpoints[];
  status: StatusSetoresLabpoints;
  mensagem: string;
  onRecarregar: () => void;
  /** Cadastro em andamento: trava os campos. */
  travado: boolean;
  /** Mostra o erro de "setor obrigatório" depois de uma tentativa de envio. */
  erroSetor: boolean;
  /** Resultado da busca "já existe no LabPoints?"; `bloqueado` trava e desmarca. */
  estado?: EstadoDestino | null;
  /** Sem conta nova no Flow: a senha temporária é nova e vai num e-mail só do LabPoints. */
  semFlow?: boolean;
}

const NewUserLabpointsSection: React.FC<Props> = ({
  ativo, onAtivo, setor, onSetor, setores, status, mensagem, onRecarregar, travado, erroSetor, estado, semFlow,
}) => {
  const naoConfigurado = status === 'nao-configurado';
  const bloqueado = Boolean(estado?.bloqueado);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-gray-700 px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <label className={`flex items-center gap-2.5 ${naoConfigurado || bloqueado ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
          <input
            type="checkbox"
            checked={ativo}
            disabled={travado || naoConfigurado || bloqueado}
            onChange={(e) => onAtivo(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 dark:border-gray-600 text-blue-600 focus:ring-blue-500"
          />
          <span className="text-sm font-medium text-slate-800 dark:text-gray-100">Criar também no LabPoints</span>
        </label>
        <SeloSistema estado={estado} />
      </div>
      {/* A mensagem de "não configurado" já aparece abaixo; não repete. */}
      {!naoConfigurado && <DetalheSistema estado={estado} />}

      {naoConfigurado && (
        <p className="mt-2 text-xs text-slate-500 dark:text-gray-400">
          Integração com o LabPoints não configurada neste ambiente. O cadastro segue só no Flow.
        </p>
      )}

      {ativo && !naoConfigurado && (
        <div className="mt-3 space-y-2" aria-live="polite">
          <div>
            <label htmlFor="nu-lp-setor" className={labelClass}>Setor no LabPoints</label>
            <select
              id="nu-lp-setor"
              value={setor}
              disabled={travado || status !== 'ok'}
              onChange={(e) => onSetor(e.target.value)}
              aria-invalid={erroSetor}
              className={`${selectClass} ${erroSetor ? 'border-red-400 dark:border-red-500' : ''}`}
            >
              <option value="">{status === 'carregando' ? 'Carregando setores…' : 'Selecione o setor'}</option>
              {setores.map((s) => (
                <option key={s.slug} value={s.slug}>{s.label}</option>
              ))}
            </select>
            {erroSetor && <p className="mt-1 text-xs text-red-500 dark:text-red-400">Selecione o setor do LabPoints.</p>}
          </div>

          {status === 'carregando' && (
            <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-gray-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Consultando os setores do LabPoints…
            </p>
          )}

          {status === 'erro' && (
            <div role="alert" className="px-3 py-2 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-amber-900 dark:text-amber-100 space-y-1.5">
              <p className="flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-px" />
                <span>{mensagem || 'Não foi possível consultar os setores do LabPoints.'}</span>
              </p>
              <p>Tente de novo ou desmarque a opção para cadastrar só no Flow.</p>
              <button
                type="button"
                onClick={onRecarregar}
                className="px-2.5 py-1 font-medium rounded-lg border border-amber-500 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors"
              >
                Tentar de novo
              </button>
            </div>
          )}

          {status === 'ok' && (
            <p className="text-xs text-slate-500 dark:text-gray-400">
              {semFlow
                ? 'Senha temporária nova, em e-mail só do LabPoints.'
                : 'Mesma senha temporária do Flow, trocada no 1º acesso.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default NewUserLabpointsSection;
