jest.mock('../config/db', () => ({
  pool: { query: jest.fn() },
  withAuditConnection: jest.fn()
}));

jest.mock('../services/sharepointService', () => ({
  generateFileName: jest.fn(() => 'FOTO_TEST.jpg'),
  uploadToSharePoint: jest.fn().mockResolvedValue({
    success: true,
    isRemote: true,
    url: 'https://donyeyo.sharepoint.com/FOTO_TEST.jpg'
  }),
  downloadFromSharePoint: jest.fn().mockResolvedValue({
    ok: false,
    error: 'No configurado en mock'
  })
}));

const fs = require('fs');
const request = require('supertest');
const { pool, withAuditConnection } = require('../config/db');
const SharePointService = require('../services/sharepointService');
const app = require('../app');
const { uploadFoto, signFotoUrl, signFirmaUrl } = require('../controllers/remitosController');

const CHOFER_USER = {
  id: 3,
  email: 'chofer@donyeyo.com.ar',
  nombre: 'Chofer Test',
  rol: 'chofer',
  organizacion_id: 406,
  codigo_chofer: '2022',
  activo: 1
};

describe('RemitosController', () => {
  test('GET /api/remitos/buscar valida código, 404 y retorna remito con ejemplares', async () => {
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const badReq = await request(app)
      .get('/api/remitos/buscar')
      .set('x-user-email', CHOFER_USER.email);
    expect(badReq.status).toBe(400);

    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[]]);
    const notFound = await request(app)
      .get('/api/remitos/buscar?q=999999')
      .set('x-user-email', CHOFER_USER.email);
    expect(notFound.status).toBe(404);

    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([
        [
          {
            Id_transaccion_remito: 777,
            Fecha: '2026-11-30',
            Organizacioniddestinatarioremito: 329,
            ClienteCodigo: '329',
            ClienteNombre: 'BRANDING',
            Numeroremito: 'R-0050-0001'
          }
        ]
      ])
      .mockResolvedValueOnce([
        [
          {
            id: 1,
            id_transaccion_remito: 777,
            ejemplar: 'TRIPLICADO',
            firmado_cliente: 1,
            firmado_intermediario: 1,
            no_firmado: 0,
            firma_digital_base64: 'data:image/png;base64,AAA',
            firma_receptor_aclaracion: 'Juan',
            firma_receptor_dni: '30111222'
          }
        ]
      ]);

    const okRes = await request(app)
      .get('/api/remitos/buscar?comprobante=R-0050-0001')
      .set('x-user-email', CHOFER_USER.email);
    expect(okRes.status).toBe(200);
    expect(okRes.body.remito.estado_firma).toBe('FIRMADO_AMBOS');
    expect(okRes.body.remito.ejemplares[0].firma_digital_base64).toBe('data:image/png;base64,AAA');
  });

  test('GET /api/remitos/mis-remitos filtra por lugar (actual + pendientes anteriores) y modo legacy', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([
        [
          { Id_transaccion_remito: 100, Fecha: '2026-11-30', Numeroremito: 'R-100', en_viaje_actual: 1, HojaRutaTransaccionId: 2140486, Hoja_de_ruta: '25952' },
          { Id_transaccion_remito: 90, Fecha: '2026-11-20', Numeroremito: 'R-090', en_viaje_actual: 0, HojaRutaTransaccionId: 2140000, Hoja_de_ruta: '25900' },
          { Id_transaccion_remito: 80, Fecha: '2026-11-18', Numeroremito: 'R-080', en_viaje_actual: 0, HojaRutaTransaccionId: 2139999, Hoja_de_ruta: '25899' }
        ]
      ])
      .mockResolvedValueOnce([
        [
          // R-090 sigue PENDIENTE (sin filas en APP_REMITO_EJEMPLARES -> debe incluirse como viaje anterior)
          // R-080 ya tiene registro firmado -> completo (debe filtrarse si es de viaje anterior)
          { id: 2, id_transaccion_remito: 80, ejemplar: 'ORIGINAL', firmado_cliente: 1, firmado_intermediario: 1, no_firmado: 0 }
        ]
      ]);

    const resLugar = await request(app)
      .get('/api/remitos/mis-remitos?transaccion_id=2140486&lugar=BULNES&q=R-')
      .set('x-user-email', CHOFER_USER.email);

    expect(resLugar.status).toBe(200);
    expect(resLugar.body.remitos.map((r) => r.id)).toEqual([100, 90]);

    // Modo legacy sin lugar ni hoja fija (devuelve vacío si el chofer no tiene HRs)
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[]]);
    const emptyDriver = await request(app)
      .get('/api/remitos/mis-remitos')
      .set('x-user-email', CHOFER_USER.email);
    expect(emptyDriver.status).toBe(200);
    expect(emptyDriver.body.remitos).toEqual([]);
  });

  test('GET /api/remitos/viajes retorna métricas de viajes', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, nro_hoja_ruta: '25952', total_remitos: 4 }]]);

    const res = await request(app)
      .get('/api/remitos/viajes?n_viajes=4')
      .set('x-user-email', CHOFER_USER.email);
    expect(res.status).toBe(200);
    expect(res.body.viajes).toHaveLength(1);
  });

  test('PUT /api/remitos/:id/control valida ejemplares/firmantes y persiste multi-ejemplar con db_warning opcional', async () => {
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const emptyEj = await request(app)
      .put('/api/remitos/777/control')
      .set('x-user-email', CHOFER_USER.email)
      .send({});
    expect(emptyEj.status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const noSigner = await request(app)
      .put('/api/remitos/777/control')
      .set('x-user-email', CHOFER_USER.email)
      .send({ ejemplares: [{ ejemplar: 'ORIGINAL' }] });
    expect(noSigner.status).toBe(400);

    // 404 si remito no existe en DB
    const conn404 = {
      beginTransaction: jest.fn(),
      rollback: jest.fn(),
      commit: jest.fn(),
      query: jest.fn().mockResolvedValueOnce([[]])
    };
    withAuditConnection.mockImplementation(async (_u, fn) => fn(conn404));
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const res404 = await request(app)
      .put('/api/remitos/999/control')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        firmado_cliente: true,
        foto_url: '/uploads/f404.jpg',
        firma_digital_base64: 'data:image/png;base64,AAA',
        firma_receptor_dni: '30111222'
      });
    expect(res404.status).toBe(404);

    // 200 multi-ejemplar con REMITOS_FIRMADOS mismatch warning
    const connOk = {
      beginTransaction: jest.fn(),
      rollback: jest.fn(),
      commit: jest.fn(),
      query: jest.fn(async (sql) => {
        if (sql.includes('FROM REMITO WHERE')) return [[{ Id_transaccion_remito: 777, Numeroremito: 'R-777' }]];
        if (sql.includes('FROM HOJA_RUTA_ITEM_REMITO')) return [[{ Id_etapa: '2140486-329' }]];
        if (sql.includes('FROM REMITOS_FIRMADOS')) return [[]];
        if (sql.includes('INSERT INTO REMITOS_FIRMADOS')) {
          const e = new Error('Incorrect integer value Id_etapa');
          e.errno = 1366;
          throw e;
        }
        return [{ affectedRows: 1 }];
      })
    };
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connOk));
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);

    const okControl = await request(app)
      .put('/api/remitos/777/control')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        ejemplares: [
          {
            ejemplar: 'TRIPLICADO',
            firmado_cliente: true,
            firmado_intermediario: false,
            no_firmado: false,
            firma_digital_base64: 'data:image/png;base64,ABC',
            firma_receptor_aclaracion: 'Pedro',
            firma_receptor_dni: '20123456',
            foto_url: '/uploads/f1.jpg'
          },
          {
            ejemplar: 'CUATRIPLICADO',
            firmado_cliente: false,
            firmado_intermediario: true,
            no_firmado: false,
            firma_digital_base64: 'data:image/png;base64,DEF',
            firma_receptor_dni: '20999888',
            foto_url: '/uploads/f2.jpg'
          }
        ]
      });
    expect(okControl.status).toBe(200);
    expect(okControl.body.remito.estado_firma).toBe('FIRMADO_AMBOS');
    expect(okControl.body.db_warning).toContain('APP_REMITO_EJEMPLARES');
  });

  test('POST /api/remitos/upload-foto y /sync-offline', async () => {
    jest.spyOn(fs, 'renameSync').mockImplementation(() => {});
    const res400 = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await uploadFoto({ user: CHOFER_USER, body: {}, file: null }, res400);
    expect(res400.status).toHaveBeenCalledWith(400);

    const resOk = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await uploadFoto(
      {
        user: CHOFER_USER,
        body: { remito_id: 777, comprobante: 'R-777', ejemplar: 'ORIGINAL' },
        file: { path: '/tmp/up.jpg', originalname: 'up.jpg', size: 20480 }
      },
      resOk
    );
    expect(resOk.json).toHaveBeenCalledWith(
      expect.objectContaining({
        ok: true,
        foto: expect.objectContaining({ fileName: 'FOTO_TEST.jpg', sizeKb: 20 })
      })
    );

    // sync-offline
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const badSync = await request(app)
      .post('/api/remitos/sync-offline')
      .set('x-user-email', CHOFER_USER.email)
      .send({ items: [] });
    expect(badSync.status).toBe(400);

    const connSync = {
      beginTransaction: jest.fn(),
      rollback: jest.fn(),
      commit: jest.fn(),
      query: jest.fn(async (sql) => {
        if (sql.includes('FROM REMITO WHERE')) return [[{ Id_transaccion_remito: 777, Numeroremito: 'R-777' }]];
        return [{ affectedRows: 1 }];
      })
    };
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connSync));
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);

    const okSync = await request(app)
      .post('/api/remitos/sync-offline')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        items: [
          {
            remito_id: 777,
            firmado_cliente: true,
            foto_url: '/uploads/sync.jpg',
            firma_digital_base64: 'data:image/png;base64,SYNC',
            firma_receptor_dni: '30555666'
          },
          { remito_id: 778, ejemplares: [] }
        ]
      });
    expect(okSync.status).toBe(200);
    expect(okSync.body.procesados).toBe(1);
    expect(okSync.body.errores).toHaveLength(1);
  });
});

