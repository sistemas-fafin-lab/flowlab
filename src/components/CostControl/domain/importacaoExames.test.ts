import { describe, expect, it } from 'vitest';
import type { Exam } from '../../../hooks/useCostControl';
import { planejarImportacaoExames, type LinhaBrutaExame } from './importacaoExames';

const exame = (over: Partial<Exam> = {}): Exam => ({
  id: 'e1',
  code: 'HMG-001',
  tuss: '40304361',
  name: 'Hemograma Completo',
  location: 'Hematologia',
  direct: 5.4,
  indirect: 3.2,
  indirectItems: [],
  aplisIdExameTipo: null,
  aplisIdTeste: null,
  usoInterno: false,
  ...over,
});

const linha = (over: Partial<LinhaBrutaExame> = {}): LinhaBrutaExame => ({
  codigo: 'HMG-001',
  tuss: '40304361',
  nome: 'Hemograma Completo',
  local: 'Hematologia',
  custoDireto: 5.4,
  custoIndireto: 3.2,
  ...over,
});

describe('planejarImportacaoExames', () => {
  it('linha sem exame igual no sistema vira exame novo', () => {
    const plano = planejarImportacaoExames([linha()], []);
    expect(plano.novos).toEqual([
      {
        row: 2,
        data: {
          code: 'HMG-001',
          tuss: '40304361',
          name: 'Hemograma Completo',
          location: 'Hematologia',
          direct: 5.4,
          indirect: 3.2,
          indirectItems: [],
          aplisIdExameTipo: null,
          aplisIdTeste: null,
          usoInterno: false,
        },
      },
    ]);
    expect(plano.atualizados).toEqual([]);
  });

  it('mesmo código e mesmo TUSS atualiza o exame existente só no que mudou', () => {
    const plano = planejarImportacaoExames(
      [linha({ nome: 'Hemograma', custoDireto: '6,10' })],
      [exame({ id: 'abc' })]
    );
    expect(plano.novos).toEqual([]);
    expect(plano.atualizados).toEqual([
      { row: 2, id: 'abc', mudancas: { name: 'Hemograma', direct: 6.1 } },
    ]);
  });

  it('linha idêntica ao exame do sistema conta como sem mudança e não é gravada', () => {
    const plano = planejarImportacaoExames([linha()], [exame({ id: 'abc' })]);
    expect(plano.atualizados).toEqual([]);
    expect(plano.novos).toEqual([]);
    expect(plano.semMudanca).toEqual([{ row: 2, id: 'abc' }]);
  });

  it('célula vazia mantém o valor atual do exame existente; 0 explícito zera', () => {
    const plano = planejarImportacaoExames(
      [linha({ nome: '', local: '  ', custoDireto: '', custoIndireto: '0' })],
      [exame({ id: 'abc' })]
    );
    expect(plano.atualizados).toEqual([{ row: 2, id: 'abc', mudancas: { indirect: 0 } }]);
  });

  it('exame novo sem nome é ignorado com motivo', () => {
    const plano = planejarImportacaoExames([linha({ nome: '' })], []);
    expect(plano.novos).toEqual([]);
    expect(plano.ignorados).toEqual([{ row: 2, motivo: 'Nome do exame vazio' }]);
  });

  it('código + TUSS que já está duplicado no sistema é ignorado sem tocar em nenhum', () => {
    const plano = planejarImportacaoExames(
      [linha({ nome: 'Outro nome' })],
      [exame({ id: 'a' }), exame({ id: 'b' })]
    );
    expect(plano.atualizados).toEqual([]);
    expect(plano.novos).toEqual([]);
    expect(plano.ignorados).toEqual([
      { row: 2, motivo: 'Há 2 exames no sistema com código HMG-001 e TUSS 40304361' },
    ]);
  });

  it('código + TUSS repetido no arquivo: vale a primeira linha, as seguintes são ignoradas', () => {
    const plano = planejarImportacaoExames(
      [linha({ nome: 'Primeira' }), linha({ codigo: ' hmg-001 ', nome: 'Segunda' })],
      []
    );
    expect(plano.novos.map(n => n.data.name)).toEqual(['Primeira']);
    expect(plano.ignorados).toEqual([
      { row: 3, motivo: 'Código e TUSS repetidos no arquivo (primeira ocorrência na linha 2)' },
    ]);
  });

  it('espaço sobrando no nome/local já salvos não conta como mudança', () => {
    const plano = planejarImportacaoExames(
      [linha()],
      [exame({ id: 'abc', name: ' Hemograma Completo ', location: 'Hematologia  ' })]
    );
    expect(plano.semMudanca).toEqual([{ row: 2, id: 'abc' }]);
  });

  it('custo com texto que não é número ignora a linha em vez de zerar', () => {
    const plano = planejarImportacaoExames(
      [linha({ custoDireto: 'n/d' }), linha({ codigo: 'OUTRO', custoIndireto: 'abc' })],
      [exame({ id: 'abc' })]
    );
    expect(plano.atualizados).toEqual([]);
    expect(plano.novos).toEqual([]);
    expect(plano.ignorados).toEqual([
      { row: 2, motivo: 'CUSTO DIRETO inválido: "n/d"' },
      { row: 3, motivo: 'CUSTO INDIRETO inválido: "abc"' },
    ]);
  });

  it('casa com o sistema ignorando maiúsculas e espaços no código', () => {
    const plano = planejarImportacaoExames(
      [linha({ codigo: ' hmg-001 ', tuss: ' 40304361 ' })],
      [exame({ id: 'abc' })]
    );
    expect(plano.semMudanca).toEqual([{ row: 2, id: 'abc' }]);
  });

  it('sem código ou sem TUSS a linha sempre cria exame novo, mesmo havendo igual vazio no sistema', () => {
    const plano = planejarImportacaoExames(
      [linha({ codigo: '' }), linha({ codigo: '' })],
      [exame({ code: '' })]
    );
    expect(plano.novos).toHaveLength(2);
    expect(plano.ignorados).toEqual([]);
  });
});
