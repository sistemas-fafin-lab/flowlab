import { describe, expect, it } from 'vitest';
import type { ProductStock, StockLocation } from '../../../types';
import { destinoDaRetirada, locaisDoAlmoxarifado } from './retirada';

const local = (l: Partial<StockLocation> & { id: string }): StockLocation => ({
  nome: l.id,
  isPrincipal: false,
  rastreavel: true,
  controlaConsumo: false,
  ativo: true,
  ...l,
});

const estoque = local({ id: 'estoque', department: 'Estoque', isPrincipal: true });
const deposito = local({ id: 'deposito', department: 'Estoque' });
const biologia = local({ id: 'bio', department: 'Biologia Molecular', controlaConsumo: true });
const copa = local({ id: 'copa', department: 'Copa', controlaConsumo: true, rastreavel: false });
const locais = [estoque, deposito, biologia, copa];

const saldo = (locationId: string, quantity: number): ProductStock => ({ productId: 'p1', locationId, quantity });

describe('locaisDoAlmoxarifado', () => {
  it('são os locais do departamento Estoque e o principal', () => {
    const principalForaDoEstoque = local({ id: 'principal', department: 'Outro', isPrincipal: true });
    expect(locaisDoAlmoxarifado([deposito, biologia, principalForaDoEstoque])).toEqual(['deposito', 'principal']);
  });
});

describe('destinoDaRetirada', () => {
  it('setor que controla o consumo recebe por transferência, do local do almoxarifado com mais saldo', () => {
    expect(destinoDaRetirada('Biologia Molecular', locais, [saldo('estoque', 3), saldo('deposito', 8)]))
      .toEqual({ tipo: 'transfer', origem: 'deposito', destino: 'bio' });
  });

  it('acha o local do setor também quando o departamento vem como código', () => {
    expect(destinoDaRetirada('BIOLOGIA_MOLECULAR', locais, [saldo('estoque', 3)]))
      .toEqual({ tipo: 'transfer', origem: 'estoque', destino: 'bio' });
  });

  it('setor sem local que controla o consumo tem baixa direta', () => {
    expect(destinoDaRetirada('Faturamento', locais, [saldo('estoque', 3)])).toEqual({ tipo: 'out', origem: 'estoque' });
  });

  it('local que não guarda saldo (Copa) não recebe transferência: baixa direta', () => {
    expect(destinoDaRetirada('Copa', locais, [saldo('estoque', 3)])).toEqual({ tipo: 'out', origem: 'estoque' });
  });

  it('a origem nunca é um local setorial, mesmo com mais saldo', () => {
    expect(destinoDaRetirada('Faturamento', locais, [saldo('bio', 50), saldo('deposito', 2)]))
      .toEqual({ tipo: 'out', origem: 'deposito' });
  });

  it('sem saldo no almoxarifado, a origem é o local principal', () => {
    expect(destinoDaRetirada('Faturamento', locais, [saldo('deposito', 0)])).toEqual({ tipo: 'out', origem: 'estoque' });
  });

  it('o próprio almoxarifado pedindo não transfere para si mesmo', () => {
    const estoqueQueControla = local({ id: 'estoque', department: 'Estoque', isPrincipal: true, controlaConsumo: true });
    expect(destinoDaRetirada('Estoque', [estoqueQueControla], [saldo('estoque', 5)]))
      .toEqual({ tipo: 'out', origem: 'estoque' });
  });
});