describe('RemitosController - ramas extendidas', () => {
  test('buscarRemito 500 y getMisRemitos con hoja_ruta, transaccion_id sin lugar y admin general', async () => {
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockRejectedValueOnce(new Error('search fail'));
    expect((await request(app).get('/api/remitos/buscar?q=123').set('x-user-email', CHOFER_USER.email)).status).toBe(500);

    // hoja_ruta filtro
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/remitos/mis-remitos?hoja_ruta=HR-25952').set('x-user-email', CHOFER_USER.email)).status).toBe(200);

    // transaccion_id sin lugar
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/remitos/mis-remitos?transaccion_id=2140486').set('x-user-email', CHOFER_USER.email)).status).toBe(200);

    // chofer sin organizacion_id ni filtros -> consulta recentHrs
    const unmappedAll = { id: 5, email: 'unmapped2@donyeyo.com.ar', rol: 'chofer', organizacion_id: null, activo: 1 };
    pool.query
      .mockResolvedValueOnce([[unmappedAll]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486 }]])
      .mockResolvedValueOnce([
        [
          { Id_transaccion_remito: 201, Fecha: '2026-11-29', Numeroremito: 'R-201', Firmado_cliente: 1, Firmado_distribuidor: 0 },
          { Id_transaccion_remito: 202, Fecha: '2026-11-29', Numeroremito: 'R-202', Firmado_cliente: 0, Firmado_distribuidor: 1 },
          { Id_transaccion_remito: 203, Fecha: '2026-11-29', Numeroremito: 'R-203', Firmado_cliente: 1, Firmado_distribuidor: 1 },
          { Id_transaccion_remito: 204, Fecha: '2026-11-29', Numeroremito: 'R-204', Firmado_cliente: 0, Firmado_distribuidor: 0 }
        ]
      ])
      .mockResolvedValueOnce([[]]);
    const resRecent = await request(app).get('/api/remitos/mis-remitos').set('x-user-email', unmappedAll.email);
    expect(resRecent.status).toBe(200);
    expect(resRecent.body.remitos.map((r) => r.estado_firma)).toEqual([
      'PENDIENTE',
      'FIRMADO_AMBOS',
      'FIRMADO_INTERMEDIARIO',
      'FIRMADO_CLIENTE'
    ]);

    // getMisRemitos error 500
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockRejectedValueOnce(new Error('mis-remitos err'));
    expect((await request(app).get('/api/remitos/mis-remitos?lugar=X').set('x-user-email', CHOFER_USER.email)).status).toBe(500);

    // getViajes sin org y error 500
    const unmapped = { id: 4, email: 'u@donyeyo.com.ar', rol: 'chofer', organizacion_id: null, activo: 1 };
    pool.query.mockResolvedValueOnce([[unmapped]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/remitos/viajes').set('x-user-email', unmapped.email)).status).toBe(200);

    pool.query.mockResolvedValueOnce([[CHOFER_USER]]).mockRejectedValueOnce(new Error('viajes err'));
    expect((await request(app).get('/api/remitos/viajes').set('x-user-email', CHOFER_USER.email)).status).toBe(500);
  });

  test('saveControl cubre validaciones ejemplar inválido/duplicado, update REMITOS_FIRMADOS existente, rollback 500, uploadFoto 500 y syncOffline 500', async () => {
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    expect((await request(app).put('/api/remitos/777/control').set('x-user-email', CHOFER_USER.email).send({ ejemplares: [{ ejemplar: 'INVALIDO', firmado_cliente: true }] })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    expect((await request(app).put('/api/remitos/777/control').set('x-user-email', CHOFER_USER.email).send({
      ejemplares: [
        { ejemplar: 'ORIGINAL', firmado_cliente: true },
        { ejemplar: 'ORIGINAL', firmado_intermediario: true }
      ]
    })).status).toBe(400);

    // Update REMITOS_FIRMADOS existente + NO_FIRMADO
    const connRfUpd = {
      beginTransaction: jest.fn(),
      rollback: jest.fn(),
      commit: jest.fn(),
      query: jest.fn(async (sql) => {
        if (sql.includes('FROM REMITO WHERE')) return [[{ Id_transaccion_remito: 777, Numeroremito: 'R-777' }]];
        if (sql.includes('FROM HOJA_RUTA_ITEM_REMITO')) return [[{ Id_etapa: '100' }]];
        if (sql.includes('FROM REMITOS_FIRMADOS')) return [[{ Id_remito_firmado: 55 }]];
        return [{ affectedRows: 1 }];
      })
    };
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connRfUpd));
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const resNoFirm = await request(app)
      .put('/api/remitos/777/control')
      .set('x-user-email', CHOFER_USER.email)
      .send({ estado_firma: 'NO_FIRMADO', ejemplar: 'ORIGINAL' });
    expect(resNoFirm.status).toBe(200);
    expect(resNoFirm.body.remito.estado_firma).toBe('NO_FIRMADO');

    // Rollback 500
    const connSaveFail = {
      beginTransaction: jest.fn(),
      rollback: jest.fn(),
      commit: jest.fn(),
      query: jest.fn().mockRejectedValueOnce(new Error('save fail'))
    };
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connSaveFail));
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    expect(
      (
        await request(app)
          .put('/api/remitos/777/control')
          .set('x-user-email', CHOFER_USER.email)
          .send({
            firmado_cliente: true,
            foto_url: '/uploads/err.jpg',
            firma_digital_base64: 'data:image/png;base64,ERR',
            firma_receptor_dni: '30111222'
          })
      ).status
    ).toBe(500);
    expect(connSaveFail.rollback).toHaveBeenCalled();

    // uploadFoto error 500
    jest.spyOn(fs, 'renameSync').mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    const resUpErr = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await uploadFoto(
      { user: CHOFER_USER, body: {}, file: { path: '/tmp/x', originalname: 'x.jpg', size: 1024 } },
      resUpErr
    );
    expect(resUpErr.status).toHaveBeenCalledWith(500);

    // syncOffline catch por item
    withAuditConnection.mockRejectedValueOnce(new Error('item db crash'));
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const syncRes = await request(app)
      .post('/api/remitos/sync-offline')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        items: [
          {
            remito_id: 777,
            firmado_cliente: true,
            foto_url: '/uploads/s.jpg',
            firma_digital_base64: 'data:image/png;base64,S',
            firma_receptor_dni: '30111222'
          }
        ]
      });
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.errores).toHaveLength(1);
  });

  test('control con múltiples ejemplares (campos nulos vs completos) y estado_firma por defecto', async () => {
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Id_transaccion_remito: 778, Numeroremito: null, Fecha: null }]])
      .mockResolvedValueOnce([
        [
          {
            Id_remito_firmado: 1,
            Ejemplar: 'ORIGINAL',
            Firmado_cliente: 1,
            Firmado_distribuidor: 1,
            No_firmado: 0,
            Foto_url: '/u/a.jpg',
            Foto_sharepoint_url: 'https://sp/a.jpg',
            Firma_digital_base64: 'data:img',
            Aclaracion: 'Juan',
            Dni: '123',
            Observaciones: 'Todo ok'
          },
          {
            Id_remito_firmado: 2,
            Ejemplar: 'DUPLICADO',
            Firmado_cliente: 0,
            Firmado_distribuidor: 0,
            No_firmado: 1,
            Foto_url: null,
            Foto_sharepoint_url: null,
            Firma_digital_base64: null,
            Aclaracion: null,
            Dni: null,
            Observaciones: null
          }
        ]
      ]);

    const resGet = await request(app)
      .get('/api/remitos/mis-remitos?transaccion_id=778')
      .set('x-user-email', CHOFER_USER.email);
    expect(resGet.status).toBe(200);

    const connMulti = {
      beginTransaction: jest.fn(),
      rollback: jest.fn(),
      commit: jest.fn(),
      query: jest.fn(async (sql) => {
        if (sql.includes('FROM REMITO WHERE')) return [[{ Id_transaccion_remito: 778, Numeroremito: null }]];
        if (sql.includes('FROM HOJA_RUTA_ITEM_REMITO')) return [[]];
        if (sql.includes('FROM REMITOS_FIRMADOS')) return [[]];
        return [{ affectedRows: 1 }];
      })
    };
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connMulti));
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const resPut = await request(app)
      .put('/api/remitos/778/control')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        ejemplares: [
          {
            ejemplar: 'ORIGINAL',
            firmado_cliente: true,
            observaciones: 'Obs',
            foto_url: '/u/a.jpg',
            foto_sharepoint_url: 'https://sp/a.jpg',
            foto_nombre_archivo: 'a.jpg',
            firma_digital_base64: 'data:img',
            firma_receptor_aclaracion: '  Juan  ',
            firma_receptor_dni: ' 12345678 '
          },
          { ejemplar: 'DUPLICADO', no_firmado: true }
        ]
      });
    expect(resPut.status).toBe(200);

    // Payload legacy estado_firma='FIRMADO_AMBOS' sin ejemplar pero con todos los campos opcionales
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const resLegacyFull = await request(app)
      .put('/api/remitos/778/control')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        estado_firma: 'FIRMADO_AMBOS',
        observaciones: 'Legacy full',
        foto_url: '/u/leg.jpg',
        foto_sharepoint_url: 'https://sp/leg.jpg',
        foto_nombre_archivo: 'leg.jpg',
        firma_digital_base64: 'data:leg',
        firma_receptor_aclaracion: ' Ana ',
        firma_receptor_dni: ' 99887766 '
      });
    expect(resLegacyFull.status).toBe(200);
  });

  test('validación de controles obligatorios (foto, firma, DNI) y desactivación por env vars', async () => {
    const prevPhoto = process.env.REMITO_REQUIRE_PHOTO;
    const prevSig = process.env.REMITO_REQUIRE_SIGNATURE;
    const prevDni = process.env.REMITO_REQUIRE_DNI;

    delete process.env.REMITO_REQUIRE_PHOTO;
    delete process.env.REMITO_REQUIRE_SIGNATURE;
    delete process.env.REMITO_REQUIRE_DNI;

    // Sin firmantes
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    expect(
      (
        await request(app)
          .put('/api/remitos/778/control')
          .set('x-user-email', CHOFER_USER.email)
          .send({ firmado_cliente: false, firmado_intermediario: false })
      ).status
    ).toBe(400);

    // Falta foto
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const noPhoto = await request(app)
      .put('/api/remitos/778/control')
      .set('x-user-email', CHOFER_USER.email)
      .send({ firmado_cliente: true, firma_digital_base64: 'data:sig', firma_receptor_dni: '30111222' });
    expect(noPhoto.status).toBe(400);
    expect(noPhoto.body.error).toMatch(/fotografía/i);

    // Falta firma
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const noSig = await request(app)
      .put('/api/remitos/778/control')
      .set('x-user-email', CHOFER_USER.email)
      .send({ firmado_cliente: true, foto_url: '/u/p.jpg', firma_receptor_dni: '30111222' });
    expect(noSig.status).toBe(400);
    expect(noSig.body.error).toMatch(/firma digital/i);

    // DNI faltante o no numérico
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const badDni = await request(app)
      .put('/api/remitos/778/control')
      .set('x-user-email', CHOFER_USER.email)
      .send({ firmado_cliente: true, foto_url: '/u/p.jpg', firma_digital_base64: 'data:sig', firma_receptor_dni: 'ABC' });
    expect(badDni.status).toBe(400);
    expect(badDni.body.error).toMatch(/DNI/i);

    // Con flags en false permite guardar sin foto/firma/DNI + nuevo payload plano completo
    process.env.REMITO_REQUIRE_PHOTO = 'false';
    process.env.REMITO_REQUIRE_SIGNATURE = 'false';
    process.env.REMITO_REQUIRE_DNI = 'false';

    const connPlano = {
      beginTransaction: jest.fn(),
      rollback: jest.fn(),
      commit: jest.fn(),
      query: jest.fn(async (sql) => {
        if (sql.includes('FROM REMITO WHERE')) return [[{ Id_transaccion_remito: 778, Numeroremito: 'R-778' }]];
        if (sql.includes('FROM HOJA_RUTA_ITEM_REMITO')) return [[]];
        return [{ affectedRows: 1 }];
      })
    };
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connPlano));
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const okFlat = await request(app)
      .put('/api/remitos/778/control')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        firmado_cliente: true,
        firmado_intermediario: true,
        observaciones: 'Recibido completo'
      });
    expect(okFlat.status).toBe(200);
    expect(okFlat.body.remito.estado_firma).toBe('FIRMADO_AMBOS');

    if (prevPhoto === undefined) delete process.env.REMITO_REQUIRE_PHOTO;
    else process.env.REMITO_REQUIRE_PHOTO = prevPhoto;
    if (prevSig === undefined) delete process.env.REMITO_REQUIRE_SIGNATURE;
    else process.env.REMITO_REQUIRE_SIGNATURE = prevSig;
    if (prevDni === undefined) delete process.env.REMITO_REQUIRE_DNI;
    else process.env.REMITO_REQUIRE_DNI = prevDni;
  });

  test('PUT /api/remitos/:id/control soporta múltiples evidencias (hasta REMITO_MAX_EVIDENCIAS)', async () => {
    const prevMax = process.env.REMITO_MAX_EVIDENCIAS;
    process.env.REMITO_MAX_EVIDENCIAS = '4';

    // Array vacío -> 400
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    expect(
      (
        await request(app)
          .put('/api/remitos/778/control')
          .set('x-user-email', CHOFER_USER.email)
          .send({ firmado_cliente: true, evidencias: [] })
      ).status
    ).toBe(400);

    // Excede máximo -> 400
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const overMax = await request(app)
      .put('/api/remitos/778/control')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        firmado_cliente: true,
        evidencias: [{}, {}, {}, {}, {}]
      });
    expect(overMax.status).toBe(400);
    expect(overMax.body.error).toMatch(/máximo de 4/i);

    // Evidencia #2 sin foto -> 400 con detalle de #2
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const missEv2 = await request(app)
      .put('/api/remitos/778/control')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        firmado_cliente: true,
        evidencias: [
          { foto_url: '/u/1.jpg', firma_digital_base64: 'data:s1', firma_receptor_dni: '30111222' },
          { firma_digital_base64: 'data:s2', firma_receptor_dni: '30111223' }
        ]
      });
    expect(missEv2.status).toBe(400);
    expect(missEv2.body.error).toMatch(/evidencia #2/i);

    // 2 evidencias completas -> 200
    const connEv = {
      beginTransaction: jest.fn(),
      rollback: jest.fn(),
      commit: jest.fn(),
      query: jest.fn(async (sql) => {
        if (sql.includes('FROM REMITO WHERE')) return [[{ Id_transaccion_remito: 778, Numeroremito: 'R-778' }]];
        if (sql.includes('FROM HOJA_RUTA_ITEM_REMITO')) return [[]];
        return [{ affectedRows: 1 }];
      })
    };
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connEv));
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const okMultiEv = await request(app)
      .put('/api/remitos/778/control')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        firmado_cliente: true,
        observaciones: 'Dos fojas',
        evidencias: [
          {
            foto_url: '/u/1.jpg',
            firma_digital_base64: 'data:s1',
            firma_receptor_dni: '30111222',
            firma_receptor_aclaracion: 'Juan'
          },
          {
            foto_url: '/u/2.jpg',
            firma_digital_base64: 'data:s2',
            firma_receptor_dni: '28999111',
            firma_receptor_aclaracion: 'Pedro'
          }
        ]
      });
    expect(okMultiEv.status).toBe(200);
    expect(okMultiEv.body.remito.ejemplares).toHaveLength(2);

    if (prevMax === undefined) delete process.env.REMITO_MAX_EVIDENCIAS;
    else process.env.REMITO_MAX_EVIDENCIAS = prevMax;
  });

  test('GET /api/remitos/evidencias/:evidenciaId/foto valida HMAC y resuelve local -> SharePoint -> BD', async () => {
    const { uploadsDir } = require('../middlewares/uploadMiddleware');

    // Firma inválida o expirada -> 403
    const badSig = await request(app).get('/api/remitos/evidencias/15/foto?exp=9999999999&sig=invalida');
    expect(badSig.status).toBe(403);

    const expired = await request(app).get('/api/remitos/evidencias/15/foto?exp=1000&sig=abc');
    expect(expired.status).toBe(403);

    const signedPath = signFotoUrl(15);
    expect(signedPath).toMatch(/^\/api\/remitos\/evidencias\/15\/foto\?exp=\d+&sig=[a-f0-9]+$/);

    // Evidencia inexistente -> 404
    pool.query.mockResolvedValueOnce([[]]);
    const notFound = await request(app).get(signedPath);
    expect(notFound.status).toBe(404);

    // 1. Sirve desde disco local en uploadsDir -> 200
    const existsSpy = jest.spyOn(fs, 'existsSync').mockReturnValue(true);
    const readSpy = jest.spyOn(fs, 'readFileSync').mockReturnValue(Buffer.from('local-jpeg-bytes'));
    pool.query.mockResolvedValueOnce([
      [
        {
          id: 15,
          foto_url: '/uploads/test_local.jpg',
          foto_sharepoint_url: null,
          foto_nombre_archivo: 'test_local.jpg',
          foto_preview_base64: null
        }
      ]
    ]);
    const localRes = await request(app).get(signedPath);
    expect(localRes.status).toBe(200);
    expect(localRes.headers['content-type']).toContain('image/jpeg');
    expect(localRes.body).toEqual(Buffer.from('local-jpeg-bytes'));
    expect(existsSpy).toHaveBeenCalledWith(expect.stringContaining(uploadsDir));

    existsSpy.mockRestore();
    readSpy.mockRestore();

    // 2. No está en disco -> descarga desde SharePoint -> 200
    const existsFalseSpy = jest.spyOn(fs, 'existsSync').mockReturnValue(false);
    SharePointService.downloadFromSharePoint.mockResolvedValueOnce({
      ok: true,
      buffer: Buffer.from('sp-png-bytes'),
      contentType: 'image/png',
      source: 'graph'
    });
    pool.query.mockResolvedValueOnce([
      [
        {
          id: 15,
          foto_url: '/uploads/missing.png',
          foto_sharepoint_url: 'https://donyeyo.sharepoint.com/sites/Adm/Log/missing.png',
          foto_nombre_archivo: 'missing.png',
          foto_preview_base64: null
        }
      ]
    ]);
    const spRes = await request(app).get(signedPath);
    expect(spRes.status).toBe(200);
    expect(spRes.headers['content-type']).toContain('image/png');
    expect(spRes.body).toEqual(Buffer.from('sp-png-bytes'));

    // 3. SharePoint falla -> fallback a foto_preview_base64 en BD -> 200
    SharePointService.downloadFromSharePoint.mockResolvedValueOnce({ ok: false, error: '401' });
    const rawPreview = Buffer.from('preview-jpg-data').toString('base64');
    pool.query.mockResolvedValueOnce([
      [
        {
          id: 15,
          foto_url: '/uploads/missing2.jpg',
          foto_sharepoint_url: null,
          foto_nombre_archivo: 'missing2.jpg',
          foto_preview_base64: `data:image/jpeg;base64,${rawPreview}`
        }
      ]
    ]);
    const dbRes = await request(app).get(signedPath);
    expect(dbRes.status).toBe(200);
    expect(dbRes.headers['content-type']).toContain('image/jpeg');
    expect(dbRes.body).toEqual(Buffer.from('preview-jpg-data'));

    // 4. Ninguna fuente disponible -> 404
    pool.query.mockResolvedValueOnce([
      [
        {
          id: 15,
          foto_url: null,
          foto_sharepoint_url: null,
          foto_nombre_archivo: null,
          foto_preview_base64: null
        }
      ]
    ]);
    const missAll = await request(app).get(signedPath);
    expect(missAll.status).toBe(404);
    existsFalseSpy.mockRestore();

    // 5. Error en BD -> 500
    pool.query.mockRejectedValueOnce(new Error('DB down'));
    const dbErr = await request(app).get(signedPath);
    expect(dbErr.status).toBe(500);
  });

  test('saveControl sanitiza foto_preview_base64, lee archivo local de respaldo y uploadFoto reporta sharepointWarning', async () => {
    const prevStorePhotoDb = process.env.REMITO_STORE_PHOTO_PREVIEW_DB;
    const prevMaxBytes = process.env.REMITO_PHOTO_PREVIEW_MAX_BYTES;
    const prevSpEnabled = process.env.ENABLE_SHAREPOINT_UPLOAD;
    process.env.REMITO_STORE_PHOTO_PREVIEW_DB = 'true';
    process.env.REMITO_PHOTO_PREVIEW_MAX_BYTES = '10000';
    process.env.ENABLE_SHAREPOINT_UPLOAD = 'true';

    const existsSpy = jest.spyOn(fs, 'existsSync').mockReturnValue(true);
    const readSpy = jest
      .spyOn(fs, 'readFileSync')
      .mockImplementationOnce(() => {
        throw new Error('EACCES');
      })
      .mockReturnValue(Buffer.from('local-bytes'));

    const connSave = {
      beginTransaction: jest.fn(),
      rollback: jest.fn(),
      commit: jest.fn(),
      query: jest.fn(async (sql) => {
        if (sql.includes('FROM REMITO WHERE')) return [[{ Id_transaccion_remito: 780, Numeroremito: 'R-780' }]];
        if (sql.includes('FROM HOJA_RUTA_ITEM_REMITO')) return [[]];
        return [{ affectedRows: 1 }];
      })
    };
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connSave));
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);

    const okRes = await request(app)
      .put('/api/remitos/780/control')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        firmado_cliente: true,
        evidencias: [
          {
            foto_url: '/uploads/ev1.jpg',
            foto_preview_base64: 'not-a-valid-data-url',
            firma_digital_base64: 'data:sig',
            firma_receptor_dni: '30111222'
          },
          {
            foto_url: '/uploads/ev2.png',
            foto_nombre_archivo: 'ev2.png',
            foto_preview_base64: `data:image/jpeg;base64,${'A'.repeat(12000)}`,
            firma_digital_base64: 'data:sig2',
            firma_receptor_dni: '30111223'
          },
          {
            foto_url: '/uploads/ev3.webp',
            foto_preview_base64: 'data:image/jpeg;base64,SGVsbG8=',
            firma_digital_base64: 'data:sig3',
            firma_receptor_dni: '30111224'
          }
        ]
      });
    expect(okRes.status).toBe(200);
    existsSpy.mockRestore();
    readSpy.mockRestore();

    // uploadFoto cuando SharePoint falla pero guarda copia local -> incluye sharepointWarning
    jest.spyOn(fs, 'renameSync').mockImplementation(() => {});
    SharePointService.uploadToSharePoint.mockResolvedValueOnce({
      success: false,
      isRemote: false,
      url: '/uploads/FOTO_TEST.jpg',
      error: 'TLS error'
    });
    const jsonMock = jest.fn();
    await uploadFoto(
      {
        user: CHOFER_USER,
        file: { path: '/tmp/u.jpg', originalname: 'foto.jpg', size: 2048 },
        body: { remito_id: 780, comprobante: 'R-780', ejemplar: 'EV_1' }
      },
      { status: jest.fn(() => ({ json: jsonMock })), json: jsonMock }
    );
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        ok: true,
        foto: expect.objectContaining({
          sharepointUploaded: false,
          sharepointWarning: 'TLS error'
        })
      })
    );

    if (prevStorePhotoDb === undefined) delete process.env.REMITO_STORE_PHOTO_PREVIEW_DB;
    else process.env.REMITO_STORE_PHOTO_PREVIEW_DB = prevStorePhotoDb;
    if (prevMaxBytes === undefined) delete process.env.REMITO_PHOTO_PREVIEW_MAX_BYTES;
    else process.env.REMITO_PHOTO_PREVIEW_MAX_BYTES = prevMaxBytes;
    if (prevSpEnabled === undefined) delete process.env.ENABLE_SHAREPOINT_UPLOAD;
    else process.env.ENABLE_SHAREPOINT_UPLOAD = prevSpEnabled;
  });

  test('fetchEjemplaresMap tolera ausencia de columna foto_preview_base64 (ER_BAD_FIELD_ERROR) y buscar expone foto_preview_url', async () => {
    const errCol = new Error("Unknown column 'foto_preview_base64'");
    errCol.code = 'ER_BAD_FIELD_ERROR';

    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Id_transaccion_remito: 779, Numeroremito: 'R-779', Fecha: '2026-12-01' }]])
      .mockRejectedValueOnce(errCol)
      .mockResolvedValueOnce([
        [
          {
            id: 22,
            id_transaccion_remito: 779,
            ejemplar: 'ORIGINAL',
            firmado_cliente: 1,
            firmado_intermediario: 0,
            no_firmado: 0,
            foto_url: '/uploads/f779.jpg'
          }
        ]
      ]);

    const res = await request(app)
      .get('/api/remitos/buscar?q=779')
      .set('x-user-email', CHOFER_USER.email);
    expect(res.status).toBe(200);
    expect(res.body.remito.foto_preview_url).toMatch(/^\/api\/remitos\/evidencias\/22\/foto\?exp=/);
    expect(res.body.remito.evidencias[0].foto_preview_url).toBe(res.body.remito.foto_preview_url);

    // Otro error DB en fetchEjemplaresMap -> 500
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Id_transaccion_remito: 779, Numeroremito: 'R-779', Fecha: '2026-12-01' }]])
      .mockRejectedValueOnce(new Error('Connection lost'));
    const errRes = await request(app)
      .get('/api/remitos/buscar?q=779')
      .set('x-user-email', CHOFER_USER.email);
    expect(errRes.status).toBe(500);
  });

  test('uploadFoto con tipo=firma, proxy /firma, almacenamiento liviano sin base64 en BD y syncOffline synced_remito_ids', async () => {
    const prevStoreSig = process.env.REMITO_STORE_SIGNATURE_DB;
    process.env.REMITO_STORE_SIGNATURE_DB = 'false';

    // 1. uploadFoto con tipo='firma' usa prefijo FIRMA_CHOFER y retorna tipo='firma'
    jest.spyOn(fs, 'renameSync').mockImplementation(() => {});
    SharePointService.generateFileName.mockReturnValueOnce('FIRMA_CHOFER_2022_R-801_20261201.png');
    SharePointService.uploadToSharePoint.mockResolvedValueOnce({
      success: true,
      isRemote: true,
      url: 'https://donyeyo.sharepoint.com/sites/Adm/Logistica/FIRMA_CHOFER_2022_R-801.png'
    });
    const jsonFirmaMock = jest.fn();
    await uploadFoto(
      {
        user: CHOFER_USER,
        file: { path: '/tmp/sig.png', originalname: 'firma.png', size: 4096 },
        body: { remito_id: 801, comprobante: 'R-801', ejemplar: 'EV_1', tipo: 'firma' }
      },
      { status: jest.fn(() => ({ json: jsonFirmaMock })), json: jsonFirmaMock }
    );
    expect(SharePointService.generateFileName).toHaveBeenCalledWith('2022', 'R-801_ev_1', '.png', 'FIRMA_CHOFER');
    expect(jsonFirmaMock).toHaveBeenCalledWith(
      expect.objectContaining({
        ok: true,
        foto: expect.objectContaining({
          tipo: 'firma',
          fileName: 'FIRMA_CHOFER_2022_R-801_20261201.png',
          sharepointUploaded: true
        })
      })
    );

    // 2. Proxy GET /api/remitos/evidencias/:id/firma -> 403 / 404 / SharePoint / fallback BD / 500
    expect((await request(app).get('/api/remitos/evidencias/18/firma?exp=9999999999&sig=bad')).status).toBe(403);
    const signedFirma = signFirmaUrl(18);
    expect(signedFirma).toMatch(/^\/api\/remitos\/evidencias\/18\/firma\?exp=\d+&sig=[a-f0-9]+$/);

    // No permitir usar token de foto en /firma ni viceversa
    const signedFoto = signFotoUrl(18);
    expect((await request(app).get(signedFoto.replace('/foto?', '/firma?'))).status).toBe(403);

    const existsFalse = jest.spyOn(fs, 'existsSync').mockReturnValue(false);
    SharePointService.downloadFromSharePoint.mockResolvedValueOnce({
      ok: true,
      buffer: Buffer.from('sp-firma-png'),
      contentType: 'image/png',
      source: 'powerautomate'
    });
    pool.query.mockResolvedValueOnce([
      [
        {
          id: 18,
          firma_url: '/uploads/FIRMA_CHOFER_2022_R-801.png',
          firma_sharepoint_url: 'https://donyeyo.sharepoint.com/sites/Adm/Logistica/FIRMA_CHOFER_2022_R-801.png',
          firma_nombre_archivo: 'FIRMA_CHOFER_2022_R-801.png',
          firma_digital_base64: null
        }
      ]
    ]);
    const spFirmaRes = await request(app).get(signedFirma);
    expect(spFirmaRes.status).toBe(200);
    expect(spFirmaRes.headers['content-type']).toContain('image/png');
    expect(spFirmaRes.body).toEqual(Buffer.from('sp-firma-png'));

    // Fallback BD histórico cuando firma_digital_base64 existe en BD
    SharePointService.downloadFromSharePoint.mockResolvedValueOnce({ ok: false, error: 'missing' });
    const legacyB64 = Buffer.from('legacy-sig-png').toString('base64');
    pool.query.mockResolvedValueOnce([
      [
        {
          id: 18,
          firma_url: null,
          firma_sharepoint_url: null,
          firma_nombre_archivo: null,
          firma_digital_base64: `data:image/png;base64,${legacyB64}`
        }
      ]
    ]);
    const dbFirmaRes = await request(app).get(signedFirma);
    expect(dbFirmaRes.status).toBe(200);
    expect(dbFirmaRes.body).toEqual(Buffer.from('legacy-sig-png'));
    existsFalse.mockRestore();

    // 3. saveControl con firma_sharepoint_url y REMITO_STORE_SIGNATURE_DB=false NO guarda base64 en BD
    const capturedParams = [];
    const connLight = {
      beginTransaction: jest.fn(),
      rollback: jest.fn(),
      commit: jest.fn(),
      query: jest.fn(async (sql, params) => {
        if (sql.includes('FROM REMITO WHERE')) return [[{ Id_transaccion_remito: 801, Numeroremito: 'R-801' }]];
        if (sql.includes('FROM HOJA_RUTA_ITEM_REMITO')) return [[]];
        if (sql.includes('INSERT INTO APP_REMITO_EJEMPLARES')) capturedParams.push(params);
        return [{ affectedRows: 1 }];
      })
    };
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connLight));
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);

    const saveLight = await request(app)
      .put('/api/remitos/801/control')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        firmado_cliente: true,
        evidencias: [
          {
            foto_url: '/uploads/f801.jpg',
            foto_sharepoint_url: 'https://sp/f801.jpg',
            foto_nombre_archivo: 'f801.jpg',
            firma_url: '/uploads/s801.png',
            firma_sharepoint_url: 'https://sp/s801.png',
            firma_nombre_archivo: 's801.png',
            firma_digital_base64: 'data:image/png;base64,PESADA',
            firma_receptor_dni: '30111222'
          }
        ]
      });
    expect(saveLight.status).toBe(200);
    // Columna index 12 es firma_digital_base64 -> debe ir NULL al estar en SharePoint y REMITO_STORE_SIGNATURE_DB=false
    expect(capturedParams[0][12]).toBeNull();
    expect(capturedParams[0][13]).toBe('/uploads/s801.png');
    expect(capturedParams[0][14]).toBe('https://sp/s801.png');
    expect(capturedParams[0][15]).toBe('s801.png');

    // 4. buscar remito con has_firma_db=1 sin base64 expone firma_preview_url y tiene_firma_digital=true
    pool.query
      .mockResolvedValueOnce([[CHOFER_USER]])
      .mockResolvedValueOnce([[{ Id_transaccion_remito: 802, Numeroremito: 'R-802', Fecha: '2026-12-01' }]])
      .mockResolvedValueOnce([
        [
          {
            id: 33,
            id_transaccion_remito: 802,
            ejemplar: 'ORIGINAL',
            firmado_cliente: 1,
            firmado_intermediario: 0,
            no_firmado: 0,
            foto_url: '/uploads/f802.jpg',
            firma_url: '/uploads/s802.png',
            firma_sharepoint_url: 'https://sp/s802.png',
            firma_nombre_archivo: 's802.png',
            has_firma_db: 0
          }
        ]
      ]);
    const searchSig = await request(app)
      .get('/api/remitos/buscar?q=802')
      .set('x-user-email', CHOFER_USER.email);
    expect(searchSig.status).toBe(200);
    expect(searchSig.body.remito.tiene_firma_digital).toBe(true);
    expect(searchSig.body.remito.firma_preview_url).toMatch(/^\/api\/remitos\/evidencias\/33\/firma\?exp=/);

    // 5. syncOffline retorna synced_remito_ids y errores separados
    pool.query.mockResolvedValueOnce([[CHOFER_USER]]);
    const syncMix = await request(app)
      .post('/api/remitos/sync-offline')
      .set('x-user-email', CHOFER_USER.email)
      .send({
        items: [
          {
            remito_id: 801,
            firmado_cliente: true,
            evidencias: [{ foto_url: '/uploads/ok.jpg', firma_url: '/uploads/ok.png', firma_receptor_dni: '30111222' }]
          },
          {
            remito_id: 899,
            firmado_cliente: true,
            evidencias: []
          }
        ]
      });
    expect(syncMix.status).toBe(200);
    expect(syncMix.body.synced_remito_ids).toEqual([801]);
    expect(syncMix.body.errores).toHaveLength(1);

    if (prevStoreSig === undefined) delete process.env.REMITO_STORE_SIGNATURE_DB;
    else process.env.REMITO_STORE_SIGNATURE_DB = prevStoreSig;
  });
});
