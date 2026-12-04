import React, { useEffect, useState } from 'react';
import { CalendarDays, CheckCircle2, Loader2, XCircle } from 'lucide-react';
import Switch from '../../../../components/Switch';
import Select from '../../../../components/Select';
import { GlassCard, SectionHeader, StatusBadge } from '../ui';
import { useConfigGoogle, useEmailsLidos, usePessoas } from '../../hooks/useAgenteAdmin';
import { agenteAdmin, type ConfigGoogleEva, type EmailLido, type TesteGoogle, type TesteServicoGoogle } from '../../services/agenteAdmin';
import { explicarErroGoogle } from '../../domain/google';
import { formatarDiaMes } from '../../domain/datas';
import type { AvisoEva } from '../../hooks/useEvaHome';
import { BOTAO_SECUNDARIO, CAMPO, LINHA, ROTULO } from './estilos';

const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca');

const RESULTADO: Record<EmailLido['resultado'], { texto: string; tom: 'success' | 'info' | 'neutral' | 'danger' }> = {
  chamado: { texto: 'Chamado', tom: 'success' },
  comentario: { texto: 'Comentário', tom: 'info' },
  ignorado: { texto: 'Ignorado', tom: 'neutral' },
  erro: { texto: 'Erro', tom: 'danger' },
};

const LinhaTeste: React.FC<{ nome: string; t?: TesteServicoGoogle }> = ({ nome, t }) =>
  !t ? null : (
    <li className="flex items-start gap-1.5">
      {t.ok
        ? <CheckCircle2 className="w-3.5 h-3.5 mt-px flex-shrink-0 text-emerald-500" />
        : <XCircle className="w-3.5 h-3.5 mt-px flex-shrink-0 text-red-500" />}
      <span className="[overflow-wrap:anywhere]"><strong className="font-semibold text-slate-700 dark:text-slate-200">{nome}:</strong> {'erro' in t ? t.erro : t.detalhe}</span>
    </li>
  );

interface Props { avisar: (a: AvisoEva) => void }

/**
 * D51 a D55 (issue 37): o Google Workspace da EVA, pela conta fixa da TI. A conexão (conta de
 * serviço e delegação) fica na Vercel e no Admin do Google; aqui, o teste e o que ligar.
 */
