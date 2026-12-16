import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gerarXmlAlvaro, injetarCredenciais, reconstruirXmlEnvio } from './xmlAol.js';
import { PipelineLog } from './log.js';

// S-14 (auditoria 2026-12-03): o XML enviado ao Álvaro vem de ac_apoio_fila, que o
// navegador grava. O servidor não pode mandar esse texto como está: ele lê os campos,
// confere a forma e monta o XML de novo; credenciais só entram na raiz e em <entidade>.

beforeEach(() => {
  vi.stubEnv('AOL_ENTIDADE', 'ENT1');
  vi.stubEnv('AOL_IDAGENTE', 'AGENTE9');
  vi.stubEnv('AOL_SENHA', 'segredo123');
  vi.stubEnv('AOL_CHAVE', 'CHAVE9');
});
afterEach(() => vi.unstubAllEnvs());

function xmlDoGerador(nome = 'Maria & Filhos "Teste"'): string {
  return gerarXmlAlvaro(
    null,
    {
      paciente: { nome, cpf: '52998224725', datanasc: '05/03/1980', sexo: 'F', email: 'm@x.com' },
      medico: { crm: '12345-DF', nome: 'Dr. João' },
      numero_requisicao: '0100024943007',
      data_solicitacao: '01/12/2026',
    },
    [
      { codigo_aol_sugerido: 'HEMO', cod_material: '543', desc_material: 'Sangue total' },
      { codigo_aol_sugerido: 'EAS', cod_material: '734', desc_material: 'Urina', urgente: true },
    ],
    {},
    new PipelineLog(),
  );
}

function ok(xml: string): string {
  const r = reconstruirXmlEnvio(xml);
  if ('erro' in r) throw new Error(`esperava XML válido, veio erro: ${r.erro}`);
  return r.xml;
}

function recusado(xml: string): string {
  const r = reconstruirXmlEnvio(xml);
  if (!('erro' in r)) throw new Error('esperava recusa, veio XML');
  return r.erro;
}

describe('reconstruirXmlEnvio', () => {
  it('aceita o XML do gerador e devolve os mesmos dados, com credenciais em placeholder', () => {
    const original = xmlDoGerador();
    const novo = ok(original);
    expect(novo).toContain('nome="Maria &amp; Filhos &quot;Teste&quot;"');
    expect(novo).toContain('codigolis="0100024943007"');
    expect(novo).toContain('<exame codigo="EAS" dadosadicionais="" urgente="true"/>');
    expect(novo).toContain('material="543"');
    expect(novo).toContain('senha="__ENV__"');
    expect(novo).toContain('chave="__ENV__"');
    expect(novo).not.toContain('segredo123');
    // O XML montado de novo passa de novo pela mesma conferência (só o datahora muda).
    const semHora = (x: string) => x.replace(/datahora="[^"]*"/, '');
    expect(semHora(ok(novo))).toBe(semHora(novo));
  });

  it('recusa um atributo a mais que levaria a senha para um campo devolvido na resposta', () => {
    const forjado = xmlDoGerador().replace('<medico ', '<medico senha="__ENV__" ');
    expect(recusado(forjado)).toMatch(/medico/);
  });

  it('recusa um elemento a mais', () => {
    const forjado = xmlDoGerador().replace('</pacientes>', '<paciente codigolis="X" datanasc="1990-01-01" nome="Outro" sexo="M" cpf="" email=""/></pacientes>');
    expect(recusado(forjado)).toMatch(/paciente/);
  });

  it('recusa DOCTYPE/entidades', () => {
    const forjado = '<!DOCTYPE solicitacoes [<!ENTITY x "y">]>' + xmlDoGerador().replace(/^<\?xml[^>]*\?>/, '');
    expect(recusado(forjado)).toMatch(/DOCTYPE/);
  });

  it('ignora entidade, agente e senha gravados no XML: usa os do servidor', () => {
    const forjado = xmlDoGerador()
      .replace('codigo="ENT1"', 'codigo="OUTRA"')
      .replace('idagente="AGENTE9"', 'idagente="OUTRO"');
    const novo = ok(forjado);
    expect(novo).toContain('codigo="ENT1"');
    expect(novo).toContain('idagente="AGENTE9"');
    expect(novo).not.toContain('OUTRA');
  });

  it('recusa solicitação que aponta para outro paciente', () => {
    const forjado = xmlDoGerador().replace('codigopaciente="0100024943007"', 'codigopaciente="999"');
    expect(recusado(forjado)).toMatch(/paciente/);
  });

  it('recusa sexo e datas fora do formato', () => {
    expect(recusado(xmlDoGerador().replace('sexo="F"', 'sexo="X"'))).toMatch(/sexo/);
    expect(recusado(xmlDoGerador().replace('datanasc="1980-03-05"', 'datanasc="ontem"'))).toMatch(/datanasc/);
  });

  it('recusa texto que não é XML', () => {
    expect(recusado('não é xml <a')).toBeTruthy();
  });
});

describe('injetarCredenciais', () => {
  it('só preenche a senha e o agente da raiz e a chave de <entidade>', () => {
    const xml = ok(xmlDoGerador());
    const final = injetarCredenciais(xml);
    expect(final.match(/segredo123/g)).toHaveLength(1);
    expect(final.match(/CHAVE9/g)).toHaveLength(1);
    expect(final).toMatch(/<solicitacoes [^>]*senha="segredo123"/);
    expect(final).toMatch(/<entidade chave="CHAVE9"/);
  });

  it('não preenche senha= nem chave= fora da raiz e de <entidade>', () => {
    const final = injetarCredenciais(
      '<solicitacoes senha="__ENV__"><entidade chave="__ENV__"><medico senha="__ENV__" chave="__ENV__"/></entidade></solicitacoes>',
    );
    expect(final).toContain('<medico senha="__ENV__" chave="__ENV__"/>');
  });
});
