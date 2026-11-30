jest.mock('../config/db', () => ({
  pool: { query: jest.fn() },
  withAuditConnection: jest.fn()
}));

jest.mock('../services/emailService', () => ({
  emailService: {
    sendDevolucionComprobanteEmail: jest.fn().mockResolvedValue({ sent: true, simulatedTest: false })
  }
}));

const request = require('supertest');
const { pool, withAuditConnection } = require('../config/db');
const { emailService } = require('../services/emailService');
const app = require('../app');

const CHOFER_USER = {
  id: 3,
  email: 'chofer@donyeyo.com.ar',
  nombre: 'Chofer Test',
  rol: 'chofer',
  organizacion_id: 406,
  activo: 1
};

const UNMAPPED_USER = {
  id: 4,
  email: 'unmapped@donyeyo.com.ar',
  nombre: 'Chofer Sin Org',
  rol: 'chofer',
  organizacion_id: null,
  activo: 1
};

function makeConn(queryMock) {
  return {
    beginTransaction: jest.fn().mockResolvedValue(undefined),
    commit: jest.fn().mockResolvedValue(undefined),
    rollback: jest.fn().mockResolvedValue(undefined),
    query: queryMock || jest.fn()
  };
}

describe('HojasRutaController', () => {
  const savedFallback = process.env.ALLOW_UNASSIGNED_HR_FALLBACK;

  afterEach(() => {
    if (savedFallback === undefined) delete process.env.ALLOW_UNASSIGNED_HR_FALLBACK;
    else process.env.ALLOW_UNASSIGNED_HR_FALLBACK = savedFallback;
  });

  test('GET /api/hojas-ruta lista hojas de ruta para chofer con org y fallback sin org', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952' }]]);

    const res = await request(app)
      .get('/api/hojas-ruta?limit=10')
      .set('x-user-email', CHOFER_USER.email);
    expect(res.status).toBe(200);
    expect(res.body.hojas_ruta).toHaveLength(1);

    process.env.ALLOW_UNASSIGNED_HR_FALLBACK = 'true';
    pool.query
      .mockResolvedValueOnce([[UNMAPPED_USER]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140487, Hoja_de_ruta: '25953' }]]);

    const fbRes = await request(app)
      .get('/api/hojas-ruta')
      .set('x-user-email', UNMAPPED_USER.email);
    expect(fbRes.status).toBe(200);
    expect(fbRes.body.fallback_sin_email).toBe(true);

    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockRejectedValueOnce(new Error('HR query failed'));
    const errRes = await request(app)
      .get('/api/hojas-ruta')
      .set('x-user-email', CHOFER_USER.email);
    expect(errRes.status).toBe(500);
  });

  test('GET /api/hojas-ruta/:id/lugares retorna lugares agrupados y 404 si no pertenece', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[]]);
    const notFound = await request(app)
      .get('/api/hojas-ruta/999/lugares')
      .set('x-user-email', CHOFER_USER.email);
    expect(notFound.status).toBe(404);

    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952' }]])
      .mockResolvedValueOnce([
        [
          {
            lugar: 'AV SANTA FE 673',
            total_clientes: 1,
            clientes_preview: 'LEVRINO',
            total_remitos: 2,
            total_productos: 3,
            total_unidades: 20,
            productos_confirmados_ael: 3,
            productos_confirmados_ir: 0
          }
        ]
      ]);

    const okRes = await request(app)
      .get('/api/hojas-ruta/2140486/lugares')
      .set('x-user-email', CHOFER_USER.email);
    expect(okRes.status).toBe(200);
    expect(okRes.body.lugares[0].confirmado).toBe(true);
  });

  test('GET y PUT /api/hojas-ruta/:id/entregas soportan modo consolidado (?lugar) y legacy', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952' }]])
      .mockResolvedValueOnce([
        [
          {
            Productoid: 10,
            Producto: 'Salame',
            Remitido: 5,
            cantidad_lineas: 2,
            ael_entregado: null,
            lineas_confirmadas: 2,
            ir_entregado: 5,
            codigo_motivo_dif: null
          }
        ]
      ]);

    const getCons = await request(app)
      .get('/api/hojas-ruta/2140486/entregas?lugar=AV%20SANTA%20FE%20673')
      .set('x-user-email', CHOFER_USER.email);
    expect(getCons.status).toBe(200);
    expect(getCons.body.agrupado_por_producto).toBe(true);
    expect(getCons.body.items[0].Entregado).toBe(5);

    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952' }]])
      .mockResolvedValueOnce([[{ Hojarutaitemid: 1, Producto: 'Queso' }]]);

    const getLegacy = await request(app)
      .get('/api/hojas-ruta/2140486/entregas')
      .set('x-user-email', CHOFER_USER.email);
    expect(getLegacy.status).toBe(200);
    expect(getLegacy.body.agrupado_por_producto).toBe(false);

    // Validación 400
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486 }]]);
    const badCons = await request(app)
      .put('/api/hojas-ruta/2140486/entregas')
      .set('x-user-email', CHOFER_USER.email)
      .send({ lugar: 'AV SANTA FE', items: [{ Productoid: 10, Entregado: '-1' }] });
    expect(badCons.status).toBe(400);

    // PUT consolidado cubre target === sumRem, target < sumRem, target > sumRem
    const connCons = makeConn(
      jest.fn()
        .mockResolvedValueOnce([{ affectedRows: 3 }]) // INSERT APP_ENTREGAS_LUGAR
        .mockResolvedValueOnce([
          [
            { Hojarutaitemid: 101, Productoid: 1, Cantidad: 5 },
            { Hojarutaitemid: 102, Productoid: 2, Cantidad: 4 },
            { Hojarutaitemid: 103, Productoid: 2, Cantidad: 4 },
            { Hojarutaitemid: 104, Productoid: 3, Cantidad: 3 },
            { Hojarutaitemid: 105, Productoid: 3, Cantidad: 2 }
          ]
        ])
        .mockResolvedValueOnce([{ affectedRows: 5 }]) // UPDATE HOJA_RUTA_ITEM_REMITO
    );
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connCons));

    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952' }]])
      .mockResolvedValueOnce([
        [{ Productoid: 1, Producto: 'P1', Remitido: 5, cantidad_lineas: 1, ael_entregado: 5 }]
      ]);

    const okPutCons = await request(app)
      .put('/api/hojas-ruta/2140486/entregas')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        lugar: 'AV SANTA FE 673',
        items: [
          { Productoid: 1, Producto: 'P1', Remitido: 5, Entregado: 5 },
          { Productoid: 2, Producto: 'P2', Remitido: 8, Entregado: 6 },
          { Productoid: 3, Producto: 'P3', Remitido: 5, Entregado: 7 }
        ]
      });
    expect(okPutCons.status).toBe(200);
    expect(okPutCons.body.agrupado_por_producto).toBe(true);

    // PUT legacy
    const connLegacy = makeConn(jest.fn().mockResolvedValueOnce([{ affectedRows: 1 }]));
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connLegacy));
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486 }]])
      .mockResolvedValueOnce([[{ Hojarutaitemid: 500, Entregado: 2 }]]);

    const okPutLegacy = await request(app)
      .put('/api/hojas-ruta/2140486/entregas')
      .set('x-user-email', CHOFER_USER.email)
      .send({ items: [{ Hojarutaitemid: 500, Entregado: 2, codigo_motivo_dif: 1 }] });
    expect(okPutLegacy.status).toBe(200);
    expect(okPutLegacy.body.actualizados).toBe(1);
  });

  test('GET y POST /api/hojas-ruta/:id/devoluciones filtran clientes habituales y guardan ítems', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952' }]])
      .mockResolvedValueOnce([[]]) // queryDevolucionesRows
      .mockResolvedValueOnce([[{ id_producto: 1, nombre: 'Prod A' }]]) // PRODUCTO
      .mockResolvedValueOnce([[{ Organizacionid_chofer: 406, Organizacionid_transportista: 2157 }]]) // HR meta
      .mockResolvedValueOnce([[{ id_cliente: 329, codigo: '329', nombre: 'BRANDING', en_hoja_actual: 1 }]]) // habituales
      .mockResolvedValueOnce([[{ id_motivo: 1, descripcion: 'Vencido' }]]); // MOTIVO

    const getDev = await request(app)
      .get('/api/hojas-ruta/2140486/devoluciones?lugar=BULNES%201756')
      .set('x-user-email', CHOFER_USER.email);
    expect(getDev.status).toBe(200);
    expect(getDev.body.catalogos.clientes).toHaveLength(1);

    // También modo sin ?lugar=
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486 }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ Organizacionid_chofer: 406 }]])
      .mockResolvedValueOnce([[{ id_cliente: 329, nombre: 'BRANDING', en_hoja_actual: 1 }]])
      .mockResolvedValueOnce([[]]);
    const getDevNoLugar = await request(app)
      .get('/api/hojas-ruta/2140486/devoluciones')
      .set('x-user-email', CHOFER_USER.email);
    expect(getDevNoLugar.status).toBe(200);

    // Validación 400 sin cliente
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486 }]]);
    const badDev = await request(app)
      .post('/api/hojas-ruta/2140486/devoluciones')
      .set('x-user-email', CHOFER_USER.email)
      .send({ clientes: [{ productos: [{ id_producto: 1, Cantidad: '2', Motivo: 'Rotura' }] }] });
    expect(badDev.status).toBe(400);

    // POST guardarDevoluciones con tabla sin auto_increment + update de item existente
    const connDev = makeConn(
      jest.fn()
        .mockResolvedValueOnce([[{ Codigo: '1', Descripcion: 'Vencido' }]]) // motivos
        .mockResolvedValueOnce([[{ Extra: '' }]]) // REMITO_DEVOLUCIONES sin auto_increment
        .mockResolvedValueOnce([[{ Extra: '' }]]) // REMITO_DEVOLUCIONES_ITEMS sin auto_increment
        .mockResolvedValueOnce([[{ maxId: 50 }]])
        .mockResolvedValueOnce([[{ maxItemId: 200 }]])
        .mockResolvedValueOnce([{ affectedRows: 1 }]) // insert cab
        .mockResolvedValueOnce([{ affectedRows: 1 }]) // insert item
        .mockResolvedValueOnce([{ affectedRows: 1 }]) // update item
    );
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connDev));

    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Fecha: '2026-11-30' }]])
      .mockResolvedValueOnce([[{ id_remito_devoluciones: 51 }]]) // updatedRows
      .mockResolvedValueOnce([[{ Organizacionid: 329, Nombre: 'BRANDING', EMail: 'cli@branding.com' }]]); // org email lookup

    const okDev = await request(app)
      .post('/api/hojas-ruta/2140486/devoluciones')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        clientes: [
          {
            id_cliente: 329,
            Cliente: 'BRANDING',
            id_etapa: '2140486-329',
            productos: [
              { id_producto: 1, Producto: 'Prod A', Cantidad: 2, Motivo: 'Vencido', Tipo: 'Físico' },
              { id_remito_devoluciones_item: 199, id_producto: 2, Producto: 'Prod B', Cantidad: 1, codigo_motivo_dif: 1, Tipo: 'Virtual' }
            ]
          }
        ]
      });
    expect(okDev.status).toBe(200);
    expect(okDev.body.resumen).toEqual({ cabecerasCreadas: 1, itemsInsertados: 1, itemsActualizados: 1 });

    // Error 422 por id_etapa mismatch
    withAuditConnection.mockRejectedValueOnce(Object.assign(new Error('Incorrect integer value id_etapa'), { errno: 1366 }));
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486 }]]);
    const mismatchRes = await request(app)
      .post('/api/hojas-ruta/2140486/devoluciones')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        clientes: [{ id_cliente: 329, productos: [{ id_producto: 1, Cantidad: 1, codigo_motivo_dif: 1 }] }]
      });
    expect(mismatchRes.status).toBe(422);
  });

  test('GET y POST /api/hojas-ruta/:id/cajones soportan cajones, pallets y SAVEPOINT fallback', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486 }]])
      .mockResolvedValueOnce([
        [{ Transaccionid: 2140486, Id_etapa: '2140486-329', Lugar_de_Entrega: 'BULNES', Id_cliente: 329, Cliente: 'BRANDING', tipo: 1, cantidad_check_chofer: 10 }]
      ]) // REMITOS_CAJONES_X_ETAPA
      .mockResolvedValueOnce([
        [
          { id: 1, transaccion_id: 2140486, id_etapa: '2140486-329', lugar_entrega: 'BULNES', id_cliente: 329, cliente: 'BRANDING', cajones_entregados: 10, cajones_devueltos: 4, pallets_entregados: 2, pallets_devueltos: 1, observaciones: 'Ok' },
          { id: 2, transaccion_id: 2140486, id_etapa: null, lugar_entrega: 'BULNES', id_cliente: 500, cliente: 'EXTRA', cajones_entregados: 3, cajones_devueltos: 1, pallets_entregados: 1, pallets_devueltos: 0, observaciones: '' }
        ]
      ]) // APP_CAJONES_PALLETS
      .mockResolvedValueOnce([[{ Organizacionid_chofer: 406 }]])
      .mockResolvedValueOnce([[{ id_cliente: 329, nombre: 'BRANDING', en_hoja_actual: 1 }]]);

    const getCaj = await request(app)
      .get('/api/hojas-ruta/2140486/cajones?lugar=BULNES')
      .set('x-user-email', CHOFER_USER.email);
    expect(getCaj.status).toBe(200);
    expect(getCaj.body.items).toHaveLength(2);
    expect(getCaj.body.items[0].diferencia_pallets).toBe(1);

    // Validación 400
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486 }]]);
    const badCaj = await request(app)
      .post('/api/hojas-ruta/2140486/cajones')
      .set('x-user-email', CHOFER_USER.email)
      .send({ items: [{ cajones_entregados: 'abc' }] });
    expect(badCaj.status).toBe(400);

    // POST guardarCajones exitoso con SAVEPOINT fallback
    const connCaj = makeConn(jest.fn(async (sql) => {
      if (sql.includes('INSERT INTO REMITO_CAJONES')) {
        const e = new Error('Incorrect integer value for column id_etapa');
        e.errno = 1366;
        throw e;
      }
      if (sql.includes('SELECT id_remito_cajones FROM')) return [[]];
      return [{ insertId: 1 }];
    }));
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connCaj));

    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Fecha: '2026-11-30' }]])
      .mockResolvedValueOnce([[]]) // existingGrouped rce
      .mockResolvedValueOnce([[]]) // existingGrouped acp
      .mockResolvedValueOnce([[]]) // updatedItems rce
      .mockResolvedValueOnce([[{ id: 1, transaccion_id: 2140486, id_etapa: '2140486-329', lugar_entrega: 'BULNES', id_cliente: 329, cliente: 'BRANDING', cajones_entregados: 6, cajones_devueltos: 2, pallets_entregados: 1, pallets_devueltos: 1, observaciones: 'Obs' }]]);

    const okCaj = await request(app)
      .post('/api/hojas-ruta/2140486/cajones')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        lugar: 'BULNES',
        items: [
          {
            Id_etapa: '2140486-329',
            id_cliente: 329,
            Cliente: 'BRANDING',
            cajones_entregados: 6,
            cajones_devueltos: 2,
            pallets_entregados: 1,
            pallets_devueltos: 1,
            observaciones: 'Obs'
          }
        ]
      });
    expect(okCaj.status).toBe(200);
    expect(okCaj.body.items[0].pallets_entregados).toBe(1);
  });
});