const GoogleWorkspaceCard: React.FC<Props> = ({ avisar }) => {
  const config = useConfigGoogle();
  const emails = useEmailsLidos();
  const pessoas = usePessoas();
  const [titulo, setTitulo] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [testando, setTestando] = useState(false);
  const [teste, setTeste] = useState<TesteGoogle | null>(null);
  const c = config.dados;

  useEffect(() => {
    if (c) setTitulo(c.reuniao_agenda_titulo ?? '');
  }, [c]);

  const salvar = async (mudanca: Parameters<typeof agenteAdmin.salvarConfigGoogle>[0], ok: string) => {
    setSalvando(true);
    try {
      await agenteAdmin.salvarConfigGoogle(mudanca);
      avisar({ id: Date.now(), texto: ok, tom: 'sucesso' });
      await config.recarregar();
    } catch (e) {
      avisar({ id: Date.now(), texto: e instanceof Error ? e.message : 'Não consegui salvar.', tom: 'erro' });
    } finally {
      setSalvando(false);
    }
  };

  const testar = async () => {
    setTestando(true);
    try {
      setTeste(await agenteAdmin.testarGoogle());
      await config.recarregar();
    } catch (e) {
      avisar({ id: Date.now(), texto: e instanceof Error ? e.message : 'Não consegui testar o Google.', tom: 'erro' });
    } finally {
      setTestando(false);
    }
  };

  const chaves: { campo: keyof Pick<ConfigGoogleEva, 'google_agenda_ativa' | 'google_notas_ativa' | 'google_gmail_ativo'>; titulo: string; texto: string }[] = [
    {
      campo: 'google_agenda_ativa',
      titulo: 'Agenda',
      texto: 'A pauta sai 1 h antes da hora real da reunião da equipe na agenda da TI, e o "fora do escritório" de cada membro vira ausência (precisa do e-mail do Google na aba Membros).',
    },
    {
      campo: 'google_notas_ativa',
      titulo: 'Anotações do Meet',
      texto: 'As anotações do Gemini das reuniões na agenda da TI viram reuniões, analisadas como as do Granola: sugestões para o Kanban e o resumo no grupo.',
    },
    {
      campo: 'google_gmail_ativo',
      titulo: 'E-mails viram chamados',
      texto: 'Cada e-mail novo para a conta da TI vira chamado, com a triagem da EVA e uma resposta automática com o código. Resposta no mesmo assunto vira comentário.',
    },
  ];

  const opcoesPessoas = [
    { value: '', label: 'Ninguém (o e-mail fica de fora)' },
    ...pessoas.lista.map((p) => ({ value: p.id, label: p.name, description: p.department || undefined })),
  ];

  return (
    <GlassCard className="gap-4">
      <SectionHeader icon={CalendarDays} tone="from-sky-500 to-blue-600 shadow-sky-500/25" title="Google Workspace" subtitle="Agenda, anotações do Meet e Gmail da conta da TI" />

      {config.carregando && !c ? (
        <p className="text-sm text-slate-400">Carregando…</p>
      ) : !c ? (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          Falta aplicar a migration 20261201162300_eva_google_workspace.sql no banco para ligar o Google.
        </p>
      ) : (
        <>
          <div className={`${LINHA} flex flex-col gap-2`}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">Conexão</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">Última conversa sem erro: {quando(c.google_verificado_em)}</p>
              </div>
              {c.google_ultimo_erro ? <StatusBadge tone="danger">Com erro</StatusBadge>
                : c.google_verificado_em ? <StatusBadge tone="success">Conectado</StatusBadge>
                  : <StatusBadge tone="neutral">Não testado</StatusBadge>}
            </div>
            {c.google_ultimo_erro && (
              <p className="text-[11px] text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">{explicarErroGoogle(c.google_ultimo_erro)}</p>
            )}
            {teste && !teste.configurado && (
              <p className="text-[11px] text-amber-700 dark:text-amber-400 [overflow-wrap:anywhere]">
                Falta na Vercel: {(teste.faltando ?? []).join(', ')}. O passo a passo está na issue 37.
              </p>
            )}
            {teste?.configurado && (
              <ul className="flex flex-col gap-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                <li>Conta da TI: <strong className="font-semibold text-slate-700 dark:text-slate-200">{teste.conta}</strong></li>
                <LinhaTeste nome="Agenda" t={teste.agenda} />
                <LinhaTeste nome="Drive" t={teste.drive} />
                <LinhaTeste nome="Gmail" t={teste.gmail} />
                {c.reuniao_agenda_titulo && teste.agenda?.ok && (
                  <li>
                    {teste.reuniao
                      ? <>Próxima reunião da equipe: {teste.reuniao.titulo}, {formatarDiaMes(teste.reuniao.dia)} às {teste.reuniao.hora}.</>
                      : <>Nenhum evento com "{c.reuniao_agenda_titulo}" no título nos próximos 7 dias.</>}
                  </li>
                )}
              </ul>
            )}
            <div>
              <button type="button" className={BOTAO_SECUNDARIO} disabled={testando} onClick={() => void testar()}>
                {testando && <Loader2 className="w-4 h-4 animate-spin" />} Testar conexão
              </button>
            </div>
          </div>

          {chaves.map((t) => (
            <label key={t.campo} className={`${LINHA} flex items-center justify-between gap-3 cursor-pointer`}>
              <span>
                <span className="block text-[13px] font-semibold text-slate-800 dark:text-slate-100">{t.titulo}</span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">{t.texto}</span>
              </span>
              <Switch
                checked={!!c[t.campo]}
                disabled={salvando}
                onChange={(v) => void salvar(
                  // O Gmail lê só o que chegar depois de ligado: a caixa antiga não vira chamado.
                  t.campo === 'google_gmail_ativo' && v ? { google_gmail_ativo: true, gmail_desde: new Date().toISOString() } : { [t.campo]: v },
                  `${t.titulo}: ${v ? 'ligado' : 'desligado'}.`,
                )}
              />
            </label>
          ))}

          <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))]">
            <div>
              <label className={ROTULO} htmlFor="eva-reuniao-agenda">Nome da reunião da equipe na agenda</label>
              <input id="eva-reuniao-agenda" className={CAMPO} value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Reunião da TI" maxLength={120} />
              <div className="mt-2">
                <button
                  type="button"
                  className={BOTAO_SECUNDARIO}
                  disabled={salvando || titulo.trim() === (c.reuniao_agenda_titulo ?? '')}
                  onClick={() => void salvar({ reuniao_agenda_titulo: titulo.trim() || null }, 'Nome da reunião salvo.')}
                >
                  Salvar nome
                </button>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">Parte do título basta. Vazio, a pauta segue o dia e a hora do cartão Reuniões.</p>
            </div>
            <div>
              <label className={ROTULO} htmlFor="eva-gmail-padrao">E-mail de quem não tem conta no FlowLab fica no nome de</label>
              <Select
                id="eva-gmail-padrao"
                value={c.gmail_solicitante_padrao ?? ''}
                onChange={(v) => void salvar({ gmail_solicitante_padrao: v || null }, 'Solicitante padrão salvo.')}
                options={opcoesPessoas}
                controlClass={CAMPO}
                disabled={salvando}
              />
              <p className="mt-1 text-[11px] text-slate-400">Vale para o domínio da conta da TI. O nome e o e-mail de quem escreveu vão na descrição do chamado.</p>
            </div>
          </div>

          {(c.google_gmail_ativo || (emails.dados?.length ?? 0) > 0) && (
            <div className={`${LINHA} flex flex-col gap-1.5`}>
              <p className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">Últimos e-mails lidos</p>
              {emails.dados === null && !emails.carregando && <p className="text-xs text-slate-400">Sem a tabela de e-mails ainda.</p>}
              {emails.dados?.length === 0 && <p className="text-xs text-slate-400">Nenhum e-mail lido ainda.</p>}
              <ul className="flex flex-col gap-1">
                {(emails.dados ?? []).map((e) => (
                  <li key={e.gmail_id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <StatusBadge tone={RESULTADO[e.resultado].tom}>{RESULTADO[e.resultado].texto}{e.chamado ? ` ${e.chamado.codigo}` : ''}</StatusBadge>
                    <span className="font-medium text-slate-700 dark:text-slate-200 [overflow-wrap:anywhere]">{e.assunto || '(sem assunto)'}</span>
                    <span className="[overflow-wrap:anywhere]">{e.remetente ?? '—'} · {quando(e.created_at)}</span>
                    {e.motivo && <span className="basis-full [overflow-wrap:anywhere]">{e.motivo}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </GlassCard>
  );
};

export default GoogleWorkspaceCard;
