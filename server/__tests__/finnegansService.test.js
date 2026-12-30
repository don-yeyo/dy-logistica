jest.mock('axios', () => ({
  get: jest.fn()
}));

jest.mock('../config/db', () => ({
  pool: { query: jest.fn() }
}));

const axios = require('axios');
const { pool } = require('../config/db');
const fg = require('../services/finnegansService');

describe('FinnegansService (DYPortalProductosAPI_V26_1)', () => {
  const savedEnv = { ...process.env };

  beforeEach(async () => {
    process.env.FG_AUTH = 'https://api.fg.test/oauth/token';
    process.env.FG_AUTH_CLIENTID = 'cid';
    process.env.FG_AUTH_CLIENTSECRET = 'csec';
    process.env.FG_PRODUCTOS = 'https://api.fg.test/reports/DYPortalProductosAPI_V26_1';
    process.env.FG_PRODUCTS_CACHE_HOURS = '24';
    process.env.FG_PRODUCTS_CACHE_MAX_CLIENTS = '2';
    process.env.FG_API_TIMEOUT_SECONDS = '5';
    process.env.FG_TOKEN_MINUTES_VAL = '30';
    process.env.FG_TOKEN_AUTO_RETRY = 'true';
    fg.clearProductsCache();
    await fg.invalidateToken();
    jest.clearAllMocks();
  });

  afterAll(() => {
    process.env = savedEnv;
  });

  test('hasFinnegansCredentials y mapFinnegansProductsToCatalog', () => {
    expect(fg.hasFinnegansCredentials()).toBe(true);
    const local = [
      { id_producto: 1, codigo: 'P1', nombre: 'Pan Lactal', codigomtx: '7791' },
      { id_producto: 2, codigo: 'P2', nombre: 'Focaccia', codigomtx: '' }
    ];
    const mapped = fg.mapFinnegansProductsToCatalog(
      [
        { CODIGO: 'P1', PRODUCTONOMBRE: 'Pan Lactal FG' },
        { CODIGO: 'P1', PRODUCTONOMBRE: 'Dup' },
        { CODIGO: 'P2', CODIGOMTX: '7792' },
        { CODIGO: 'NO_LOCAL', PRODUCTONOMBRE: 'Ignorar' },
        { NOMBRE: 'Sin codigo' }
      ],
      local
    );
    expect(mapped).toHaveLength(2);
    expect(mapped[0].codigo).toBe('P2');
    expect(mapped[0].codigomtx).toBe('7792');
    expect(mapped[1].codigo).toBe('P1');
  });

  test('getToken usa caché en memoria, caché en BD, OAuth HTTP y forceRefresh', async () => {
    // 1. Caché BD
    pool.query.mockResolvedValueOnce([[{ token_number: 'db-tok', request_time: new Date().toISOString() }]]);
    expect(await fg.getToken(false)).toBe('db-tok');

    // 2. Caché memoria (no llama a DB ni axios)
    expect(await fg.getToken(false)).toBe('db-tok');
    expect(pool.query).toHaveBeenCalledTimes(1);

    // 3. Force refresh -> invalida + OAuth string response + guarda en DB
    pool.query.mockResolvedValueOnce([{ affectedRows: 1 }]).mockResolvedValueOnce([{ affectedRows: 1 }]);
    axios.get.mockResolvedValueOnce({ data: 'new-tok' });
    expect(await fg.getToken(true)).toBe('new-tok');

    // 4. Sin credenciales -> retorna ''
    await fg.invalidateToken();
    process.env.FG_AUTH_CLIENTID = '';
    pool.query.mockResolvedValueOnce([[]]);
    expect(await fg.getToken(false)).toBe('');

    // 5. Respuesta objeto sin access_token -> throw
    process.env.FG_AUTH_CLIENTID = 'cid';
    pool.query.mockResolvedValueOnce([[]]);
    axios.get.mockResolvedValueOnce({ data: {} });
    await expect(fg.getToken(false)).rejects.toThrow(/token válido/);

    // 6. Error al leer/persistir BD no rompe OAuth
    pool.query.mockRejectedValueOnce(new Error('db read fail')).mockRejectedValueOnce(new Error('db write fail'));
    axios.get.mockResolvedValueOnce({ data: { access_token: 'obj-tok' } });
    expect(await fg.getToken(false)).toBe('obj-tok');
  });

  test('getProductsByClientCode cubre fallback sin creds, éxito, caché LRU, retry 401 y errores', async () => {
    const local = [{ id_producto: 1, codigo: 'P1', nombre: 'Pan', codigomtx: '7791' }];

    // Sin código
    expect((await fg.getProductsByClientCode('', local)).source).toBe('local_fallback');

    // Sin credenciales
    process.env.FG_AUTH_CLIENTID = '';
    expect((await fg.getProductsByClientCode('C1', local)).source).toBe('local_fallback');
    process.env.FG_AUTH_CLIENTID = 'cid';

    // Éxito + caché LRU (max 2)
    pool.query.mockResolvedValueOnce([[{ token_number: 'tok1', request_time: new Date().toISOString() }]]);
    axios.get.mockResolvedValueOnce({ data: [{ CODIGO: 'P1', PRODUCTONOMBRE: 'Pan' }] });
    const r1 = await fg.getProductsByClientCode('C1', local);
    expect(r1.source).toBe('finnegans');
    expect(r1.productos).toHaveLength(1);

    // Hit caché
    const r1c = await fg.getProductsByClientCode('C1', local);
    expect(r1c.source).toBe('finnegans_cache');

    // Evicción LRU con C2 y C3
    axios.get.mockResolvedValueOnce({ data: [{ CODIGO: 'P1' }] });
    await fg.getProductsByClientCode('C2', local);
    axios.get.mockResolvedValueOnce({ data: [{ CODIGO: 'P1' }] });
    await fg.getProductsByClientCode('C3', local);
    fg.clearProductsCache('C2');

    // Retry en 401 con nuevo token
    axios.get
      .mockRejectedValueOnce({ response: { status: 401 }, message: 'Unauthorized' })
      .mockResolvedValueOnce({ data: 'refreshed-tok' })
      .mockResolvedValueOnce({ data: [{ CODIGO: 'P1' }] });
    pool.query.mockResolvedValueOnce([{ affectedRows: 1 }]).mockResolvedValueOnce([{ affectedRows: 1 }]);
    const rRetry = await fg.getProductsByClientCode('C4', local);
    expect(rRetry.source).toBe('finnegans');

    // Respuesta vacía -> fallback
    axios.get.mockResolvedValueOnce({ data: [] });
    expect((await fg.getProductsByClientCode('C5', local)).source).toBe('local_fallback');

    // Sin coincidencia local -> fallback
    axios.get.mockResolvedValueOnce({ data: [{ CODIGO: 'UNKNOWN' }] });
    expect((await fg.getProductsByClientCode('C6', local)).source).toBe('local_fallback');

    // Error HTTP -> fallback
    axios.get.mockRejectedValueOnce({ response: { status: 500 }, message: 'Server error' });
    expect((await fg.getProductsByClientCode('C7', local)).source).toBe('local_fallback');

    // Caché expirado + FG_TOKEN_AUTO_RETRY=false + getToken retorna '' en retry + clearProductsCache sin arg
    process.env.FG_PRODUCTS_CACHE_HOURS = '0';
    process.env.FG_TOKEN_AUTO_RETRY = 'false';
    axios.get.mockRejectedValueOnce({ response: { status: 401 }, message: '401 no retry' });
    expect((await fg.getProductsByClientCode('C8', local)).source).toBe('local_fallback');

    process.env.FG_TOKEN_AUTO_RETRY = 'true';
    axios.get.mockResolvedValueOnce({ data: [{ codigo: 'P1', NOMBRE: 'Pan Nombre' }] });
    expect((await fg.getProductsByClientCode('C9', local)).source).toBe('finnegans');

    // Caché expirado via Date.now + mapFinnegansProductsToCatalog con default localProducts
    expect(fg.mapFinnegansProductsToCatalog([{ CODIGO: 'P1', DESCRIPCION: 'Desc' }])).toEqual([]);
    const origNow = Date.now;
    process.env.FG_PRODUCTS_CACHE_HOURS = '1';
    axios.get.mockResolvedValueOnce({ data: [{ CODIGO: 'P1' }] });
    await fg.getProductsByClientCode('C10', local);
    Date.now = () => origNow() + 2 * 3600 * 1000;
    axios.get.mockResolvedValueOnce({ data: [{ CODIGO: 'P1' }] });
    await fg.getProductsByClientCode('C10', local);
    Date.now = origNow;

    // Sin token al ejecutar fetchRawProductsFromFinnegans
    await fg.invalidateToken();
    pool.query.mockResolvedValueOnce([[]]);
    axios.get.mockResolvedValueOnce({ data: '' });
    expect((await fg.getProductsByClientCode('C11', local)).source).toBe('local_fallback');

    // Valores inválidos de env vars usan defaults
    process.env.FG_API_TIMEOUT_SECONDS = 'abc';
    process.env.FG_TOKEN_MINUTES_VAL = '0';
    process.env.FG_PRODUCTS_CACHE_HOURS = '-1';
    process.env.FG_PRODUCTS_CACHE_MAX_CLIENTS = '0';
    axios.get.mockResolvedValueOnce({ data: 't-def' }).mockResolvedValueOnce({ data: [{ CODIGO: 'P1' }] });
    pool.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([{ affectedRows: 1 }]);
    expect((await fg.getProductsByClientCode('C12', local)).source).toBe('finnegans');

    // Invalidate token con error DB
    pool.query.mockRejectedValueOnce(new Error('del err'));
    await fg.invalidateToken();
  });
});
