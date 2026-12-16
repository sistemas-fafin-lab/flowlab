// Dados do paciente digitados nos formulários de agendamento: validações e
// formatadores de telefone e data de nascimento. O CPF não está aqui: a
// validação e a máscara são as comuns do sistema (src/utils/cpf.ts).

// Só os dígitos de uma string (para CPF/telefone).
export const soDigitos = (s: string): string => s.replace(/\D/g, '');

// Dígitos do telefone sem o DDI +55, quando ele vem junto (12 ou 13 dígitos).
const digitosSemDdi = (tel: string): string => {
  const d = soDigitos(tel);
  return d.length === 12 || d.length === 13 ? d.replace(/^55/, '') : d;
};

// Telefone BR válido: 10 (fixo) ou 11 (celular) dígitos, tolerando DDI +55.
export const telefoneValido = (tel: string): boolean => {
  const d = digitosSemDdi(tel);
  return d.length === 10 || d.length === 11;
};

// Data de nascimento real (não inexistente/futura/anterior a 1900). 'YYYY-MM-DD'.
export const nascimentoValido = (s: string, agora: Date = new Date()): boolean => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(ano, mes - 1, dia);
  if (dt.getFullYear() !== ano || dt.getMonth() !== mes - 1 || dt.getDate() !== dia) return false;
  const hoje = new Date(agora);
  hoje.setHours(0, 0, 0, 0);
  return ano >= 1900 && dt <= hoje;
};

// Máscara progressiva de telefone: (00) 0000-0000 (fixo) ou (00) 00000-0000 (cel).
export const maskTelefone = (s: string): string => {
  const d = soDigitos(s).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};

// Formata telefone BR para (xx) x xxxx-xxxx (celular) ou (xx) xxxx-xxxx (fixo).
// Tolera entrada com +55, espaços ou pontuação; se não bater, devolve o original.
export const fmtTelefone = (tel: string): string => {
  const d = digitosSemDdi(tel);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d[2]} ${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return tel;
};

// Data de nascimento (YYYY-MM-DD) → dd/mm/aaaa. Sem new Date() de propósito:
// data pura não tem fuso e new Date('YYYY-MM-DD') recuaria um dia em fusos oeste.
export const fmtNasc = (d: string): string => {
  const p = d.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : d;
};