describe('HojasRutaController - cobertura extendida de errores y validaciones', () => {
  test('findHojaRutaHeader con tx inválido o usuario sin org ni fallback, y errores 404/500 en endpoints', async () => {
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    expect((await request(app).get('/api/hojas-ruta/abc/lugares').set('x-user-email', CHOFER_USER.email)).status).toBe(404);

    process.env.ALLOW_UNASSIGNED_HR_FALLBACK = 'false';
    pool.query.mockResolvedValueOnce([[UNMAPPED_USER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta/2140486/entregas').set('x-user-email', UNMAPPED_USER.email)).status).toBe(404);

    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockRejectedValueOnce(new Error('lugares err'));
    expect((await request(app).get('/api/hojas-ruta/2140486/lugares').set('x-user-email', CHOFER_USER.email)).status).toBe(500);

    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockRejectedValueOnce(new Error('entregas err'));
    expect((await request(app).get('/api/hojas-ruta/2140486/entregas').set('x-user-email', CHOFER_USER.email)).status).toBe(500);

    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockRejectedValueOnce(new Error('dev err'));
    expect((await request(app).get('/api/hojas-ruta/2140486/devoluciones').set('x-user-email', CHOFER_USER.email)).status).toBe(500);

    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockRejectedValueOnce(new Error('caj err'));
    expect((await request(app).get('/api/hojas-ruta/2140486/cajones').set('x-user-email', CHOFER_USER.email)).status).toBe(500);
  });

  test('guardarEntregas cubre 404, 400 (vacío, productoid inválido, hojarutaitemid inválido, entregado inválido), rollback y 500', async () => {
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).put('/api/hojas-ruta/2140486/entregas').set('x-user-email', CHOFER_USER.email).send({ items: [] })).status).toBe(404);

    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockResolvedValueOnce([[{ Transaccionid: 2140486 }]]);
    expect((await request(app).put('/api/hojas-ruta/2140486/entregas').set('x-user-email', CHOFER_USER.email).send({ items: [] })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockResolvedValueOnce([[{ Transaccionid: 2140486 }]]);
    expect((await request(app).put('/api/hojas-ruta/2140486/entregas').set('x-user-email', CHOFER_USER.email).send({ lugar: 'L1', items: [{ Productoid: 0, Entregado: 1 }] })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockResolvedValueOnce([[{ Transaccionid: 2140486 }]]);
    expect((await request(app).put('/api/hojas-ruta/2140486/entregas').set('x-user-email', CHOFER_USER.email).send({ items: [{ Hojarutaitemid: -1, Entregado: 1 }] })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockResolvedValueOnce([[{ Transaccionid: 2140486 }]]);
    expect((await request(app).put('/api/hojas-ruta/2140486/entregas').set('x-user-email', CHOFER_USER.email).send({ items: [{ Hojarutaitemid: 1, Entregado: 'xyz' }] })).status).toBe(400);

    // Transaction rollback en consolidado y en legacy
    const connFail = makeConn(jest.fn().mockRejectedValueOnce(new Error('TX err')));
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connFail));
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockResolvedValueOnce([[{ Transaccionid: 2140486 }]]);
    expect((await request(app).put('/api/hojas-ruta/2140486/entregas').set('x-user-email', CHOFER_USER.email).send({ lugar: 'L1', items: [{ Productoid: 1, Entregado: 2 }] })).status).toBe(500);
    expect(connFail.rollback).toHaveBeenCalled();

    const connFailLeg = makeConn(jest.fn().mockRejectedValueOnce(new Error('TX leg err')));
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connFailLeg));
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockResolvedValueOnce([[{ Transaccionid: 2140486 }]]);
    expect((await request(app).put('/api/hojas-ruta/2140486/entregas').set('x-user-email', CHOFER_USER.email).send({ items: [{ Hojarutaitemid: 1, Entregado: 2 }] })).status).toBe(500);
    expect(connFailLeg.rollback).toHaveBeenCalled();
  });

  test('guardarDevoluciones cubre 404, validaciones 400 de items, auto_increment=true y error 500', async () => {
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/devoluciones').set('x-user-email', CHOFER_USER.email).send({ clientes: [] })).status).toBe(404);

    for (const payload of [
      { clientes: 'invalid' },
      { clientes: [{ id_cliente: 1, productos: [{ id_producto: 0, Cantidad: 1, Motivo: 'M' }] }] },
      { clientes: [{ id_cliente: 1, productos: [{ id_producto: 1, Cantidad: 0, Motivo: 'M' }] }] },
      { clientes: [{ id_cliente: 1, productos: [{ id_producto: 1, Cantidad: 1 }] }] }
    ]) {
      pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockResolvedValueOnce([[{ Transaccionid: 2140486 }]]);
      expect((await request(app).post('/api/hojas-ruta/2140486/devoluciones').set('x-user-email', CHOFER_USER.email).send(payload)).status).toBe(400);
    }

    // auto_increment true
    const connAuto = makeConn(
      jest.fn()
        .mockResolvedValueOnce([[{ Codigo: '1', Descripcion: 'Vencido' }]])
        .mockResolvedValueOnce([[{ Extra: 'auto_increment' }]])
        .mockResolvedValueOnce([[{ Extra: 'auto_increment' }]])
        .mockResolvedValueOnce([{ insertId: 77 }])
        .mockResolvedValueOnce([{ insertId: 88 }])
    );
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connAuto));
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Fecha: '2026-11-30' }]])
      .mockResolvedValueOnce([[]]);
    const okAuto = await request(app)
      .post('/api/hojas-ruta/2140486/devoluciones')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        clientes: [
          { id_cliente: 1, productos: [] },
          { id_cliente: 2, productos: [{ id_producto: 1, Cantidad: 3, Motivo: 'Vencido', Vencimiento: '2026-12-31' }] }
        ]
      });
    expect(okAuto.status).toBe(200);

    // 500 general error
    const conn500 = makeConn(jest.fn().mockRejectedValueOnce(new Error('Dev DB fail')));
    withAuditConnection.mockImplementation(async (_u, fn) => fn(conn500));
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockResolvedValueOnce([[{ Transaccionid: 2140486 }]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/devoluciones').set('x-user-email', CHOFER_USER.email).send({ clientes: [{ id_cliente: 1, productos: [{ id_producto: 1, Cantidad: 1, codigo_motivo_dif: 1 }] }] })).status).toBe(500);
    expect(conn500.rollback).toHaveBeenCalled();
  });

  test('guardarCajones cubre 404, 400 vacío, upsertCajonTipo exitoso y 500 rollback', async () => {
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/cajones').set('x-user-email', CHOFER_USER.email).send({ items: [] })).status).toBe(404);

    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockResolvedValueOnce([[{ Transaccionid: 2140486 }]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/cajones').set('x-user-email', CHOFER_USER.email).send({ items: [] })).status).toBe(400);

    // upsertCajonTipo exitoso (con existingCabId y creación nueva de item + insert nueva cabecera)
    const connOkCaj = makeConn(jest.fn(async (sql) => {
      if (sql.includes('SELECT id_remito_cajones FROM')) return [[{ id_remito_cajones: 55 }]];
      if (sql.includes('SELECT id_remito_cajones_item FROM')) return [[]];
      return [{ insertId: 66, affectedRows: 1 }];
    }));
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connOkCaj));
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Fecha: '2026-11-30' }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);
    const okCaj2 = await request(app)
      .post('/api/hojas-ruta/2140486/cajones')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        items: [
          {
            Id_etapa: '123',
            id_cliente: 1,
            Cliente: 'Cli',
            cajones_entregados: 4,
            cajones_devueltos: 2,
            pallets_entregados: 0,
            pallets_devueltos: 0,
            id_remito_cajones_entrega: 10,
            id_remito_cajones_item_entrega: 11
          }
        ]
      });
    expect(okCaj2.status).toBe(200);

    // Rollback 500
    const connErrCaj = makeConn(jest.fn().mockRejectedValueOnce(new Error('Caj DB fail')));
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connErrCaj));
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486 }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/cajones').set('x-user-email', CHOFER_USER.email).send({ items: [{ Cliente: 'C', cajones_entregados: 1 }] })).status).toBe(500);
    expect(connErrCaj.rollback).toHaveBeenCalled();
  });
});

