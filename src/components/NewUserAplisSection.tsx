import React from 'react';
import { Loader2, ShieldCheck, AlertTriangle } from 'lucide-react';
import type { PreviaAplis } from '../utils/aplisUsuario';
import type { EstadoDestino } from '../utils/acessosUsuario';
import { DetalheSistema, SeloSistema } from './NewUserSeloSistema';

// Seção "Criar também no apLIS" do modal Novo Usuário (NewUserForm). Só apresentação: o estado e as chamadas
// à API ficam no formulário, que é quem sabe nome, e-mail e CPF. Compacta de propósito: o modal já é alto, e o que
// não precisa estar à vista (nomes dos grupos e setores, chaves de atenção) fica recolhido.

const inputClass =
  'w-full px-3 py-2 text-sm border rounded-xl focus:ring-2 transition-all duration-200 bg-white dark:bg-gray-900/50 text-slate-800 dark:text-gray-100 placeholder:text-slate-400 dark:placeholder:text-gray-500 border-slate-300 dark:border-gray-600 hover:border-slate-400 dark:hover:border-gray-500 focus:ring-blue-500/30 focus:border-blue-500 disabled:opacity-60';
const labelClass = 'block text-xs font-medium text-slate-600 dark:text-gray-400 mb-1';
const chipClass =
  'inline-flex items-center rounded-full bg-slate-200/70 dark:bg-gray-700 text-slate-700 dark:text-gray-200 px-2 py-0.5 text-xs';

export type StatusPrevia = 'idle' | 'loading' | 'erro';

interface Props {
  ativo: boolean;
  onAtivo: (v: boolean) => void;
  login: string;
  onLogin: (v: string) => void;
  modelo: string;
  onModelo: (v: string) => void;
  senha: string;
  onSenha: (v: string) => void;
  previa: PreviaAplis | null;
  statusPrevia: StatusPrevia;
  problemas: string[];
  confirmo: boolean;
  onConfirmo: (v: boolean) => void;
  podeConferir: boolean;
  onConferir: () => void;
  /** Cadastro em andamento: trava os campos. */
  travado: boolean;
  /** Resultado da busca "já existe no apLIS?"; `bloqueado` trava e desmarca. */
  estado?: EstadoDestino | null;
}

const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;
const nomes = (itens: { nome: string }[]): string => (itens.length ? itens.map((i) => i.nome).join(', ') : 'nenhum');

