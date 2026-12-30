jest.mock('../config/db', () => ({
  pool: { query: jest.fn() },
  withAuditConnection: jest.fn()
}));

jest.mock('../services/sharepointService', () => ({
  generateFileName: jest.fn(() => 'FOTO_CAM_CHOFER_TEST.jpg'),
  uploadToSharePoint: jest.fn(),
  downloadFromSharePoint: jest.fn(),
  deleteFromSharePoint: jest.fn()
}));

const fs = require('fs');
const request = require('supertest');
const { pool, withAuditConnection } = require('../config/db');
const SharePointService = require('../services/sharepointService');
const { signFirmaImagenUrl, uploadFoto } = require('../controllers/remitosController');
const app = require('../app');

const CHOFER = {
  id: 10,
  email: 'chofer@donyeyo.com.ar',
  nombre: 'Chofer Test',
  rol: 'chofer',
  organizacion_id: 123,
  codigo_chofer: 'CH1',
  activo: 1
};

describe('RemitosController V2.0 (Firmas con GPS)', () => {
  test('GET /api/remitos/buscar valida código, 404, 200 y 500', async () => {
    pool.query.mockResolvedValueOnce([[CHOFER]]);
    const r400 = await request(app).get('/api/remitos/buscar').set('x-user-email', CHOFER.email);
    expect(r400.status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[]]);
    const r404 = await request(app).get('/api/remitos/buscar?transaccion_id=999').set('x-user-email', CHOFER.email);
    expect(r404.status).toBe(404);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([
      [{ Id_transaccion_remito: 500, Numeroremito: 'R-500', Fecha: '2026-12-22', ClienteNombre: 'CLI', total_firmas: 2 }]
    ]);
    const r200 = await request(app).get('/api/remitos/buscar?transaccion_id=500').set('x-user-email', CHOFER.email);
    expect(r200.status).toBe(200);
    expect(r200.body.remito.total_firmas).toBe(2);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockRejectedValueOnce(new Error('DB fail'));
    const r500 = await request(app).get('/api/remitos/buscar?transaccion_id=500').set('x-user-email', CHOFER.email);
    expect(r500.status).toBe(500);
  });

  test('uploadFoto procesa archivo, sube a SharePoint y maneja warning/400/500', async () => {
    const res400 = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await uploadFoto({ user: CHOFER, body: {}, file: null }, res400);
    expect(res400.status).toHaveBeenCalledWith(400);

    jest.spyOn(fs, 'renameSync').mockImplementation(() => {});
    SharePointService.uploadToSharePoint.mockResolvedValueOnce({
      success: true,
      isRemote: true,
      url: 'https://donyeyo.sharepoint.com/sites/Adm/Logistica/FOTO_CAM_CHOFER_TEST.jpg'
    });
    const okJson = jest.fn();
    await uploadFoto(
      { user: CHOFER, body: { remito_id: 500, comprobante: 'R-500' }, file: { path: '/tmp/a', originalname: 'a.jpg', size: 2048 } },
      { status: jest.fn(() => ({ json: okJson })), json: okJson }
    );
    expect(okJson).toHaveBeenCalledWith(expect.objectContaining({ ok: true, foto: expect.objectContaining({ sharepointUploaded: true }) }));

    const prevSp = process.env.ENABLE_SHAREPOINT_UPLOAD;
    process.env.ENABLE_SHAREPOINT_UPLOAD = 'true';
    SharePointService.uploadToSharePoint.mockResolvedValueOnce({
      success: false,
      isRemote: false,
      url: '/uploads/FOTO_CAM_CHOFER_TEST.jpg',
      error: 'Network error'
    });
    const warnJson = jest.fn();
    await uploadFoto(
      { user: CHOFER, body: { id_etapa: 'E1' }, file: { path: '/tmp/b', originalname: 'b.jpg', size: 1024 } },
      { status: jest.fn(() => ({ json: warnJson })), json: warnJson }
    );
    expect(warnJson).toHaveBeenCalledWith(expect.objectContaining({ ok: true, foto: expect.objectContaining({ sharepointWarning: 'Network error' }) }));
    process.env.ENABLE_SHAREPOINT_UPLOAD = prevSp;
  });

  test('GET /api/remitos/firmas/:firmaId/imagen valida HMAC y resuelve local -> SharePoint -> 404', async () => {
    const badSig = await request(app).get('/api/remitos/firmas/15/imagen?exp=9999999999&sig=bad');
    expect(badSig.status).toBe(403);

    const signed = signFirmaImagenUrl(15);

    pool.query.mockResolvedValueOnce([[]]);
    expect((await request(app).get(signed)).status).toBe(404);

    // Local
    const exSpy = jest.spyOn(fs, 'existsSync').mockReturnValue(true);
    const rdSpy = jest.spyOn(fs, 'readFileSync').mockReturnValue(Buffer.from('local-jpg'));
    pool.query.mockResolvedValueOnce([[{ Id_remito_firmado: 15, Url_imagen: '/uploads/f1.jpg', Sharepoint_url: null, Nombre_archivo: 'f1.jpg' }]]);
    const localRes = await request(app).get(signed);
    expect(localRes.status).toBe(200);
    expect(localRes.body).toEqual(Buffer.from('local-jpg'));
    exSpy.mockRestore();
    rdSpy.mockRestore();

    // SharePoint
    const exFalse = jest.spyOn(fs, 'existsSync').mockReturnValue(false);
    SharePointService.downloadFromSharePoint.mockResolvedValueOnce({
      ok: true,
      buffer: Buffer.from('sp-bytes'),
      contentType: 'image/png'
    });
    pool.query.mockResolvedValueOnce([[{ Id_remito_firmado: 15, Url_imagen: null, Sharepoint_url: 'https://sp/f1.png', Nombre_archivo: 'f1.png' }]]);
    const spRes = await request(app).get(signed);
    expect(spRes.status).toBe(200);
    expect(spRes.body).toEqual(Buffer.from('sp-bytes'));

    // Ninguna fuente
    SharePointService.downloadFromSharePoint.mockResolvedValueOnce({ ok: false });
    pool.query.mockResolvedValueOnce([[{ Id_remito_firmado: 15, Url_imagen: null, Sharepoint_url: 'https://sp/missing.png', Nombre_archivo: 'missing.png' }]]);
    expect((await request(app).get(signed)).status).toBe(404);
    exFalse.mockRestore();

    // Error BD
    pool.query.mockRejectedValueOnce(new Error('DB crash'));
    expect((await request(app).get(signed)).status).toBe(500);
  });

  test('CRUD /api/remitos/firmas-etapa, /firmas (POST/PATCH/DELETE) y /sync-offline', async () => {
    // GET firmas-etapa
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[{ Id_etapa: 'E1', Lugar_de_Entrega: 'CAPILLA', Id_cliente: 50, Cliente: 'CLI 50' }]])
      .mockResolvedValueOnce([[{ Id_etapa: 'E1', Id_transaccion_remito: 500, Numeroremito: 'R-500' }]])
      .mockResolvedValueOnce([[{ Id_remito_firmado: 1, Id_etapa: 'E1', Transaccionid: 2140486, Firmado_cliente: 1, Firmado_distribuidor: 0, Latitud: -34.603722, Longitud: -58.381592 }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ estado: 'PENDIENTE' }]]);

    const etapaRes = await request(app)
      .get('/api/remitos/firmas-etapa/2140486?lugar=CAPILLA')
      .set('x-user-email', CHOFER.email);
    expect(etapaRes.status).toBe(200);
    expect(etapaRes.body.etapas[0].firmas[0].imagen_preview_url).toContain('/api/remitos/firmas/1/imagen');
    expect(etapaRes.body.estado_cierre).toBe('PENDIENTE');

    // POST con ambos firmantes en 0 (sin firma presente) ahora está permitido (201)
    pool.query.mockResolvedValueOnce([[CHOFER]]);
    const connNoSig = {
      query: jest.fn(async (sql) => {
        if (sql.includes('INSERT INTO')) return [{ insertId: 76 }];
        return [[{ Id_remito_firmado: 76, Id_etapa: 'E1', Transaccionid: 2140486, Firmado_cliente: 0, Firmado_distribuidor: 0, Url_imagen: 'https://sp/a.jpg' }]];
      })
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connNoSig));
    const noSignerOk = await request(app)
      .post('/api/remitos/firmas')
      .set('x-user-email', CHOFER.email)
      .send({ Id_etapa: 'E1', Transaccionid: 2140486, Url_imagen: 'https://sp/a.jpg' });
    expect(noSignerOk.status).toBe(201);
    expect(noSignerOk.body.firma.Firmado_cliente).toBe(false);
    expect(noSignerOk.body.firma.Firmado_distribuidor).toBe(false);

    // POST coords inválidas
    pool.query.mockResolvedValueOnce([[CHOFER]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({ query: jest.fn() }));
    const badGeo = await request(app)
      .post('/api/remitos/firmas')
      .set('x-user-email', CHOFER.email)
      .send({ Id_etapa: 'E1', Transaccionid: 2140486, Firmado_cliente: 1, Url_imagen: 'https://sp/a.jpg', Latitud: 200 });
    expect(badGeo.status).toBe(400);

    // POST ok (resuelve Numeroremito desde REMITO)
    pool.query.mockResolvedValueOnce([[CHOFER]]);
    const connPost = {
      query: jest.fn(async (sql) => {
        if (sql.includes('SELECT Numeroremito')) return [[{ Numeroremito: 'R-500' }]];
        if (sql.includes('INSERT INTO')) return [{ insertId: 77 }];
        return [[{ Id_remito_firmado: 77, Id_etapa: 'E1', Transaccionid: 2140486, Firmado_cliente: 1, Firmado_distribuidor: 1, Nro_remito: 'R-500', Latitud: -34.6, Longitud: -58.38 }]];
      })
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connPost));
    const postOk = await request(app)
      .post('/api/remitos/firmas')
      .set('x-user-email', CHOFER.email)
      .send({
        Id_etapa: 'E1',
        Transaccionid: 2140486,
        Firmado_cliente: true,
        Firmado_distribuidor: true,
        Id_transaccion_remito: 500,
        Sharepoint_url: 'https://sp/a.jpg',
        Latitud: -34.6,
        Longitud: -58.38
      });
    expect(postOk.status).toBe(201);
    expect(postOk.body.firma.Nro_remito).toBe('R-500');

    // PATCH sin firmantes (0/0) ahora está permitido ("Sin firma presente")
    pool.query.mockResolvedValueOnce([[CHOFER]]);
    const connPatchZero = {
      query: jest.fn(async (sql) => {
        if (sql.includes('SELECT Id_remito_firmado')) return [[{ Id_remito_firmado: 77 }]];
        if (sql.includes('UPDATE')) return [{ affectedRows: 1 }];
        return [[{ Id_remito_firmado: 77, Id_etapa: 'E1', Transaccionid: 2140486, Firmado_cliente: 0, Firmado_distribuidor: 0 }]];
      })
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connPatchZero));
    expect((await request(app).patch('/api/remitos/firmas/77').set('x-user-email', CHOFER.email).send({ Firmado_cliente: false, Firmado_distribuidor: false })).status).toBe(200);

    // PATCH ok
    pool.query.mockResolvedValueOnce([[CHOFER]]);
    const connPatch = {
      query: jest.fn(async (sql) => {
        if (sql.includes('SELECT Id_remito_firmado')) return [[{ Id_remito_firmado: 77 }]];
        if (sql.includes('UPDATE')) return [{ affectedRows: 1 }];
        return [[{ Id_remito_firmado: 77, Id_etapa: 'E1', Transaccionid: 2140486, Firmado_cliente: 0, Firmado_distribuidor: 1 }]];
      })
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connPatch));
    const patchOk = await request(app)
      .patch('/api/remitos/firmas/77')
      .set('x-user-email', CHOFER.email)
      .send({ Firmado_cliente: false, Firmado_distribuidor: true, Nro_remito: 'R-500' });
    expect(patchOk.status).toBe(200);
    expect(patchOk.body.firma.Firmado_distribuidor).toBe(true);

    // DELETE ok
    pool.query.mockResolvedValueOnce([[CHOFER]]);
    const connDel = {
      query: jest.fn(async (sql) => {
        if (sql.includes('SELECT *')) return [[{ Id_remito_firmado: 77, Url_imagen: '/uploads/a.jpg', Sharepoint_url: 'https://sp/a.jpg', Nombre_archivo: 'a.jpg' }]];
        return [{ affectedRows: 1 }];
      })
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connDel));
    const exSpy = jest.spyOn(fs, 'existsSync').mockReturnValue(true);
    const unlinkSpy = jest.spyOn(fs, 'unlinkSync').mockImplementation(() => {});
    SharePointService.deleteFromSharePoint.mockResolvedValueOnce({ ok: true });
    const delOk = await request(app).delete('/api/remitos/firmas/77').set('x-user-email', CHOFER.email);
    expect(delOk.status).toBe(200);
    expect(delOk.body.sharepoint_deleted).toBe(true);
    exSpy.mockRestore();
    unlinkSpy.mockRestore();

    // DELETE 404
    pool.query.mockResolvedValueOnce([[CHOFER]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({ query: jest.fn().mockResolvedValue([[]]) }));
    expect((await request(app).delete('/api/remitos/firmas/999').set('x-user-email', CHOFER.email)).status).toBe(404);

    // sync-offline
    pool.query.mockResolvedValueOnce([[CHOFER]]);
    expect((await request(app).post('/api/remitos/sync-offline').set('x-user-email', CHOFER.email).send({})).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER]]);
    withAuditConnection
      .mockImplementationOnce(async (_u, fn) => fn(connPost))
      .mockImplementationOnce(async (_u, fn) => fn({ query: jest.fn() }));
    const syncRes = await request(app)
      .post('/api/remitos/sync-offline')
      .set('x-user-email', CHOFER.email)
      .send({
        items: [
          { queue_id: 1, Id_etapa: 'E1', Transaccionid: 2140486, Firmado_cliente: 1, Url_imagen: 'https://sp/a.jpg' },
          { queue_id: 2, Id_etapa: 'E1', Transaccionid: 2140486 }
        ]
      });
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.procesados).toBe(1);
    expect(syncRes.body.errores).toHaveLength(1);

    // Ramas adicionales: getFirmasByEtapa 400/500, createFirma sin imagen/500, updateFirma 400/404/500, deleteFirma 400/500
    pool.query.mockResolvedValueOnce([[CHOFER]]);
    expect((await request(app).get('/api/remitos/firmas-etapa/0').set('x-user-email', CHOFER.email)).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockRejectedValueOnce(new Error('etapa err'));
    expect((await request(app).get('/api/remitos/firmas-etapa/2140486').set('x-user-email', CHOFER.email)).status).toBe(500);

    pool.query.mockResolvedValueOnce([[CHOFER]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({ query: jest.fn() }));
    expect((await request(app).post('/api/remitos/firmas').set('x-user-email', CHOFER.email).send({ Id_etapa: 'E1', Transaccionid: 2140486, Firmado_cliente: 1 })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({ query: jest.fn() }));
    expect((await request(app).post('/api/remitos/firmas').set('x-user-email', CHOFER.email).send({ Firmado_cliente: 1, Url_imagen: 'u' })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER]]);
    withAuditConnection.mockRejectedValueOnce(new Error('post err'));
    expect((await request(app).post('/api/remitos/firmas').set('x-user-email', CHOFER.email).send({ Id_etapa: 'E1', Transaccionid: 2140486, Firmado_cliente: 1, Url_imagen: 'u' })).status).toBe(500);

    pool.query.mockResolvedValueOnce([[CHOFER]]);
    expect((await request(app).patch('/api/remitos/firmas/0').set('x-user-email', CHOFER.email).send({ Firmado_cliente: 1 })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({ query: jest.fn().mockResolvedValueOnce([[]]) }));
    expect((await request(app).patch('/api/remitos/firmas/99').set('x-user-email', CHOFER.email).send({ Firmado_cliente: 1 })).status).toBe(404);

    pool.query.mockResolvedValueOnce([[CHOFER]]);
    withAuditConnection.mockRejectedValueOnce(new Error('patch err'));
    expect((await request(app).patch('/api/remitos/firmas/77').set('x-user-email', CHOFER.email).send({ Firmado_cliente: 1 })).status).toBe(500);

    pool.query.mockResolvedValueOnce([[CHOFER]]);
    expect((await request(app).delete('/api/remitos/firmas/0').set('x-user-email', CHOFER.email)).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CHOFER]]);
    withAuditConnection.mockRejectedValueOnce(new Error('del err'));
    expect((await request(app).delete('/api/remitos/firmas/77').set('x-user-email', CHOFER.email)).status).toBe(500);

    pool.query.mockResolvedValueOnce([[CHOFER]]);
    withAuditConnection.mockRejectedValueOnce(new Error('sync err'));
    const syncErrItem = await request(app)
      .post('/api/remitos/sync-offline')
      .set('x-user-email', CHOFER.email)
      .send({ items: [{ queue_id: 9, Id_etapa: 'E1', Transaccionid: 2140486, Firmado_cliente: 1, Url_imagen: 'u' }] });
    expect(syncErrItem.body.errores).toHaveLength(1);

    // Cobertura adicional de ramas: uploadFoto con .png/.webp/error, buscarRemito con texto, createFirma con Fecha_hora, updateFirma sin remito, deleteFirma sin archivo local
    const prevEnv = process.env.ENABLE_SHAREPOINT_UPLOAD;
    process.env.ENABLE_SHAREPOINT_UPLOAD = 'false';
    jest.spyOn(fs, 'renameSync').mockImplementation(() => {});
    SharePointService.uploadToSharePoint.mockResolvedValueOnce({ success: true, isRemote: false, url: '/uploads/x.png' });
    const j2 = jest.fn();
    await uploadFoto({ user: { ...CHOFER, codigo_chofer: null, organizacion_id: null }, body: { remito_id: 1 }, file: { path: '/tmp/x', originalname: 'x.png', size: 100 } }, { status: jest.fn(() => ({ json: j2 })), json: j2 });
    expect(j2).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));

    SharePointService.uploadToSharePoint.mockRejectedValueOnce(new Error('upload boom'));
    const j3 = jest.fn();
    const st3 = jest.fn(() => ({ json: j3 }));
    await uploadFoto({ user: CHOFER, body: {}, file: { path: '/tmp/y', originalname: 'y.webp', size: 100 } }, { status: st3, json: j3 });
    expect(st3).toHaveBeenCalledWith(500);
    process.env.ENABLE_SHAREPOINT_UPLOAD = prevEnv;

    pool.query.mockResolvedValueOnce([[CHOFER]]).mockResolvedValueOnce([[{ Id_transaccion_remito: 500, Numeroremito: null, Fecha: '2026-12-22', ClienteNombre: null, total_firmas: 0 }]]);
    expect((await request(app).get('/api/remitos/buscar?comprobante=ABC').set('x-user-email', CHOFER.email)).status).toBe(200);

    pool.query.mockResolvedValueOnce([[CHOFER]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({
      query: jest.fn(async (sql) => {
        if (sql.includes('INSERT INTO')) return [{ insertId: 78 }];
        return [[{ Id_remito_firmado: 78, Id_etapa: 'E1', Transaccionid: 2140486, Firmado_cliente: 1, Firmado_distribuidor: 0, Latitud: null, Longitud: null, Nro_remito: 'R-X' }]];
      })
    }));
    expect((await request(app).post('/api/remitos/firmas').set('x-user-email', CHOFER.email).send({
      id_etapa: 'E1', transaccion_id: 2140486, firmado_cliente: 'true', nombre_archivo: 'n.png', fecha_hora: '2026-12-22T12:00:00Z', id_transaccion_remito: 'bad', nro_remito: 'R-X', lugar_de_entrega: 'L', id_cliente: 5, cliente: 'C'
    })).status).toBe(201);

    pool.query.mockResolvedValueOnce([[CHOFER]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({
      query: jest.fn(async (sql) => {
        if (sql.includes('SELECT Id_remito_firmado')) return [[{ Id_remito_firmado: 78 }]];
        if (sql.includes('UPDATE')) return [{ affectedRows: 1 }];
        return [[{ Id_remito_firmado: 78, Id_etapa: 'E1', Transaccionid: 2140486, Firmado_cliente: 1, Firmado_distribuidor: 0 }]];
      })
    }));
    expect((await request(app).patch('/api/remitos/firmas/78').set('x-user-email', CHOFER.email).send({ firmado_cliente: 1 })).status).toBe(200);

    pool.query.mockResolvedValueOnce([[CHOFER]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({
      query: jest.fn(async (sql) => {
        if (sql.includes('SELECT *')) return [[{ Id_remito_firmado: 78, Url_imagen: 'https://sp/remote.jpg', Sharepoint_url: 'https://sp/remote.jpg', Nombre_archivo: null }]];
        return [{ affectedRows: 1 }];
      })
    }));
    SharePointService.deleteFromSharePoint.mockResolvedValueOnce({ ok: false, skipped: true });
    expect((await request(app).delete('/api/remitos/firmas/78').set('x-user-email', CHOFER.email)).status).toBe(200);

    // Cobertura extra: firmaId=0, exp expirado, .png/.webp local, unlinkSync throw, syncOffline items=[]
    expect((await request(app).get('/api/remitos/firmas/0/imagen?exp=9999999999&sig=abc')).status).toBe(403);
    expect((await request(app).get('/api/remitos/firmas/15/imagen?exp=1&sig=abc')).status).toBe(403);

    const signed2 = signFirmaImagenUrl(16);
    const exPng = jest.spyOn(fs, 'existsSync').mockReturnValue(true);
    const rdPng = jest.spyOn(fs, 'readFileSync').mockReturnValue(Buffer.from('png-data'));
    pool.query.mockResolvedValueOnce([[{ Id_remito_firmado: 16, Url_imagen: '/uploads/a.png', Sharepoint_url: null, Nombre_archivo: null }]]);
    expect((await request(app).get(signed2)).headers['content-type']).toContain('image/png');
    pool.query.mockResolvedValueOnce([[{ Id_remito_firmado: 16, Url_imagen: '/uploads/a.webp', Sharepoint_url: null, Nombre_archivo: null }]]);
    expect((await request(app).get(signed2)).headers['content-type']).toContain('image/webp');
    exPng.mockRestore();
    rdPng.mockRestore();

    // deleteFirma con error en fs.unlinkSync (no bloquea)
    pool.query.mockResolvedValueOnce([[CHOFER]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({
      query: jest.fn(async (sql) => {
        if (sql.includes('SELECT *')) return [[{ Id_remito_firmado: 79, Url_imagen: '/uploads/locked.jpg', Sharepoint_url: null, Nombre_archivo: 'locked.jpg' }]];
        return [{ affectedRows: 1 }];
      })
    }));
    const exLock = jest.spyOn(fs, 'existsSync').mockReturnValue(true);
    const ulLock = jest.spyOn(fs, 'unlinkSync').mockImplementation(() => { throw new Error('EBUSY'); });
    SharePointService.deleteFromSharePoint.mockResolvedValueOnce({ ok: false, skipped: true });
    expect((await request(app).delete('/api/remitos/firmas/79').set('x-user-email', CHOFER.email)).status).toBe(200);
    exLock.mockRestore();
    ulLock.mockRestore();

    // getFirmasByEtapa con cliente/remito nulos
    pool.query
      .mockResolvedValueOnce([[CHOFER]])
      .mockResolvedValueOnce([[{ Id_etapa: 'E1', Lugar_de_Entrega: null, Id_cliente: null, Cliente: null }]])
      .mockResolvedValueOnce([[{ Id_etapa: 'E1', Id_transaccion_remito: 501, Numeroremito: null }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/remitos/firmas-etapa/2140486').set('x-user-email', CHOFER.email)).status).toBe(200);
  });

  test('buscarRemito y createFirma normalizan formatos fiscales y resuelven TransaccionId <-> Numeroremito', async () => {
    for (const variant of ['000500473032', '0005-00473032', 'R000500473032']) {
      pool.query
        .mockResolvedValueOnce([[CHOFER]])
        .mockResolvedValueOnce([[{ Id_transaccion_remito: 1766310, Numeroremito: 'R-0005-00473032', total_firmas: 0 }]]);
      const r = await request(app)
        .get(`/api/remitos/buscar?transaccion_id=${encodeURIComponent(variant)}`)
        .set('x-user-email', CHOFER.email);
      expect(r.status).toBe(200);
      expect(r.body.remito.finne_Comprobante).toBe('R-0005-00473032');
      const [, sqlParams] = pool.query.mock.calls[pool.query.mock.calls.length - 1];
      expect(sqlParams[0]).toBeNull();
      expect(sqlParams[3]).toBe('R-0005-00473032');
    }

    // POST cuando el chofer escaneó offline el TransaccionId y quedó Nro_remito = '2220014'
    pool.query.mockResolvedValueOnce([[CHOFER]]);
    const connScanOffline = {
      query: jest.fn(async (sql, params) => {
        if (sql.includes('SELECT Numeroremito FROM REMITO')) {
          return [[{ Numeroremito: 'R-0005-00505912' }]];
        }
        if (sql.includes('INSERT INTO')) {
          expect(params[14]).toBe(2220014);
          expect(params[15]).toBe('R-0005-00505912');
          return [{ insertId: 90 }];
        }
        return [[{ Id_remito_firmado: 90, Id_etapa: 'E1', Transaccionid: 2221635, Id_transaccion_remito: 2220014, Nro_remito: 'R-0005-00505912' }]];
      })
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connScanOffline));
    const rOfflineTx = await request(app)
      .post('/api/remitos/firmas')
      .set('x-user-email', CHOFER.email)
      .send({
        Id_etapa: 'E1',
        Transaccionid: 2221635,
        Id_transaccion_remito: 2220014,
        Nro_remito: '2220014',
        Url_imagen: 'https://sp/off.jpg'
      });
    expect(rOfflineTx.status).toBe(201);
    expect(rOfflineTx.body.firma.Nro_remito).toBe('R-0005-00505912');

    // POST con Nro_remito compacto '000500505912' e Id erróneo 500505912 -> limpia ID y resuelve contra REMITO
    pool.query.mockResolvedValueOnce([[CHOFER]]);
    const connByVariant = {
      query: jest.fn(async (sql, params) => {
        if (sql.includes('SELECT Id_transaccion_remito, Numeroremito FROM REMITO')) {
          expect(params[0]).toBe('R-0005-00505912');
          return [[{ Id_transaccion_remito: 2220014, Numeroremito: 'R-0005-00505912' }]];
        }
        if (sql.includes('INSERT INTO')) {
          expect(params[14]).toBe(2220014);
          expect(params[15]).toBe('R-0005-00505912');
          return [{ insertId: 91 }];
        }
        return [[{ Id_remito_firmado: 91, Id_etapa: 'E1', Transaccionid: 2221635, Id_transaccion_remito: 2220014, Nro_remito: 'R-0005-00505912' }]];
      })
    };
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connByVariant));
    const rVariant = await request(app)
      .post('/api/remitos/firmas')
      .set('x-user-email', CHOFER.email)
      .send({
        Id_etapa: 'E1',
        Transaccionid: 2221635,
        Id_transaccion_remito: 500505912,
        Nro_remito: '000500505912',
        Url_imagen: 'https://sp/var.jpg'
      });
    expect(rVariant.status).toBe(201);
    expect(rVariant.body.firma.Id_transaccion_remito).toBe(2220014);
    expect(rVariant.body.firma.Nro_remito).toBe('R-0005-00505912');
  });
});
