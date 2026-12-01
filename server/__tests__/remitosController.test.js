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
  })
}));

const fs = require('fs');
const request = require('supertest');
const { pool, withAuditConnection } = require('../config/db');
const app = require('../app');
const { uploadFoto } = require('../controllers/remitosController');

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
});