const NewUserAplisSection: React.FC<Props> = ({
  ativo, onAtivo, login, onLogin, modelo, onModelo, senha, onSenha,
  previa, statusPrevia, problemas, confirmo, onConfirmo, podeConferir, onConferir, travado, estado,
}) => {
  const m = previa?.modelo;
  const bloqueado = Boolean(estado?.bloqueado);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-gray-700 px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <label className={`flex items-center gap-2.5 ${bloqueado ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
          <input
            type="checkbox"
            checked={ativo}
            disabled={travado || bloqueado}
            onChange={(e) => onAtivo(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 dark:border-gray-600 text-blue-600 focus:ring-blue-500"
          />
          <span className="text-sm font-medium text-slate-800 dark:text-gray-100">Criar também no apLIS</span>
        </label>
        <SeloSistema estado={estado} />
      </div>
      <DetalheSistema estado={estado} />

      {ativo && (
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="nu-aplis-login" className={labelClass}>Login no apLIS</label>
              <input
                id="nu-aplis-login"
                type="text"
                value={login}
                disabled={travado}
                onChange={(e) => onLogin(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                title="Minúsculas, números, ponto, hífen ou sublinhado"
                className={inputClass}
                placeholder="maria.silva"
              />
            </div>
            <div>
              <label htmlFor="nu-aplis-modelo" className={labelClass}>Usuário-modelo</label>
              <input
                id="nu-aplis-modelo"
                type="text"
                value={modelo}
                disabled={travado}
                onChange={(e) => onModelo(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                title="Login de quem tem o acesso a copiar. Lido do backup do apLIS, que atrasa cerca de 1 dia: quem foi criado hoje ainda não aparece."
                className={inputClass}
                placeholder="ana.modelo"
              />
            </div>
            <div>
              <label htmlFor="nu-aplis-senha" className={labelClass}>Senha inicial</label>
              <input
                id="nu-aplis-senha"
                type="password"
                value={senha}
                disabled={travado}
                onChange={(e) => onSenha(e.target.value)}
                autoComplete="new-password"
                title="O apLIS pede a troca no primeiro acesso. Não vai no e-mail de boas-vindas: passe à pessoa por outro canal."
                className={inputClass}
                placeholder="Mín. 8 · não vai no e-mail"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={onConferir}
                disabled={!podeConferir || statusPrevia === 'loading' || travado}
                title={podeConferir ? undefined : 'Preencha nome, e-mail e CPF válidos, o login, o modelo e a senha do apLIS.'}
                className="w-full px-3 py-2 text-sm font-medium rounded-xl border border-blue-500 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center"
              >
                {statusPrevia === 'loading' ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Lendo…
                  </>
                ) : (
                  'Conferir modelo'
                )}
              </button>
            </div>
          </div>

          <div aria-live="polite" className="space-y-2">
            {statusPrevia === 'erro' && problemas.length > 0 && (
              <div role="alert" className="px-3 py-2 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-700 dark:text-red-300">
                <ul className="list-disc pl-4 space-y-0.5">
                  {problemas.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            )}

            {previa && m && (
              <div className="px-3 py-2 bg-slate-50 dark:bg-gray-900/40 border border-slate-200 dark:border-gray-700 rounded-xl space-y-1.5">
                <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium text-slate-800 dark:text-gray-100">
                  <ShieldCheck className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                  <span>{m.nome}</span>
                  <span className="font-mono text-xs font-normal text-slate-500 dark:text-gray-400">{m.login}</span>
                </p>

                <div className="flex flex-wrap gap-1.5">
                  <span className={chipClass}>{plural(m.grupos.length, 'grupo', 'grupos')}</span>
                  <span className={chipClass}>{plural(m.qtdFuncionalidades, 'funcionalidade', 'funcionalidades')}</span>
                  <span className={chipClass}>{plural(m.setores.length, 'setor', 'setores')}</span>
                  {m.horarioRestrito && <span className={chipClass}>horário restrito</span>}
                </div>

                <details className="text-xs text-slate-600 dark:text-gray-300">
                  <summary className="cursor-pointer select-none text-slate-500 dark:text-gray-400">Detalhes</summary>
                  <ul className="mt-1 space-y-0.5">
                    <li><b>Grupos:</b> {nomes(m.grupos)}</li>
                    <li><b>Setores:</b> {nomes(m.setores)}</li>
                    <li>
                      Funcionalidades: as diretas do modelo mais as dos grupos. Assinar e liberar laudo, certificado e CRM ficam
                      desligados no cadastro novo.
                    </li>
                  </ul>
                </details>

                {previa.avisos.map((a) => (
                  <p key={a} className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-px" />
                    <span>{a}</span>
                  </p>
                ))}

                {m.qtdAtencao > 0 && (
                  <div className="px-2.5 py-2 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg space-y-1">
                    <label className="flex items-start gap-2 cursor-pointer text-xs text-amber-900 dark:text-amber-100">
                      <input
                        type="checkbox"
                        checked={confirmo}
                        disabled={travado}
                        onChange={(e) => onConfirmo(e.target.checked)}
                        className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                      />
                      <span>
                        Ciente: o usuário novo recebe <b>{plural(m.qtdAtencao, 'funcionalidade', 'funcionalidades')}</b> que gravam,
                        liberam ou assinam, ou mexem em acesso.
                      </span>
                    </label>
                    <details className="text-xs text-amber-800 dark:text-amber-200 pl-6">
                      <summary className="cursor-pointer select-none">Ver as chaves</summary>
                      <ul className="mt-1 max-h-24 overflow-y-auto font-mono space-y-0.5">
                        {m.chavesAtencao.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                    </details>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default NewUserAplisSection;
