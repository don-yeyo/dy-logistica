const {
  getTablePrefix,
  v2Name,
  getV2Tables,
  getRetornableProductIds,
  getCajonesTipos
} = require('../config/v2Schema');

describe('v2Schema config', () => {
  const prevPrefix = process.env.DB_TABLE_PREFIX;
  afterEach(() => {
    if (prevPrefix === undefined) delete process.env.DB_TABLE_PREFIX;
    else process.env.DB_TABLE_PREFIX = prevPrefix;
  });

  test('aplica prefijo por defecto v2_ y rechaza prefijos inválidos', () => {
    delete process.env.DB_TABLE_PREFIX;
    expect(getTablePrefix()).toBe('v2_');
    expect(v2Name('REMITOS_FIRMADOS')).toBe('v2_REMITOS_FIRMADOS');
    expect(getV2Tables().HOJA_RUTA_NOVEDADES).toBe('v2_HOJA_RUTA_NOVEDADES');

    process.env.DB_TABLE_PREFIX = 'qa_';
    expect(v2Name('REMITO_CAJONES')).toBe('qa_REMITO_CAJONES');

    process.env.DB_TABLE_PREFIX = 'bad-prefix;';
    expect(() => getTablePrefix()).toThrow(/DB_TABLE_PREFIX inválido/);
  });

  test('expone IDs de retornables y tipos', () => {
    expect(getRetornableProductIds()).toEqual({ CAJONES: 2026, PALLETS: 3871 });
    expect(getCajonesTipos()).toEqual({ ENTREGA: 1, DEVOLUCION: 2 });
  });
});