describe('HojasRutaController - ramas adicionales de consolidación y mapeos', () => {
  test('queryEntregasConsolidadasByLugar maneja ael_entregado, allIrConfirmed=false y fallback de nombre', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952' }]])
      .mockResolvedValueOnce([
        [
          { Productoid: 1, Producto: 'Prod 1', Remitido: 10, cantidad_lineas: 2, ael_entregado: 8, lineas_confirmadas: 1, ir_entregado: 4, codigo_motivo_dif: 2 },
          { Productoid: 2, Producto: 'Prod 2', Remitido: 5, cantidad_lineas: 2, ael_entregado: null, lineas_confirmadas: 1, ir_entregado: 3, codigo_motivo_dif: null }
        ]
      ]);

    const res = await request(app)
      .get('/api/hojas-ruta/2140486/entregas?lugar=L1')
      .set('x-user-email', CHOFER_USER.email);
    expect(res.status).toBe(200);
    expect(res.body.items[0].Entregado).toBe(8);
    expect(res.body.items[1].Entregado).toBeNull();
  });

  test('queryClientesHabitualesLugar con HR sin chofer/transportista ni org usuario', async () => {
    pool.query
      .mockResolvedValueOnce([[UNMAPPED_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952' }]]) // email lookup in findHojaRutaHeader
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]) // HR meta vacío
      .mockResolvedValueOnce([[{ id_cliente: 1, codigo: '1', nombre: 'Cli', en_hoja_actual: 1 }]])
      .mockResolvedValueOnce([[]]);

    const res = await request(app)
      .get('/api/hojas-ruta/2140486/devoluciones?lugar=L1')
      .set('x-user-email', UNMAPPED_USER.email);
    expect(res.status).toBe(200);
    expect(res.body.catalogos.clientes).toHaveLength(1);
  });

  test('guardarCajones actualiza item existente de REMITO_CAJONES_ITEMS e ignora error no-mismatch al sincronizar', async () => {
    const connUpd = makeConn(jest.fn(async (sql) => {
      if (sql.includes('SELECT id_remito_cajones_item FROM')) return [[{ id_remito_cajones_item: 99 }]];
      if (sql.includes('SELECT id_remito_cajones FROM')) return [[{ id_remito_cajones: 44 }]];
      return [{ affectedRows: 1 }];
    }));
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connUpd));
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Fecha: '2026-11-30' }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);

    const res = await request(app)
      .post('/api/hojas-ruta/2140486/cajones')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        items: [
          {
            Id_etapa: '10',
            id_cliente: 1,
            Cliente: 'Cli',
            cajones_entregados: 2,
            cajones_devueltos: 1,
            pallets_entregados: 0,
            pallets_devueltos: 0
          }
        ]
      });
    expect(res.status).toBe(200);
  });

  test('lugares, entregas y hojas-ruta con nulos y fallback sin chofer habilitado', async () => {
    // getLugaresByTransaccion con filas y métricas en null
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952' }]])
      .mockResolvedValueOnce([
        [
          {
            lugar: 'ZONA NULL',
            total_clientes: null,
            clientes_preview: null,
            total_remitos: null,
            total_productos: null,
            total_unidades: null,
            productos_confirmados_ael: null,
            productos_confirmados_ir: null
          }
        ]
      ]);
    const resLug = await request(app).get('/api/hojas-ruta/2140486/lugares').set('x-user-email', CHOFER_USER.email);
    expect(resLug.status).toBe(200);
    expect(resLug.body.lugares[0].confirmado).toBe(false);

    // queryEntregasConsolidadasByLugar con campos numéricos null
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952' }]])
      .mockResolvedValueOnce([
        [
          {
            Productoid: 9,
            Producto: 'Prod Nulo',
            Remitido: null,
            cantidad_lineas: null,
            ael_entregado: null,
            lineas_confirmadas: null,
            ir_entregado: null,
            codigo_motivo_dif: null
          }
        ]
      ]);
    const resEnt = await request(app).get('/api/hojas-ruta/2140486/entregas?lugar=ZONA%20NULL').set('x-user-email', CHOFER_USER.email);
    expect(resEnt.status).toBe(200);
    expect(resEnt.body.items[0].Remitido).toBe(0);
    expect(resEnt.body.items[0].Entregado).toBeNull();

    // getHojasDeRuta con ALLOW_UNASSIGNED_HR_FALLBACK=true
    const prevAllow = process.env.ALLOW_UNASSIGNED_HR_FALLBACK;
    process.env.ALLOW_UNASSIGNED_HR_FALLBACK = 'true';
    pool.query
      .mockResolvedValueOnce([[UNMAPPED_USER]])
      .mockResolvedValueOnce([[]]) // sin chofer -> fallback
      .mockResolvedValueOnce([[{ Transaccionid: 99, Hoja_de_ruta: '99', Chofer: null, Patente_camion: null }]]);
    const resHr = await request(app).get('/api/hojas-ruta').set('x-user-email', UNMAPPED_USER.email);
    expect(resHr.status).toBe(200);
    process.env.ALLOW_UNASSIGNED_HR_FALLBACK = prevAllow;
  });

  test('guardarDevoluciones cubre auto_increment=true/false, update item, lookup motivoByDesc y productos vacíos', async () => {
    const connAuto = makeConn(jest.fn(async (sql) => {
      if (sql.includes('FROM MOTIVO_DIFERENCIA')) return [[{ Codigo: '7', Descripcion: 'Vencido' }]];
      if (sql.includes('SHOW COLUMNS')) return [[{ Extra: 'auto_increment' }]];
      if (sql.includes('INSERT INTO REMITO_DEVOLUCIONES (')) return [{ insertId: 501 }];
      return [{ affectedRows: 1 }];
    }));
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connAuto));
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Fecha: null }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]); // org email lookup vacío

    emailService.sendDevolucionComprobanteEmail.mockResolvedValueOnce({ sent: false, skipped: true });

    const resAuto = await request(app)
      .post('/api/hojas-ruta/2140486/devoluciones')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        clientes: [
          { id_cliente: 1, Cliente: 'Sin productos', productos: [] },
          {
            id_cliente: 2,
            id_etapa: '10',
            Cliente: 'Cli Auto',
            productos: [
              { id_producto: 100, Producto: 'Prod 1', Cantidad: 2, Motivo: 'Vencido', Vencimiento: '2026-12-31', Tipo: 'Virtual' },
              { id_remito_devoluciones_item: 88, id_producto: 101, Producto: 'Prod 2', Cantidad: 1, codigo_motivo_dif: 7, Motivo: 'Vencido' }
            ]
          }
        ]
      });
    expect(resAuto.status).toBe(200);
    expect(resAuto.body.resumen).toEqual({ cabecerasCreadas: 1, itemsInsertados: 1, itemsActualizados: 1 });

    // También GET /devoluciones 404 cuando HR no existe
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockResolvedValueOnce([[]]);
    const res404 = await request(app).get('/api/hojas-ruta/999999/devoluciones').set('x-user-email', CHOFER_USER.email);
    expect(res404.status).toBe(404);
  });

  test('getCajonesByTransaccion y guardarCajones cubren tipo=2, filas nulas, match acp y alta de cabeceras', async () => {
    // 404 cuando HR no existe
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta/999/cajones').set('x-user-email', CHOFER_USER.email)).status).toBe(404);

    // 200 con filas mixtas en REMITO_CAJONES y APP_CAJONES_PALLETS
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952' }]])
      .mockResolvedValueOnce([
        [
          {
            Transaccionid: 2140486,
            Id_etapa: 'ET1',
            Lugar_de_Entrega: 'L1',
            id_cliente: 10,
            Cliente: 'Cli 10',
            tipo: 2,
            cantidad_check_chofer: 3,
            id_remito_cajones: 70,
            id_remito_cajones_item: 700
          },
          {
            Transaccionid: 2140486,
            Id_etapa: null,
            Lugar_de_Entrega: null,
            id_cliente: null,
            Cliente: null,
            tipo: 1,
            cantidad_check_chofer: null,
            id_remito_cajones: null,
            id_remito_cajones_item: null
          }
        ]
      ])
      .mockResolvedValueOnce([
        [
          {
            id: 1,
            id_etapa: null,
            lugar_entrega: 'L1',
            id_cliente: 10,
            cliente: 'Cli 10',
            cajones_entregados: 4,
            cajones_devueltos: 2,
            pallets_entregados: 1,
            pallets_devueltos: 0,
            observaciones: 'Match por lugar+cliente'
          },
          {
            id: 2,
            id_etapa: null,
            lugar_entrega: null,
            id_cliente: null,
            cliente: 'Cli Manual Extra',
            cajones_entregados: 0,
            cajones_devueltos: 0,
            pallets_entregados: 2,
            pallets_devueltos: 1,
            observaciones: ''
          }
        ]
      ])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Organizacionid_chofer: 406 }]]) // HR meta en clientesHabituales
      .mockResolvedValueOnce([[]]); // clientes habitual result
    const resCaj = await request(app)
      .get('/api/hojas-ruta/2140486/cajones?lugar=L1')
      .set('x-user-email', CHOFER_USER.email);
    expect(resCaj.status).toBe(200);
    expect(resCaj.body.items.length).toBeGreaterThanOrEqual(2);

    // guardarCajones insertando nuevas cabeceras e items en REMITO_CAJONES (found=[])
    const connNew = makeConn(jest.fn(async (sql) => {
      if (sql.includes('SELECT id_remito_cajones FROM')) return [[]];
      if (sql.includes('INSERT INTO REMITO_CAJONES (')) return [{ insertId: 801 }];
      if (sql.includes('SELECT id_remito_cajones_item FROM')) return [[]];
      return [{ affectedRows: 1 }];
    }));
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connNew));
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Fecha: null }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);
    const resSaveCaj = await request(app)
      .post('/api/hojas-ruta/2140486/cajones')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        items: [
          {
            Id_etapa: 'ET9',
            id_cliente: 9,
            Cliente: 'Cli Nuevo',
            cajones_entregados: 5,
            cajones_devueltos: 1,
            pallets_entregados: 2,
            pallets_devueltos: 0
          }
        ]
      });
    expect(resSaveCaj.status).toBe(200);
  });

  test('guardarDevoluciones cubre notificación email por cliente (enviados, omitidos, error SMTP y flag desactivado)', async () => {
    const connOk = makeConn(jest.fn(async (sql) => {
      if (sql.includes('FROM MOTIVO_DIFERENCIA')) return [[{ Codigo: '1', Descripcion: 'Vencido' }]];
      if (sql.includes('SHOW COLUMNS')) return [[{ Extra: 'auto_increment' }]];
      if (sql.includes('INSERT INTO REMITO_DEVOLUCIONES (')) return [{ insertId: 601 }];
      return [{ affectedRows: 1 }];
    }));
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connOk));

    // Caso: 1 enviado, 1 omitido sin email, 1 fallo SMTP no bloqueante
    process.env.ENABLE_DEVOLUCIONES_EMAIL = 'true';
    process.env.EMAIL_TEST_MODE = 'false';
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952', Fecha: '2026-11-30' }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([
        [
          { Organizacionid: 10, Nombre: 'Cli Email', EMail: 'a@b.com' },
          { Organizacionid: 11, Nombre: 'Cli Sin', EMail: '' }
        ]
      ]);

    emailService.sendDevolucionComprobanteEmail
      .mockReset()
      .mockResolvedValueOnce({ sent: true })
      .mockResolvedValueOnce({ sent: false, skipped: true })
      .mockRejectedValueOnce(new Error('SMTP timeout'));

    const resMix = await request(app)
      .post('/api/hojas-ruta/2140486/devoluciones')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        clientes: [
          { id_cliente: 10, Cliente: 'Cli Email', productos: [{ id_producto: 1, Producto: 'P1', Cantidad: 1, codigo_motivo_dif: 1 }] },
          { id_cliente: 11, Cliente: 'Cli Sin', productos: [{ id_producto: 2, Producto: 'P2', Cantidad: 1, codigo_motivo_dif: 1 }] },
          { id_cliente: 12, Cliente: 'Cli Error', productos: [{ id_producto: 3, Producto: 'P3', Cantidad: 1, codigo_motivo_dif: 1 }] }
        ]
      });
    expect(resMix.status).toBe(200);
    expect(resMix.body.notificaciones_email.enviados).toBe(1);
    expect(resMix.body.notificaciones_email.omitidos_sin_email).toBe(1);
    expect(resMix.body.notificaciones_email.errores).toHaveLength(1);

    // Caso error general al consultar ORGANIZACION no bloquea guardado (200)
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Fecha: '2026-11-30' }]])
      .mockResolvedValueOnce([[]])
      .mockRejectedValueOnce(new Error('ORG lookup fail'));
    const resOrgErr = await request(app)
      .post('/api/hojas-ruta/2140486/devoluciones')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        clientes: [
          { id_cliente: 10, Cliente: 'Cli Email', productos: [{ id_producto: 1, Producto: 'P1', Cantidad: 1, codigo_motivo_dif: 1 }] }
        ]
      });
    expect(resOrgErr.status).toBe(200);
    expect(resOrgErr.body.notificaciones_email.errores[0].cliente).toBe('General');

    // Caso deshabilitado por variable de entorno
    process.env.ENABLE_DEVOLUCIONES_EMAIL = 'false';
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Fecha: '2026-11-30' }]])
      .mockResolvedValueOnce([[]]);
    const resDisabled = await request(app)
      .post('/api/hojas-ruta/2140486/devoluciones')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        clientes: [
          { id_cliente: 10, Cliente: 'Cli', productos: [{ id_producto: 1, Producto: 'P1', Cantidad: 1, codigo_motivo_dif: 1 }] }
        ]
      });
    expect(resDisabled.status).toBe(200);
    expect(resDisabled.body.notificaciones_email.habilitado).toBe(false);
    delete process.env.ENABLE_DEVOLUCIONES_EMAIL;
  });
});
