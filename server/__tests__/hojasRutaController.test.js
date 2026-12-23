jest.mock('../config/db', () => ({
  pool: { query: jest.fn() },
  withAuditConnection: jest.fn()
}));

const request = require('supertest');
const { pool, withAuditConnection } = require('../config/db');
const app = require('../app');

const CHOFER = {
  id: 10,
  email: 'chofer@donyeyo.com.ar',
  nombre: 'Chofer Test',
  rol: 'chofer',
  organizacion_id: 123,
  activo: 1
};

const CHOFER_NO_ORG = {
  id: 11,
  email: 'sinorg@donyeyo.com.ar',
  nombre: 'Chofer Sin Org',
  rol: 'chofer',
  organizacion_id: null,
  activo: 1
};

const HR_HEADER = {
  Transaccionid: 2140486,
  Hoja_de_ruta: '25952',
  Fecha: '2026-12-22',
  Chofer: 'Chofer Test',
  EMail: 'chofer@donyeyo.com.ar'
};

describe('HojasRutaController V2.0', () => {
  test('GET /api/hojas-ruta lista hojas con org y con fallback sin org', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]]);

    const res = await request(app)
      .get('/api/hojas-ruta?limit=10')
      .set('x-user-email', CHOFER.email);
    expect(res.status).toBe(200);
    expect(res.body.hojas_ruta).toHaveLength(1);

    const prevFallback = process.env.ALLOW_UNASSIGNED_HR_FALLBACK;
    process.env.ALLOW_UNASSIGNED_HR_FALLBACK = 'true';
    pool.query
      .mockResolvedValueOnce([[CHOFER_NO_ORG]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[HR_HEADER]]);

    const fbRes = await request(app)
      .get('/api/hojas-ruta')
      .set('x-user-email', CHOFER_NO_ORG.email);
    expect(fbRes.status).toBe(200);
    expect(fbRes.body.fallback_sin_email).toBe(true);
    process.env.ALLOW_UNASSIGNED_HR_FALLBACK = prevFallback || 'false';

    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockRejectedValueOnce(new Error('DB err'));
    const errRes = await request(app)
      .get('/api/hojas-ruta')
      .set('x-user-email', CHOFER.email);
    expect(errRes.status).toBe(500);
  });

  test('GET /api/hojas-ruta/:id/lugares retorna contadores V2.0 y maneja 404/500', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([
        [
          {
            lugar: 'CAPILLA 123',
            total_clientes: 2,
            clientes_preview: 'A · B',
            total_remitos: 3,
            total_novedades: 1,
            total_retornables: 2,
            total_firmas: 1
          }
        ]
      ]);

    const res = await request(app)
      .get('/api/hojas-ruta/2140486/lugares')
      .set('x-user-email', CHOFER.email);
    expect(res.status).toBe(200);
    expect(res.body.lugares[0].total_novedades).toBe(1);
    expect(res.body.lugares[0].total_firmas).toBe(1);

    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[]]);
    const nf = await request(app)
      .get('/api/hojas-ruta/99999/lugares')
      .set('x-user-email', CHOFER.email);
    expect(nf.status).toBe(404);

    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockRejectedValueOnce(new Error('boom'));
    const err = await request(app)
      .get('/api/hojas-ruta/2140486/lugares')
      .set('x-user-email', CHOFER.email);
    expect(err.status).toBe(500);
  });

  test('GET /api/hojas-ruta/:id/novedades retorna clientes, novedades, items y catálogos', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[{ Id_etapa: '2140486-1', Lugar_de_Entrega: 'CAPILLA', Id_cliente: 50, Codigo_Cliente: 'C50', Cliente: 'CLI 50' }]])
      .mockResolvedValueOnce([[{ NovedadId: 1, Id_cliente: 99, Codigo_Cliente: 'C99', Cliente: 'EXTERNO', Lugar_de_Entrega: 'CAPILLA', Productoid: 10, Cantidad: 2, codigo_motivo_dif: 4, Tipo: 'DEVOLUCION_ANTERIOR' }]])
      .mockResolvedValueOnce([[{ Operacionitemid_remito: 777, Id_etapa: '2140486-1', Lugar_de_Entrega: 'CAPILLA', Id_transaccion_remito: 500, Numeroremito: 'R-500', Id_cliente: 50, Productoid: 10, Cantidad: 5 }]])
      .mockResolvedValueOnce([[{ id_producto: 10, codigo: 'P10', nombre: 'Salame', codigomtx: '7791' }]])
      .mockResolvedValueOnce([[{ id_cliente: 50, codigo: 'C50', nombre: 'CLI 50' }]])
      .mockResolvedValueOnce([[{ codigo: 4, descripcion: 'ROTO', tipo_novedad: 'ENTREGA o DEVOLUCION' }]]);

    const res = await request(app)
      .get('/api/hojas-ruta/2140486/novedades?lugar=CAPILLA')
      .set('x-user-email', CHOFER.email);
    expect(res.status).toBe(200);
    expect(res.body.clientes_etapa).toHaveLength(2);
    expect(res.body.novedades).toHaveLength(1);
    expect(res.body.catalogos.motivos[0].tipo_novedad).toBe('ENTREGA o DEVOLUCION');
    const motivosSql = pool.query.mock.calls[pool.query.mock.calls.length - 1][0];
    expect(motivosSql).toContain("<> 'NO APLICA'");

    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[]]);
    const nf = await request(app)
      .get('/api/hojas-ruta/2140486/novedades')
      .set('x-user-email', CHOFER.email);
    expect(nf.status).toBe(404);
  });

  test('POST /api/hojas-ruta/:id/novedades valida reglas condicionales, autocompleta 1 remito y exige elegir entre múltiples', async () => {
    const setupCommon = () => {
      pool.query
        .mockResolvedValueOnce([[CHOFER]])
        .mockResolvedValueOnce([[HR_HEADER]])
        .mockResolvedValueOnce([
          [
            { codigo: 2, descripcion: 'FALTANTE', tipo_novedad: 'ENTREGA' },
            { codigo: 11, descripcion: 'DEV LIBRE', tipo_novedad: 'DEVOLUCION' },
            { codigo: 4, descripcion: 'ROTO', tipo_novedad: 'ENTREGA o DEVOLUCION' },
            { codigo: 12, descripcion: 'DESCUENTO FINANCIERO', tipo_novedad: 'NO APLICA' }
          ]
        ])
        .mockResolvedValueOnce([
          [
            { Operacionitemid_remito: 701, Id_etapa: 'E1', Id_transaccion_remito: 501, Numeroremito: 'R-501', Id_cliente: 50, Productoid: 10 },
            { Operacionitemid_remito: 702, Id_etapa: 'E1', Id_transaccion_remito: 502, Numeroremito: 'R-502', Id_cliente: 50, Productoid: 20 },
            { Operacionitemid_remito: 703, Id_etapa: 'E1', Id_transaccion_remito: 503, Numeroremito: 'R-503', Id_cliente: 50, Productoid: 20 }
          ]
        ])
        .mockResolvedValueOnce([[{ Id_etapa: 'E1', Lugar_de_Entrega: 'CAPILLA' }]]);
    };

    // Validación producto inválido
    setupCommon();
    const badProd = await request(app)
      .post('/api/hojas-ruta/2140486/novedades')
      .set('x-user-email', CHOFER.email)
      .send({ novedades: [{ Productoid: 0, Cantidad: 1, codigo_motivo_dif: 2 }], deleted_ids: [] });
    expect(badProd.status).toBe(400);

    // Validación cantidad <= 0
    setupCommon();
    const badQty = await request(app)
      .post('/api/hojas-ruta/2140486/novedades')
      .set('x-user-email', CHOFER.email)
      .send({ novedades: [{ Productoid: 10, Cantidad: 0, codigo_motivo_dif: 2 }], deleted_ids: [] });
    expect(badQty.status).toBe(400);

    // Validación ENTREGA o DEVOLUCION sin Tipo
    setupCommon();
    const badTipo = await request(app)
      .post('/api/hojas-ruta/2140486/novedades')
      .set('x-user-email', CHOFER.email)
      .send({ novedades: [{ Productoid: 10, Cantidad: 1, codigo_motivo_dif: 4, Id_cliente: 50 }], deleted_ids: [] });
    expect(badTipo.status).toBe(400);

    // Motivo clasificado como NO APLICA -> 400
    setupCommon();
    const noAplicaRes = await request(app)
      .post('/api/hojas-ruta/2140486/novedades')
      .set('x-user-email', CHOFER.email)
      .send({ novedades: [{ Productoid: 10, Cantidad: 1, codigo_motivo_dif: 12, Id_cliente: 50 }], deleted_ids: [] });
    expect(noAplicaRes.status).toBe(400);
    expect(noAplicaRes.body.error).toContain('NO APLICA');

    // Múltiples remitos sin elegir -> 400
    setupCommon();
    const multiRem = await request(app)
      .post('/api/hojas-ruta/2140486/novedades')
      .set('x-user-email', CHOFER.email)
      .send({ novedades: [{ Productoid: 20, Cantidad: 1, codigo_motivo_dif: 2, Id_cliente: 50 }], deleted_ids: [] });
    expect(multiRem.status).toBe(400);

    // Caso feliz: insert (auto 1 remito), update (DEVOLUCION_ANTERIOR), insert (DEVOLUCION) y delete
    setupCommon();
    const conn = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn().mockResolvedValue([{ affectedRows: 1, insertId: 99 }])
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(conn));
    // Refreshed queryNovedadesData (4 queries)
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ NovedadId: 99, Productoid: 10, Cantidad: 1 }]])
      .mockResolvedValueOnce([[]]);

    const okRes = await request(app)
      .post('/api/hojas-ruta/2140486/novedades')
      .set('x-user-email', CHOFER.email)
      .send({
        lugar: 'CAPILLA',
        deleted_ids: [55],
        novedades: [
          { Productoid: 10, Cantidad: 1, codigo_motivo_dif: 2, Id_cliente: 50 },
          { NovedadId: 12, Productoid: 10, Cantidad: 2, codigo_motivo_dif: 4, Tipo: 'DEVOLUCION_ANTERIOR', Id_cliente: 50 },
          { Productoid: 10, Cantidad: 3, codigo_motivo_dif: 11, Id_cliente: 99 }
        ]
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.resumen).toEqual({ insertadas: 2, actualizadas: 1, eliminadas: 1 });
    expect(conn.commit).toHaveBeenCalled();
  });

  test('GET y POST /api/hojas-ruta/:id/retornables manejan cajones (2026) y pallets (3871) en 2 cabeceras', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Id_etapa: 'E1', Lugar_de_Entrega: 'CAPILLA', id_cliente: 50, Cliente: 'CLI 50' }]])
      .mockResolvedValueOnce([
        [
          { id_remito_cajones: 1, id_etapa: 'E1', lugar_entrega: 'CAPILLA', id_cliente: 50, cliente_nombre: 'CLI 50', tipo: 1, id_remito_cajones_item: 10, Productoid: 2026, cantidad_check_chofer: 5 },
          { id_remito_cajones: 1, id_etapa: 'E1', lugar_entrega: 'CAPILLA', id_cliente: 50, cliente_nombre: 'CLI 50', tipo: 1, id_remito_cajones_item: 11, Productoid: 3871, cantidad_check_chofer: 2 },
          { id_remito_cajones: 2, id_etapa: 'E1', lugar_entrega: 'CAPILLA', id_cliente: 50, cliente_nombre: 'CLI 50', tipo: 2, id_remito_cajones_item: 12, Productoid: 2026, cantidad_check_chofer: 3 },
          { id_remito_cajones: 2, id_etapa: 'E1', lugar_entrega: 'CAPILLA', id_cliente: 50, cliente_nombre: 'CLI 50', tipo: 2, id_remito_cajones_item: 13, Productoid: 3871, cantidad_check_chofer: 1 }
        ]
      ]);

    const getRes = await request(app)
      .get('/api/hojas-ruta/2140486/retornables?lugar=CAPILLA')
      .set('x-user-email', CHOFER.email);
    expect(getRes.status).toBe(200);
    expect(getRes.body.items[0].cajones_entregados).toBe(5);
    expect(getRes.body.items[0].pallets_entregados).toBe(2);
    expect(getRes.body.items[0].diferencia_cajones).toBe(2);
    expect(getRes.body.items[0].diferencia_pallets).toBe(1);

    // Validación cantidades negativas -> 400
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]]);
    const badQty = await request(app)
      .post('/api/hojas-ruta/2140486/retornables')
      .set('x-user-email', CHOFER.email)
      .send({ items: [{ Id_etapa: 'E1', cajones_entregados: -1 }] });
    expect(badQty.status).toBe(400);

    // Validación falta Id_etapa -> 400
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]]);
    const badEtapa = await request(app)
      .post('/api/hojas-ruta/2140486/retornables')
      .set('x-user-email', CHOFER.email)
      .send({ items: [{ cajones_entregados: 1 }] });
    expect(badEtapa.status).toBe(400);

    // POST insert/update en 2 cabeceras Entrega/Devolución
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]]);
    const conn = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn(async (sql) => {
        if (sql.includes('SELECT id_remito_cajones')) return [[]];
        if (sql.includes('SELECT id_remito_cajones_item')) return [[]];
        return [{ insertId: 44, affectedRows: 1 }];
      })
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(conn));
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);

    const postRes = await request(app)
      .post('/api/hojas-ruta/2140486/retornables')
      .set('x-user-email', CHOFER.email)
      .send({
        lugar: 'CAPILLA',
        items: [
          {
            Id_etapa: 'E1',
            id_cliente: 50,
            Cliente: 'CLI 50',
            cajones_entregados: 4,
            pallets_entregados: 1,
            cajones_devueltos: 2,
            pallets_devueltos: 0,
            id_item_cajones_devolucion: 12
          }
        ]
      });
    expect(postRes.status).toBe(200);
    expect(conn.commit).toHaveBeenCalled();

    // Error 500 en guardarNovedades y guardarRetornables y getNovedades y getRetornables
    pool.query.mockResolvedValueOnce([[CHOFER]]).mockRejectedValueOnce(new Error('err'));
    expect((await request(app).get('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email)).status).toBe(500);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]).mockRejectedValueOnce(new Error('err'));
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({ novedades: [], deleted_ids: [] })).status).toBe(500);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({ novedades: 'bad' })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({ novedades: [], deleted_ids: [] })).status).toBe(404);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]).mockResolvedValueOnce([[{ codigo: 2, descripcion: 'F', tipo_novedad: 'ENTREGA' }]]).mockResolvedValueOnce([[]]).mockResolvedValueOnce([[{ Id_etapa: 'E1', Lugar_de_Entrega: 'L' }]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({ novedades: [{ Productoid: 1, Cantidad: 1, codigo_motivo_dif: 999 }], deleted_ids: [] })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]).mockResolvedValueOnce([[{ codigo: 2, descripcion: 'F', tipo_novedad: 'ENTREGA' }]]).mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({ novedades: [{ Productoid: 1, Cantidad: 1, codigo_motivo_dif: 2 }], deleted_ids: [] })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta/999/retornables').set('x-user-email', CHOFER.email)).status).toBe(404);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]).mockRejectedValueOnce(new Error('ret fail'));
    expect((await request(app).get('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER.email)).status).toBe(500);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/999/retornables').set('x-user-email', CHOFER.email).send({ items: [] })).status).toBe(404);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER.email).send({ items: [] })).status).toBe(400);

    // findHojaRutaHeader sin org y rollback en guardarRetornables
    pool.query
      .mockResolvedValueOnce([[CHOFER_NO_ORG]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER_NO_ORG.email)).status).toBe(200);

    // Fallback sin org en findHojaRutaHeader
    const prevFb = process.env.ALLOW_UNASSIGNED_HR_FALLBACK;
    process.env.ALLOW_UNASSIGNED_HR_FALLBACK = 'true';
    pool.query
      .mockResolvedValueOnce([[CHOFER_NO_ORG]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER_NO_ORG.email)).status).toBe(200);
    process.env.ALLOW_UNASSIGNED_HR_FALLBACK = prevFb || 'false';

    // Invalid transaccionId (0)
    pool.query.mockResolvedValueOnce([[CHOFER]]);
    expect((await request(app).get('/api/hojas-ruta/0/retornables').set('x-user-email', CHOFER.email)).status).toBe(404);

    // Ramas de cobertura: guardarNovedades con Operacionitemid_remito explícito, DEVOLUCION sin Id_cliente, y rollback TX
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[{ codigo: 2, descripcion: 'F', tipo_novedad: 'ENTREGA' }, { codigo: 4, descripcion: 'R', tipo_novedad: 'ENTREGA o DEVOLUCION' }]])
      .mockResolvedValueOnce([[{ Operacionitemid_remito: 701, Id_etapa: 'E1', Id_transaccion_remito: 501, Numeroremito: 'R-501', Id_cliente: 50, Productoid: 10 }]])
      .mockResolvedValueOnce([[{ Id_etapa: 'E1', Lugar_de_Entrega: 'CAPILLA' }]]);
    const connNov = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn().mockResolvedValue([{ affectedRows: 1, insertId: 1 }])
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connNov));
    pool.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({
      novedades: [
        { Productoid: 10, Cantidad: '1', codigo_motivo_dif: 2, Operacionitemid_remito: 701, Id_cliente: 50, Lugar_de_Entrega: 'CAPILLA', Id_etapa: 'E1' },
        { Productoid: 10, Cantidad: '2', codigo_motivo_dif: 4, Tipo: 'ENTREGA_ACTUAL', Id_transaccion_remito: 501, Numeroremito: 'R-501' }
      ],
      deleted_ids: []
    })).status).toBe(200);

    // Rollback en guardarNovedades
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[{ codigo: 2, descripcion: 'F', tipo_novedad: 'ENTREGA' }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ Id_etapa: 'E1', Lugar_de_Entrega: 'L' }]]);
    const connFail = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn().mockRejectedValueOnce(new Error('TX err'))
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connFail));
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({
      novedades: [{ Productoid: 10, Cantidad: 1, codigo_motivo_dif: 2 }],
      deleted_ids: []
    })).status).toBe(500);
    expect(connFail.rollback).toHaveBeenCalled();

    // upsertRetornableTipo con cabecera existente y línea existente (qty 0 y >0) + rollback
    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]);
    const connRet = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn(async (sql) => {
        if (sql.includes('SELECT id_remito_cajones')) return [[{ id_remito_cajones: 5 }]];
        if (sql.includes('SELECT id_remito_cajones_item')) return [[{ id_remito_cajones_item: 88 }]];
        return [{ affectedRows: 1 }];
      })
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connRet));
    pool.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER.email).send({
      items: [{
        Id_etapa: 'E1',
        cajones_entregados: 0,
        pallets_entregados: 0,
        cajones_devueltos: 0,
        pallets_devueltos: 0,
        id_remito_entrega: 5,
        id_remito_devolucion: 6,
        id_item_pallets_devolucion: 99
      }]
    })).status).toBe(200);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]);
    const connRetFail = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn().mockRejectedValueOnce(new Error('ret tx'))
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connRetFail));
    expect((await request(app).post('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER.email).send({
      items: [{ Id_etapa: 'E1', cajones_entregados: 1 }]
    })).status).toBe(500);
    expect(connRetFail.rollback).toHaveBeenCalled();

    // getHojasDeRuta sin org sin fallback (camino normal)
    const prevFb2 = process.env.ALLOW_UNASSIGNED_HR_FALLBACK;
    process.env.ALLOW_UNASSIGNED_HR_FALLBACK = 'false';
    pool.query.mockResolvedValueOnce([[CHOFER_NO_ORG]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta').set('x-user-email', CHOFER_NO_ORG.email)).status).toBe(200);
    pool.query.mockResolvedValueOnce([[CHOFER_NO_ORG]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER_NO_ORG.email)).status).toBe(404);
    process.env.ALLOW_UNASSIGNED_HR_FALLBACK = prevFb2 || 'false';

    // Cobertura adicional de ramas (ensureCliente, lugares nulos, Tipo inválido, upsert cabecera existente / 0 líneas)
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[{ lugar: 'L_VACIO', total_clientes: null, clientes_preview: null, total_remitos: null, total_novedades: null, total_retornables: null, total_firmas: null }]]);
    expect((await request(app).get('/api/hojas-ruta/2140486/lugares').set('x-user-email', CHOFER.email)).status).toBe(200);

    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[
        { Id_etapa: null, Lugar_de_Entrega: 'L1', Id_cliente: null, Codigo_Cliente: null, Cliente: null },
        { Id_etapa: null, Lugar_de_Entrega: 'L1', Id_cliente: 60, Codigo_Cliente: null, Cliente: null }
      ]])
      .mockResolvedValueOnce([[{ NovedadId: 2, Id_cliente: 60, Codigo_Cliente: 'C60', Cliente: 'CLI 60', Lugar_de_Entrega: 'L1', Productoid: 10, Cantidad: 1, codigo_motivo_dif: 2, Tipo: 'ENTREGA' }]])
      .mockResolvedValueOnce([[{ Operacionitemid_remito: 709, Id_etapa: 'E9', Lugar_de_Entrega: 'L1', Id_transaccion_remito: 600, Numeroremito: 'R-600', Id_cliente: 60, Productoid: 10, Cantidad: 2 }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email)).status).toBe(200);

    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[{ codigo: 2, descripcion: 'F', tipo_novedad: 'ENTREGA' }, { codigo: 9, descripcion: 'X', tipo_novedad: '' }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ Id_etapa: 'E1', Lugar_de_Entrega: 'L1' }]]);
    const connInvTipo = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn().mockResolvedValue([{ affectedRows: 1, insertId: 5 }])
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connInvTipo));
    pool.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({
      novedades: [{ Productoid: 10, Cantidad: 1, codigo_motivo_dif: 2, Tipo: 'INVALIDO' }],
      deleted_ids: [0, -1, 'x']
    })).status).toBe(200);

    // Retornables sin lugar, cliente nulo, Productoid distinto y upsert línea 0 inexistente
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Id_etapa: 'E2', Lugar_de_Entrega: null, id_cliente: null, Cliente: null }]])
      .mockResolvedValueOnce([
        [
          { id_remito_cajones: 1, id_etapa: 'E2', lugar_entrega: null, id_cliente: null, cliente_nombre: null, tipo: 1, id_remito_cajones_item: null, Productoid: 9999, cantidad_check_chofer: null },
          { id_remito_cajones: 2, id_etapa: 'E2', lugar_entrega: null, id_cliente: null, cliente_nombre: null, tipo: 2, id_remito_cajones_item: null, Productoid: 9999, cantidad_check_chofer: null },
          { id_remito_cajones: 3, id_etapa: 'E2', lugar_entrega: null, id_cliente: null, cliente_nombre: null, tipo: 99, id_remito_cajones_item: null, Productoid: 2026, cantidad_check_chofer: 1 }
        ]
      ]);
    expect((await request(app).get('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER.email)).status).toBe(200);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]);
    const connZero = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn(async (sql) => {
        if (sql.includes('SELECT id_remito_cajones_item')) return [[]];
        if (sql.includes('SELECT id_remito_cajones')) return [[{ id_remito_cajones: 7 }]];
        return [{ insertId: 7, affectedRows: 1 }];
      })
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connZero));
    pool.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER.email).send({
      items: [{ Id_etapa: 'E2', cajones_entregados: 0, pallets_entregados: 0, cajones_devueltos: 0, pallets_devueltos: 0, id_remito_entrega: 7 }]
    })).status).toBe(200);

    // getHojasDeRuta con limit inválido usa fallback 20
    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta?limit=abc').set('x-user-email', CHOFER.email)).status).toBe(200);

    // getRetornables con valores null/undefined (usa ?? '0')
    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]);
    const connNulls = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn(async (sql) => {
        if (sql.includes('SELECT id_remito_cajones')) return [[]];
        return [{ insertId: 9, affectedRows: 1 }];
      })
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connNulls));
    pool.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER.email).send({
      items: [{ Id_etapa: 'E3' }]
    })).status).toBe(200);
  });
});
