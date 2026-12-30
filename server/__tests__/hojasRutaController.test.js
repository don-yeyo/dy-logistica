jest.mock('../config/db', () => ({
  pool: { query: jest.fn() },
  withAuditConnection: jest.fn()
}));

jest.mock('../services/finnegansService', () => ({
  getProductsByClientCode: jest.fn()
}));

jest.mock('../services/emailService', () => ({
  emailService: {
    sendInformeCierreEmail: jest.fn()
  }
}));

const request = require('supertest');
const { pool, withAuditConnection } = require('../config/db');
const finnegansService = require('../services/finnegansService');
const { emailService } = require('../services/emailService');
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
  EMail: 'chofer@donyeyo.com.ar',
  estado_cierre: 'PENDIENTE'
};

describe('HojasRutaController V2.1', () => {
  test('GET /api/hojas-ruta lista hojas pendientes con org, fallback sin org y maneja 500', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]]);

    const res = await request(app)
      .get('/api/hojas-ruta?limit=10')
      .set('x-user-email', CHOFER.email);
    expect(res.status).toBe(200);
    expect(res.body.hojas_ruta).toHaveLength(1);
    const listSql = pool.query.mock.calls[pool.query.mock.calls.length - 1][0];
    expect(listSql).toContain("<> 'CERRADA'");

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
    expect((await request(app).get('/api/hojas-ruta?limit=abc').set('x-user-email', CHOFER.email)).status).toBe(500);

    // Sin org y sin fallback
    process.env.ALLOW_UNASSIGNED_HR_FALLBACK = 'false';
    pool.query.mockResolvedValueOnce([[CHOFER_NO_ORG]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta').set('x-user-email', CHOFER_NO_ORG.email)).status).toBe(200);
  });

  test('GET /api/hojas-ruta/:id/lugares retorna contadores V2.0 y maneja 404/500', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[
        {
          lugar: 'CAPILLA 123',
          total_clientes: 2,
          clientes_preview: 'A · B',
          total_remitos: 3,
          total_novedades: 1,
          total_retornables: 2,
          total_firmas: 1
        }
      ]]);

    const res = await request(app)
      .get('/api/hojas-ruta/2140486/lugares')
      .set('x-user-email', CHOFER.email);
    expect(res.status).toBe(200);
    expect(res.body.lugares[0].total_novedades).toBe(1);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta/99999/lugares').set('x-user-email', CHOFER.email)).status).toBe(404);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]).mockRejectedValueOnce(new Error('boom'));
    expect((await request(app).get('/api/hojas-ruta/2140486/lugares').set('x-user-email', CHOFER.email)).status).toBe(500);
  });

  test('GET /api/hojas-ruta/:id/novedades filtra motivos a ENTREGA/DEVOLUCION y clientes habituales', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[{ Id_etapa: '2140486-1', Lugar_de_Entrega: 'CAPILLA', Id_cliente: 50, Codigo_Cliente: 'C50', Cliente: 'CLI 50' }]])
      .mockResolvedValueOnce([[{ NovedadId: 1, Id_cliente: 99, Codigo_Cliente: 'C99', Cliente: 'EXTERNO', Lugar_de_Entrega: 'CAPILLA', Productoid: 10, Cantidad: 2, codigo_motivo_dif: 4, Tipo: 'DEVOLUCION', fecha_vencimiento: '2027-01-10' }]])
      .mockResolvedValueOnce([[{ Operacionitemid_remito: 777, Id_etapa: '2140486-1', Lugar_de_Entrega: 'CAPILLA', Id_transaccion_remito: 500, Numeroremito: 'R-500', Id_cliente: 50, Productoid: 10, Codigo_Producto: 'P10', Codigomtx: '7791', Cantidad: 5 }]])
      .mockResolvedValueOnce([[{ id_producto: 10, codigo: 'P10', nombre: 'Salame', codigomtx: '7791' }]])
      .mockResolvedValueOnce([
        [
          { id_cliente: 50, codigo: 'C50', nombre: 'CLI 50', mismo_chofer: 1 },
          { id_cliente: 50, codigo: 'C50', nombre: 'CLI 50', mismo_chofer: 0 },
          { id_cliente: 51, codigo: 'C51', nombre: 'CLI 51', mismo_chofer: 0 }
        ]
      ])
      .mockResolvedValueOnce([[{ codigo: 2, descripcion: 'FALTANTE', tipo_novedad: 'ENTREGA' }]])
      .mockResolvedValueOnce([[{ Id_cliente: 50, estado: 'ABIERTO', cantidad_cierres: 0 }]]);

    const res = await request(app)
      .get('/api/hojas-ruta/2140486/novedades?lugar=CAPILLA')
      .set('x-user-email', CHOFER.email);
    expect(res.status).toBe(200);
    expect(res.body.clientes_etapa).toHaveLength(2);
    expect(res.body.catalogos.clientes).toHaveLength(2);
    expect(res.body.catalogos.motivos[0].tipo_novedad).toBe('ENTREGA');
    expect(res.body.informes_clientes).toHaveLength(1);
    const motivosSql = pool.query.mock.calls[pool.query.mock.calls.length - 2][0];
    expect(motivosSql).toContain("IN ('ENTREGA', 'DEVOLUCION')");

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email)).status).toBe(404);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockRejectedValueOnce(new Error('nov err'));
    expect((await request(app).get('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email)).status).toBe(500);
  });

  test('GET /api/hojas-ruta/:id/productos-cliente consulta Finnegans con fallback local', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[{ Codigo: 'C50' }]])
      .mockResolvedValueOnce([[{ id_producto: 10, codigo: 'P10', nombre: 'Pan', codigomtx: '7791' }]]);
    finnegansService.getProductsByClientCode.mockResolvedValueOnce({
      source: 'finnegans',
      warning: null,
      productos: [{ id_producto: 10, codigo: 'P10', nombre: 'Pan', codigomtx: '7791' }]
    });

    const okRes = await request(app)
      .get('/api/hojas-ruta/2140486/productos-cliente?id_cliente=50')
      .set('x-user-email', CHOFER.email);
    expect(okRes.status).toBe(200);
    expect(okRes.body.source).toBe('finnegans');

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta/999/productos-cliente').set('x-user-email', CHOFER.email)).status).toBe(404);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]).mockRejectedValueOnce(new Error('fg err'));
    expect((await request(app).get('/api/hojas-ruta/2140486/productos-cliente?cliente_codigo=C50').set('x-user-email', CHOFER.email)).status).toBe(500);
  });

  test('POST /api/hojas-ruta/:id/novedades valida reglas ENTREGA (negativo/en remito) y DEVOLUCION (>=1/vencimiento)', async () => {
    const setupCommon = () => {
      pool.query
        .mockResolvedValueOnce([[CHOFER]])
        .mockResolvedValueOnce([[HR_HEADER]])
        .mockResolvedValueOnce([
          [
            { codigo: 2, descripcion: 'FALTANTE', tipo_novedad: 'ENTREGA' },
            { codigo: 11, descripcion: 'DEV LIBRE', tipo_novedad: 'DEVOLUCION' },
            { codigo: 12, descripcion: 'DESCUENTO FINANCIERO', tipo_novedad: 'NO APLICA' }
          ]
        ])
        .mockResolvedValueOnce([
          [
            { Operacionitemid_remito: 701, Id_etapa: 'E1', Lugar_de_Entrega: 'CAPILLA', Id_transaccion_remito: 501, Numeroremito: 'R-501', Id_cliente: 50, Productoid: 10 },
            { Operacionitemid_remito: 702, Id_etapa: 'E1', Lugar_de_Entrega: 'CAPILLA', Id_transaccion_remito: 502, Numeroremito: 'R-502', Id_cliente: 50, Productoid: 20 },
            { Operacionitemid_remito: 703, Id_etapa: 'E1', Lugar_de_Entrega: 'CAPILLA', Id_transaccion_remito: 503, Numeroremito: 'R-503', Id_cliente: 50, Productoid: 20 }
          ]
        ])
        .mockResolvedValueOnce([[{ Id_etapa: 'E1', Lugar_de_Entrega: 'CAPILLA' }]]);
    };

    // Validación producto inválido
    setupCommon();
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({ novedades: [{ Productoid: 0, Cantidad: -1, codigo_motivo_dif: 2 }], deleted_ids: [] })).status).toBe(400);

    // Motivo inválido
    setupCommon();
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({ novedades: [{ Productoid: 10, Cantidad: -1, codigo_motivo_dif: 999 }], deleted_ids: [] })).status).toBe(400);

    // Motivo NO APLICA -> 400
    setupCommon();
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({ novedades: [{ Productoid: 10, Cantidad: 1, codigo_motivo_dif: 12, Id_cliente: 50 }], deleted_ids: [] })).status).toBe(400);

    // ENTREGA cantidad 0 -> 400
    setupCommon();
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({ novedades: [{ Productoid: 10, Cantidad: 0, codigo_motivo_dif: 2, Id_cliente: 50 }], deleted_ids: [] })).status).toBe(400);

    // ENTREGA producto no está en remitos -> 400
    setupCommon();
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({ novedades: [{ Productoid: 99, Cantidad: -1, codigo_motivo_dif: 2, Id_cliente: 50 }], deleted_ids: [] })).status).toBe(400);

    // ENTREGA múltiples remitos sin elegir -> 400
    setupCommon();
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({ novedades: [{ Productoid: 20, Cantidad: -1, codigo_motivo_dif: 2, Id_cliente: 50 }], deleted_ids: [] })).status).toBe(400);

    // DEVOLUCION cantidad <= 0 -> 400
    setupCommon();
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({ novedades: [{ Productoid: 10, Cantidad: -1, codigo_motivo_dif: 11, Id_cliente: 50, fecha_vencimiento: '2027-01-10' }], deleted_ids: [] })).status).toBe(400);

    // DEVOLUCION sin fecha_vencimiento -> 400
    setupCommon();
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({ novedades: [{ Productoid: 10, Cantidad: 2, codigo_motivo_dif: 11, Id_cliente: 50 }], deleted_ids: [] })).status).toBe(400);

    // Sin Id_etapa disponible -> 400
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[{ codigo: 2, descripcion: 'F', tipo_novedad: 'ENTREGA' }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({ novedades: [{ Productoid: 10, Cantidad: -1, codigo_motivo_dif: 2 }], deleted_ids: [] })).status).toBe(400);

    // Caso feliz: insert ENTREGA negativa (auto 1 remito), update ENTREGA explícita, insert DEVOLUCION con fecha_vencimiento y delete
    setupCommon();
    const conn = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn().mockResolvedValue([{ affectedRows: 1, insertId: 99 }])
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(conn));
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ NovedadId: 99, Productoid: 10, Cantidad: -2 }]])
      .mockResolvedValueOnce([[]]);

    const okRes = await request(app)
      .post('/api/hojas-ruta/2140486/novedades')
      .set('x-user-email', CHOFER.email)
      .send({
        lugar: 'CAPILLA',
        deleted_ids: [55],
        novedades: [
          { Productoid: 10, Cantidad: -2, codigo_motivo_dif: 2, Id_cliente: 50, Lugar_de_Entrega: 'CAPILLA' },
          { NovedadId: 12, Productoid: 10, Cantidad: 1, codigo_motivo_dif: 2, Id_cliente: 50, Operacionitemid_remito: 701, Lugar_de_Entrega: 'CAPILLA' },
          { Productoid: 10, Cantidad: 3, codigo_motivo_dif: 11, Id_cliente: 99, fecha_vencimiento: '2027-02-20' }
        ]
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.resumen).toEqual({ insertadas: 2, actualizadas: 1, eliminadas: 1 });
    expect(conn.commit).toHaveBeenCalled();

    // Rollback TX en guardarNovedades
    setupCommon();
    const connFail = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn().mockRejectedValueOnce(new Error('TX err'))
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connFail));
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({
      novedades: [{ Productoid: 10, Cantidad: 1, codigo_motivo_dif: 11, fecha_vencimiento: '2027-01-10' }],
      deleted_ids: []
    })).status).toBe(500);
    expect(connFail.rollback).toHaveBeenCalled();

    // 404 HR no encontrada
    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({ novedades: [], deleted_ids: [] })).status).toBe(404);
  });

  test('GET y POST /api/hojas-ruta/:id/retornables usan fórmula devueltos - entregados y 2 cabeceras', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Id_etapa: 'E1', Lugar_de_Entrega: 'CAPILLA', id_cliente: 50, Cliente: 'CLI 50' }]])
      .mockResolvedValueOnce([
        [
          { id_remito_cajones: 1, id_etapa: 'E1', lugar_entrega: 'CAPILLA', id_cliente: 50, cliente_nombre: 'CLI 50', tipo: 1, id_remito_cajones_item: 10, Productoid: 2026, cantidad_check_chofer: 5 },
          { id_remito_cajones: 1, id_etapa: 'E1', lugar_entrega: 'CAPILLA', id_cliente: 50, cliente_nombre: 'CLI 50', tipo: 1, id_remito_cajones_item: 11, Productoid: 3871, cantidad_check_chofer: 2 },
          { id_remito_cajones: 2, id_etapa: 'E1', lugar_entrega: 'CAPILLA', id_cliente: 50, cliente_nombre: 'CLI 50', tipo: 2, id_remito_cajones_item: 12, Productoid: 2026, cantidad_check_chofer: 3 },
          { id_remito_cajones: 2, id_etapa: 'E1', lugar_entrega: 'CAPILLA', id_cliente: 50, cliente_nombre: 'CLI 50', tipo: 2, id_remito_cajones_item: 13, Productoid: 3871, cantidad_check_chofer: 4 }
        ]
      ])
      .mockResolvedValueOnce([[{ Id_cliente: 50, estado: 'ABIERTO' }]]);

    const getRes = await request(app)
      .get('/api/hojas-ruta/2140486/retornables?lugar=CAPILLA')
      .set('x-user-email', CHOFER.email);
    expect(getRes.status).toBe(200);
    expect(getRes.body.items[0].diferencia_cajones).toBe(-2);
    expect(getRes.body.items[0].diferencia_pallets).toBe(2);
    expect(getRes.body.informes_clientes).toHaveLength(1);

    // Validaciones 400/404/500
    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER.email).send({ items: [{ Id_etapa: 'E1', cajones_entregados: -1 }] })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER.email).send({ items: [{ cajones_entregados: 1 }] })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]);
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
    pool.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER.email).send({
      lugar: 'CAPILLA',
      items: [{ Id_etapa: 'E1', id_cliente: 50, Cliente: 'CLI 50', cajones_entregados: 4, pallets_entregados: 1, cajones_devueltos: 2, pallets_devueltos: 0, id_item_cajones_devolucion: 12 }]
    })).status).toBe(200);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta/999/retornables').set('x-user-email', CHOFER.email)).status).toBe(404);
    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]).mockRejectedValueOnce(new Error('ret fail'));
    expect((await request(app).get('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER.email)).status).toBe(500);
    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/999/retornables').set('x-user-email', CHOFER.email).send({ items: [] })).status).toBe(404);
    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER.email).send({ items: [] })).status).toBe(400);

    // Fallback sin org en findHojaRutaHeader y txId inválido
    const prevFb = process.env.ALLOW_UNASSIGNED_HR_FALLBACK;
    process.env.ALLOW_UNASSIGNED_HR_FALLBACK = 'true';
    pool.query.mockResolvedValueOnce([[CHOFER_NO_ORG]]).mockResolvedValueOnce([[]]).mockResolvedValueOnce([[HR_HEADER]]).mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER_NO_ORG.email)).status).toBe(200);
    process.env.ALLOW_UNASSIGNED_HR_FALLBACK = prevFb || 'false';

    pool.query.mockResolvedValueOnce([[CHOFER]]);
    expect((await request(app).get('/api/hojas-ruta/0/retornables').set('x-user-email', CHOFER.email)).status).toBe(404);
  });

  test('GET estado-lugar, POST cerrar-informe (inicial, corrección, faltantes, 409) y POST reabrir-cliente', async () => {
    const mockEstadoQueries = ({ cerrada = false, conFoto = true, cantidadCierres = 0, prevSnap = null } = {}) => {
      pool.query
        .mockResolvedValueOnce([[CHOFER]])
        .mockResolvedValueOnce([[{ ...HR_HEADER, estado_cierre: cerrada ? 'CERRADA' : 'PENDIENTE' }]])
        // computeEstadoLugarData: cierre, novData (3), ret (2), remitos, firmas, informes
        .mockResolvedValueOnce([[{ estado: cerrada ? 'CERRADA' : 'PENDIENTE' }]])
        .mockResolvedValueOnce([[{ Id_etapa: 'E1', Lugar_de_Entrega: 'CAPILLA', Id_cliente: 50, Codigo_Cliente: 'C50', Cliente: 'CLI 50' }]])
        .mockResolvedValueOnce([[{ NovedadId: 1, Id_cliente: 50, Productoid: 10, Producto: 'Pan', Cantidad: 2, codigo_motivo_dif: 11, Tipo: 'DEVOLUCION', fecha_vencimiento: '2027-01-10' }]])
        .mockResolvedValueOnce([[]])
        .mockResolvedValueOnce([[{ Transaccionid: 2140486, Id_etapa: 'E1', Lugar_de_Entrega: 'CAPILLA', id_cliente: 50, Cliente: 'CLI 50' }]])
        .mockResolvedValueOnce([[{ id_remito_cajones: 1, id_etapa: 'E1', lugar_entrega: 'CAPILLA', id_cliente: 50, cliente_nombre: 'CLI 50', tipo: 1, Productoid: 2026, cantidad_check_chofer: 4 }]])
        .mockResolvedValueOnce([[{ Id_etapa: 'E1', Id_cliente: 50, Id_transaccion_remito: 500, Numeroremito: 'R-500' }]])
        .mockResolvedValueOnce(conFoto ? [[{ Id_remito_firmado: 7, Id_etapa: 'E1', Id_cliente: 50, Id_transaccion_remito: 500, Nro_remito: 'R-500', Firmado_cliente: 1, Firmado_distribuidor: 0 }]] : [[]])
        .mockResolvedValueOnce(cantidadCierres > 0 ? [[{ Id_cliente: 50, estado: 'ABIERTO', cantidad_cierres: cantidadCierres, ultimo_snapshot_json: prevSnap }]] : [[]]);
    };

    // GET estado-lugar con foto faltante
    mockEstadoQueries({ conFoto: false });
    const estRes = await request(app).get('/api/hojas-ruta/2140486/estado-lugar?lugar=CAPILLA').set('x-user-email', CHOFER.email);
    expect(estRes.status).toBe(200);
    expect(estRes.body.remitos_sin_foto_mensajes).toEqual(['Falta fotografía de Remito R-500']);

    // POST cerrar-informe 409 si HR cerrada en planta
    mockEstadoQueries({ cerrada: true });
    expect((await request(app).post('/api/hojas-ruta/2140486/cerrar-informe').set('x-user-email', CHOFER.email).send({ lugar: 'CAPILLA' })).status).toBe(409);

    // POST cerrar-informe 400 si falta foto
    mockEstadoQueries({ conFoto: false });
    const missRes = await request(app).post('/api/hojas-ruta/2140486/cerrar-informe').set('x-user-email', CHOFER.email).send({ lugar: 'CAPILLA' });
    expect(missRes.status).toBe(400);
    expect(missRes.body.error).toContain('Falta fotografía de Remito R-500');

    // POST cerrar-informe corrección tras reapertura + email enviado
    const prevSnap = JSON.stringify({
      Cliente: 'CLI 50',
      retornables: { cajones_entregados: 2, cajones_devueltos: 1, pallets_entregados: 0, pallets_devueltos: 0 },
      novedades: [],
      firmas: []
    });
    mockEstadoQueries({ conFoto: true, cantidadCierres: 1, prevSnap });
    const connClose = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn().mockResolvedValue([{ affectedRows: 1 }])
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connClose));
    pool.query
      .mockResolvedValueOnce([[{ Organizacionid: 1, Nombre: 'Operador A', email_resuelto: 'op@cliente.com' }]])
      .mockResolvedValueOnce([[{ valor: 'bcc@donyeyo.com.ar' }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);
    emailService.sendInformeCierreEmail.mockResolvedValueOnce({ sent: true, simulatedTest: false });

    const closeOk = await request(app).post('/api/hojas-ruta/2140486/cerrar-informe').set('x-user-email', CHOFER.email).send({ lugar: 'CAPILLA' });
    expect(closeOk.status).toBe(200);
    expect(closeOk.body.es_correccion).toBe(true);
    expect(closeOk.body.email_result.sent).toBe(true);

    // POST reabrir-cliente: 400, 404, 409, 200
    pool.query.mockResolvedValueOnce([[CHOFER]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/reabrir-cliente').set('x-user-email', CHOFER.email).send({ lugar: 'CAPILLA', id_cliente: 0 })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/reabrir-cliente').set('x-user-email', CHOFER.email).send({ lugar: 'CAPILLA', id_cliente: 50 })).status).toBe(404);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[{ ...HR_HEADER, estado_cierre: 'CERRADA' }]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/reabrir-cliente').set('x-user-email', CHOFER.email).send({ lugar: 'CAPILLA', id_cliente: 50 })).status).toBe(409);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({ query: jest.fn().mockResolvedValue([{ affectedRows: 1 }]) }));
    expect((await request(app).post('/api/hojas-ruta/2140486/reabrir-cliente').set('x-user-email', CHOFER.email).send({ lugar: 'CAPILLA', id_cliente: 50 })).status).toBe(200);

    // Cobertura adicional: getEstadoLugar 404/500, reabrir 500, cerrarInforme sin mail/con error mail/404/500/diff completo
    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta/999/estado-lugar').set('x-user-email', CHOFER.email)).status).toBe(404);
    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]).mockRejectedValueOnce(new Error('est err'));
    expect((await request(app).get('/api/hojas-ruta/2140486/estado-lugar?lugar=CAPILLA').set('x-user-email', CHOFER.email)).status).toBe(500);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]);
    withAuditConnection.mockRejectedValueOnce(new Error('reopen err'));
    expect((await request(app).post('/api/hojas-ruta/2140486/reabrir-cliente').set('x-user-email', CHOFER.email).send({ lugar: 'CAPILLA', id_cliente: 50 })).status).toBe(500);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/999/cerrar-informe').set('x-user-email', CHOFER.email).send({ lugar: 'CAPILLA' })).status).toBe(404);

    // cerrarInforme con diff completo (cajones, pallets, novedades, firmas) y fallo de correo (no bloquea cierre)
    const fullPrevSnap = JSON.stringify({
      Cliente: 'CLI 50',
      retornables: { cajones_entregados: 1, cajones_devueltos: 2, pallets_entregados: 3, pallets_devueltos: 4 },
      novedades: [{ Productoid: 1, codigo_motivo_dif: 2, Cantidad: 1 }],
      firmas: [{ Nro_remito: 'R-OLD', Firmado_cliente: false, Firmado_distribuidor: true }]
    });
    mockEstadoQueries({ conFoto: true, cantidadCierres: 2, prevSnap: fullPrevSnap });
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connClose));
    pool.query
      .mockRejectedValueOnce(new Error('dest fail'))
      .mockRejectedValueOnce(new Error('cfg fail'));
    emailService.sendInformeCierreEmail.mockRejectedValueOnce(new Error('smtp down'));
    const closeMailErr = await request(app).post('/api/hojas-ruta/2140486/cerrar-informe').set('x-user-email', CHOFER.email).send({ lugar: 'CAPILLA', clientes_ids: [50] });
    expect(closeMailErr.status).toBe(200);
    expect(closeMailErr.body.email_result.sent).toBe(false);

    // cerrarInforme con prevSnap corrupto + tx rollback
    mockEstadoQueries({ conFoto: true, cantidadCierres: 1, prevSnap: '{bad-json' });
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connClose));
    pool.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]);
    emailService.sendInformeCierreEmail.mockResolvedValueOnce({ sent: false, skipped: true });
    expect((await request(app).post('/api/hojas-ruta/2140486/cerrar-informe').set('x-user-email', CHOFER.email).send({ lugar: 'CAPILLA' })).status).toBe(200);

    // cerrarInforme con clientes_ids que no matchea -> 400
    mockEstadoQueries({ conFoto: true });
    expect((await request(app).post('/api/hojas-ruta/2140486/cerrar-informe').set('x-user-email', CHOFER.email).send({ lugar: 'CAPILLA', clientes_ids: [9999] })).status).toBe(400);

    // cerrarInforme tx rollback -> 500
    mockEstadoQueries({ conFoto: true });
    const connCloseFail = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn().mockRejectedValueOnce(new Error('close tx fail'))
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connCloseFail));
    expect((await request(app).post('/api/hojas-ruta/2140486/cerrar-informe').set('x-user-email', CHOFER.email).send({ lugar: 'CAPILLA' })).status).toBe(500);
    expect(connCloseFail.rollback).toHaveBeenCalled();

    // Retornables: cabecera existente, línea existente (qty 0 y >0) y rollback
    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]);
    const connRetEx = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn(async (sql) => {
        if (sql.includes('SELECT id_remito_cajones')) return [[{ id_remito_cajones: 5 }]];
        if (sql.includes('SELECT id_remito_cajones_item')) return [[{ id_remito_cajones_item: 88 }]];
        return [{ affectedRows: 1 }];
      })
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connRetEx));
    pool.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER.email).send({
      items: [{ Id_etapa: 'E1', cajones_entregados: 0, pallets_entregados: 0, cajones_devueltos: 0, pallets_devueltos: 0, id_remito_entrega: 5, id_remito_devolucion: 6, id_item_pallets_devolucion: 99 }]
    })).status).toBe(200);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]);
    const connRetFail = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn().mockRejectedValueOnce(new Error('ret tx fail'))
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connRetFail));
    expect((await request(app).post('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER.email).send({
      items: [{ Id_etapa: 'E1', cajones_entregados: 1 }]
    })).status).toBe(500);
    expect(connRetFail.rollback).toHaveBeenCalled();

    // getProductosCliente sin id_cliente ni cliente_codigo
    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]).mockResolvedValueOnce([[]]);
    finnegansService.getProductsByClientCode.mockResolvedValueOnce({ source: 'local_fallback', warning: 'w', productos: [] });
    expect((await request(app).get('/api/hojas-ruta/2140486/productos-cliente').set('x-user-email', CHOFER.email)).status).toBe(200);

    // queryNovedadesData sin lugar + valores null
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[{ Id_etapa: null, Lugar_de_Entrega: null, Id_cliente: null, Codigo_Cliente: null, Cliente: null }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email)).status).toBe(200);

    // Ramas extra de computeEstadoLugarData / buildSnapshotDiff (sin lugar, sin remito/nro, sin retornables, múltiples firmas, fecha_vencimiento)
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ Id_etapa: 'E1', Lugar_de_Entrega: '', Id_cliente: 50, Cliente: null }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([
        [
          { Id_etapa: 'E1', Id_cliente: 50, Id_transaccion_remito: 500, Numeroremito: null },
          { Id_etapa: 'E1', Id_cliente: 50, Id_transaccion_remito: 500, Numeroremito: null },
          { Id_etapa: 'E1', Id_cliente: 50, Id_transaccion_remito: 501, Numeroremito: 'R-501' }
        ]
      ])
      .mockResolvedValueOnce([
        [
          { Id_remito_firmado: 1, Id_etapa: 'E1', Id_cliente: 50, Id_transaccion_remito: 500, Nro_remito: null, Firmado_cliente: 0, Firmado_distribuidor: 0 },
          { Id_remito_firmado: 2, Id_etapa: 'E1', Id_cliente: 50, Id_transaccion_remito: null, Nro_remito: 'r-501', Firmado_cliente: 1, Firmado_distribuidor: 1 }
        ]
      ])
      .mockResolvedValueOnce([[{ Id_cliente: 50, estado: 'ABIERTO', cantidad_cierres: 1, ultimo_snapshot_json: '{}' }]]);
    const estFull = await request(app).get('/api/hojas-ruta/2140486/estado-lugar').set('x-user-email', CHOFER.email);
    expect(estFull.status).toBe(200);
    expect(estFull.body.remitos_sin_foto_mensajes).toEqual([]);

    // cerrarInforme sin lugar + prevSnap con cambios idénticos (rama no-diff) + opRows sin email
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ Id_etapa: 'E1', Lugar_de_Entrega: '', Id_cliente: 50, Cliente: 'CLI 50' }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ Id_cliente: 50, estado: 'ABIERTO', cantidad_cierres: 1, ultimo_snapshot_json: JSON.stringify({ retornables: {}, novedades: [], firmas: [] }) }]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connClose));
    pool.query.mockResolvedValueOnce([[{ Organizacionid: 1, Nombre: null, email_resuelto: null }]]).mockResolvedValueOnce([[{ valor: '' }]]);
    emailService.sendInformeCierreEmail.mockResolvedValueOnce({ sent: false, skipped: true });
    expect((await request(app).post('/api/hojas-ruta/2140486/cerrar-informe').set('x-user-email', CHOFER.email).send({ lugar: 'CAPILLA' })).status).toBe(200);

    // guardarNovedades con Cantidad string inválida, DEVOLUCION con fecha inválida, Tipo inválido y deleted_ids vacíos
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[{ codigo: 2, descripcion: 'F', tipo_novedad: 'ENTREGA' }, { codigo: 11, descripcion: 'D', tipo_novedad: 'DEVOLUCION' }]])
      .mockResolvedValueOnce([[{ Operacionitemid_remito: 701, Id_etapa: 'E1', Lugar_de_Entrega: 'CAPILLA', Id_transaccion_remito: 501, Numeroremito: 'R-501', Id_cliente: 50, Productoid: 10 }]])
      .mockResolvedValueOnce([[{ Id_etapa: 'E1', Lugar_de_Entrega: 'CAPILLA' }]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({
      novedades: [{ Productoid: 10, Cantidad: '1', codigo_motivo_dif: 11, fecha_vencimiento: '2027-02-30' }],
      deleted_ids: []
    })).status).toBe(400);

    // Zod rechaza novedades no-array antes de entrar al controlador
    pool.query.mockResolvedValueOnce([[CHOFER]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({
      novedades: 'not-array',
      deleted_ids: []
    })).status).toBe(400);

    // Ramas extra: getLugaresByTransaccion con nulos, queryNovedadesData ensureCliente con 2da coincidencia, cerrarInforme con HR null/email nulo, buildSnapshotDiff sin prevSnap
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[{ lugar: 'L0', total_clientes: null, clientes_preview: null, total_remitos: null, total_novedades: null, total_retornables: null, total_firmas: null }]]);
    expect((await request(app).get('/api/hojas-ruta/2140486/lugares').set('x-user-email', CHOFER.email)).status).toBe(200);

    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[{ Id_etapa: null, Lugar_de_Entrega: 'L1', Id_cliente: 50, Codigo_Cliente: 'C50', Cliente: 'CLI 50' }]])
      .mockResolvedValueOnce([[{ NovedadId: 1, Id_cliente: 50, Codigo_Cliente: 'C50', Cliente: 'CLI 50', Lugar_de_Entrega: 'L1', Productoid: 10, Cantidad: 1, codigo_motivo_dif: 2, Tipo: 'ENTREGA' }]])
      .mockResolvedValueOnce([[{ Operacionitemid_remito: 709, Id_etapa: 'E9', Lugar_de_Entrega: 'L1', Id_transaccion_remito: 600, Numeroremito: 'R-600', Id_cliente: 50, Productoid: 10, Cantidad: 2 }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta/2140486/novedades?lugar=L1').set('x-user-email', CHOFER.email)).status).toBe(200);

    // guardarNovedades: Cantidad null, motivo con tipo inválido, deleted_ids con no-enteros, Operacionitemid_remito inexistente, fallback itemsByClientProd
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[HR_HEADER]])
      .mockResolvedValueOnce([[{ codigo: 2, descripcion: 'F', tipo_novedad: 'ENTREGA' }, { codigo: 9, descripcion: 'X', tipo_novedad: '' }]])
      .mockResolvedValueOnce([[{ Operacionitemid_remito: 701, Id_etapa: 'E1', Lugar_de_Entrega: 'OTRO', Id_transaccion_remito: 501, Numeroremito: 'R-501', Id_cliente: 50, Productoid: 10 }]])
      .mockResolvedValueOnce([[{ Id_etapa: 'E1', Lugar_de_Entrega: 'CAPILLA' }]]);
    const connEx = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn().mockResolvedValue([{ affectedRows: 1, insertId: 1 }])
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connEx));
    pool.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/novedades').set('x-user-email', CHOFER.email).send({
      lugar: 'CAPILLA',
      novedades: [
        { Productoid: 10, Cantidad: -1, codigo_motivo_dif: 2, Id_cliente: 50, Tipo: 'INVALIDO', Operacionitemid_remito: 99999, Id_transaccion_remito: 501, Numeroremito: 'R-501' }
      ],
      deleted_ids: [0, -1, 'x']
    })).status).toBe(200);

    // guardarRetornables con nulls y upsert linea 0 inexistente
    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[HR_HEADER]]);
    const connRet0 = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn(async (sql) => {
        if (sql.includes('SELECT id_remito_cajones_item')) return [[]];
        if (sql.includes('SELECT id_remito_cajones')) return [[{ id_remito_cajones: 7 }]];
        return [{ insertId: 7, affectedRows: 1 }];
      })
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connRet0));
    pool.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]);
    expect((await request(app).post('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER.email).send({
      items: [{ Id_etapa: 'E2', cajones_entregados: 0, pallets_entregados: 0, cajones_devueltos: 0, pallets_devueltos: 0, id_remito_entrega: 7 }]
    })).status).toBe(200);

    // queryRetornablesGrouped con Productoid desconocido y tipo desconocido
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
      ])
      .mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/hojas-ruta/2140486/retornables').set('x-user-email', CHOFER.email)).status).toBe(200);
  });
});
