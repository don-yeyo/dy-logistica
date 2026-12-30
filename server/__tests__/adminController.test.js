jest.mock('../config/db', () => ({
  pool: { query: jest.fn() },
  withAuditConnection: jest.fn()
}));

const request = require('supertest');
const { pool, withAuditConnection } = require('../config/db');
const app = require('../app');

const SYSADMIN = { id: 1, email: 'gabrielt@donyeyo.com.ar', nombre: 'Gabriel T.', rol: 'sysadmin', activo: 1 };
const LOGISTICA = { id: 2, email: 'logistica@donyeyo.com.ar', nombre: 'Equipo Logistica', rol: 'logistica', activo: 1 };
const CAJONES = { id: 3, email: 'cajones@donyeyo.com.ar', nombre: 'Sector Cajones', rol: 'cajones', activo: 1 };

describe('AdminController V2.0', () => {
  test('GET /api/admin/dashboard retorna KPIs V2.0, auditoría para sysadmin y maneja 500', async () => {
    pool.query
      .mockResolvedValueOnce([[SYSADMIN]])
      .mockResolvedValueOnce([[{ total_hojas_ruta_activas: 5 }]])
      .mockResolvedValueOnce([[{ total_novedades: 8, novedades_entrega: 3, novedades_devolucion: 5, total_unidades_novedades: 14 }]])
      .mockResolvedValueOnce([[{ cajones_entregados: 12, cajones_devueltos: 10, pallets_entregados: 4, pallets_devueltos: 2 }]])
      .mockResolvedValueOnce([[{ total_firmas: 9 }]])
      .mockResolvedValueOnce([[{ rol: 'chofer', cantidad: 4 }, { rol: 'sysadmin', cantidad: 1 }]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952', total_novedades: 2, total_firmas: 1 }]])
      .mockResolvedValueOnce([[{ id_auditoria: 1, tabla_nombre: 'v2_REMITOS_FIRMADOS', operacion: 'INSERT' }]]);

    const res = await request(app).get('/api/admin/dashboard').set('x-user-email', SYSADMIN.email);
    expect(res.status).toBe(200);
    expect(res.body.kpis.cajones_diferencia).toBe(-2);
    expect(res.body.kpis.pallets_diferencia).toBe(-2);
    expect(res.body.kpis.total_firmas).toBe(9);
    expect(res.body.ultimos_eventos_auditoria).toHaveLength(1);

    // Logistica sin auditoria
    pool.query
      .mockResolvedValueOnce([[LOGISTICA]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);
    const resLog = await request(app).get('/api/admin/dashboard').set('x-user-email', LOGISTICA.email);
    expect(resLog.status).toBe(200);
    expect(resLog.body.ultimos_eventos_auditoria).toHaveLength(0);

    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockRejectedValueOnce(new Error('dash err'));
    expect((await request(app).get('/api/admin/dashboard').set('x-user-email', SYSADMIN.email)).status).toBe(500);
  });

  test('GET /api/admin/hojas-ruta y /:id aplican filtros y retornan detalle', async () => {
    pool.query
      .mockResolvedValueOnce([[LOGISTICA]])
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952', total_novedades: 1, total_firmas: 1 }]]);
    const listRes = await request(app)
      .get('/api/admin/hojas-ruta?q=25952&filtro=CON_NOVEDADES&fecha_desde=2026-12-01&fecha_hasta=2026-12-31&page=1&page_size=20')
      .set('x-user-email', LOGISTICA.email);
    expect(listRes.status).toBe(200);

    pool.query
      .mockResolvedValueOnce([[LOGISTICA]])
      .mockResolvedValueOnce([[{ total: 0 }]])
      .mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/admin/hojas-ruta?filtro=CON_FIRMAS').set('x-user-email', LOGISTICA.email)).status).toBe(200);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]).mockRejectedValueOnce(new Error('hr err'));
    expect((await request(app).get('/api/admin/hojas-ruta').set('x-user-email', LOGISTICA.email)).status).toBe(500);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    expect((await request(app).get('/api/admin/hojas-ruta/abc').set('x-user-email', LOGISTICA.email)).status).toBe(400);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/admin/hojas-ruta/999').set('x-user-email', LOGISTICA.email)).status).toBe(404);

    pool.query
      .mockResolvedValueOnce([[LOGISTICA]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952' }]])
      .mockResolvedValueOnce([[{ NovedadId: 1 }]])
      .mockResolvedValueOnce([[{ Cliente: 'Cli', cajones_entregados: 5, cajones_devueltos: 3, pallets_entregados: 2, pallets_devueltos: 1 }]])
      .mockResolvedValueOnce([[{ Id_remito_firmado: 7, Firmado_cliente: 1, Firmado_distribuidor: 0 }]]);
    const detRes = await request(app).get('/api/admin/hojas-ruta/2140486').set('x-user-email', LOGISTICA.email);
    expect(detRes.status).toBe(200);
    expect(detRes.body.retornables[0].diferencia_cajones).toBe(-2);
    expect(detRes.body.retornables[0].diferencia_pallets).toBe(-1);
    expect(detRes.body.firmas[0].imagen_preview_url).toContain('/api/remitos/firmas/7/imagen');

    pool.query.mockResolvedValueOnce([[LOGISTICA]]).mockRejectedValueOnce(new Error('det err'));
    expect((await request(app).get('/api/admin/hojas-ruta/2140486').set('x-user-email', LOGISTICA.email)).status).toBe(500);
  });

  test('GET /novedades, GET/PUT /motivos-novedades y GET /retornables', async () => {
    pool.query
      .mockResolvedValueOnce([[LOGISTICA]])
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([[{ NovedadId: 1, Tipo: 'DEVOLUCION_ANTERIOR' }]]);
    const novRes = await request(app).get('/api/admin/novedades?q=Salame&tipo=DEVOLUCION_ANTERIOR').set('x-user-email', LOGISTICA.email);
    expect(novRes.status).toBe(200);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]).mockRejectedValueOnce(new Error('nov err'));
    expect((await request(app).get('/api/admin/novedades').set('x-user-email', LOGISTICA.email)).status).toBe(500);

    pool.query
      .mockResolvedValueOnce([[LOGISTICA]])
      .mockResolvedValueOnce([[{ codigo: 4, descripcion: 'ROTO', tipo_novedad: 'ENTREGA o DEVOLUCION' }]]);
    expect((await request(app).get('/api/admin/motivos-novedades').set('x-user-email', LOGISTICA.email)).status).toBe(200);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]).mockRejectedValueOnce(new Error('mot err'));
    expect((await request(app).get('/api/admin/motivos-novedades').set('x-user-email', LOGISTICA.email)).status).toBe(500);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    expect((await request(app).put('/api/admin/motivos-novedades/0').set('x-user-email', LOGISTICA.email).send({ tipo_novedad: 'DEVOLUCION' })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    expect((await request(app).put('/api/admin/motivos-novedades/4').set('x-user-email', LOGISTICA.email).send({ tipo_novedad: 'INVALIDO' })).status).toBe(400);

    // 404 motivo inexistente
    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({ query: jest.fn().mockResolvedValue([[]]) }));
    expect((await request(app).put('/api/admin/motivos-novedades/999').set('x-user-email', LOGISTICA.email).send({ tipo_novedad: 'DEVOLUCION' })).status).toBe(404);

    // PUT ok
    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) =>
      fn({
        query: jest.fn(async (sql) => {
          if (sql.includes('SELECT codigo, activo')) return [[{ codigo: 4, activo: 1 }]];
          if (sql.includes('UPDATE')) return [{ affectedRows: 1 }];
          return [[{ codigo: 4, descripcion: 'ROTO', tipo_novedad: 'DEVOLUCION', activo: 1 }]];
        })
      })
    );
    const updMot = await request(app)
      .put('/api/admin/motivos-novedades/4')
      .set('x-user-email', LOGISTICA.email)
      .send({ tipo_novedad: 'DEVOLUCION', activo: true });
    expect(updMot.status).toBe(200);
    expect(updMot.body.motivo.tipo_novedad).toBe('DEVOLUCION');

    // PUT ok con NO APLICA
    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) =>
      fn({
        query: jest.fn(async (sql) => {
          if (sql.includes('SELECT codigo, activo')) return [[{ codigo: 12, activo: 1 }]];
          if (sql.includes('UPDATE')) return [{ affectedRows: 1 }];
          return [[{ codigo: 12, descripcion: 'DESCUENTO FINANCIERO', tipo_novedad: 'NO APLICA', activo: 1 }]];
        })
      })
    );
    const updMotNoAplica = await request(app)
      .put('/api/admin/motivos-novedades/12')
      .set('x-user-email', LOGISTICA.email)
      .send({ tipo_novedad: 'NO APLICA' });
    expect(updMotNoAplica.status).toBe(200);
    expect(updMotNoAplica.body.motivo.tipo_novedad).toBe('NO APLICA');

    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    withAuditConnection.mockRejectedValueOnce(new Error('upd mot err'));
    expect((await request(app).put('/api/admin/motivos-novedades/4').set('x-user-email', LOGISTICA.email).send({ tipo_novedad: 'DEVOLUCION' })).status).toBe(500);

    pool.query
      .mockResolvedValueOnce([[LOGISTICA]])
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, cajones_entregados: 8, cajones_devueltos: 5, pallets_entregados: 3, pallets_devueltos: 1 }]]);
    const retRes = await request(app).get('/api/admin/retornables?q=CLI&solo_con_diferencia=true').set('x-user-email', LOGISTICA.email);
    expect(retRes.status).toBe(200);
    expect(retRes.body.retornables[0].diferencia_cajones).toBe(-3);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]).mockRejectedValueOnce(new Error('ret err'));
    expect((await request(app).get('/api/admin/retornables').set('x-user-email', LOGISTICA.email)).status).toBe(500);
  });

  test('CRUD /api/admin/usuarios, /organizaciones y /auditoria cubren validaciones y RBAC', async () => {
    // List usuarios + organizaciones
    pool.query.mockResolvedValueOnce([[LOGISTICA]]).mockResolvedValueOnce([[{ total: 1 }]]).mockResolvedValueOnce([[{ id: 3, rol: 'chofer' }]]);
    expect((await request(app).get('/api/admin/usuarios?q=chofer').set('x-user-email', LOGISTICA.email)).status).toBe(200);
    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockRejectedValueOnce(new Error('usr err'));
    expect((await request(app).get('/api/admin/usuarios').set('x-user-email', SYSADMIN.email)).status).toBe(500);

    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[{ Organizacionid: 406, Nombre: 'Transp' }]]);
    expect((await request(app).get('/api/admin/organizaciones?q=406').set('x-user-email', SYSADMIN.email)).status).toBe(200);
    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockRejectedValueOnce(new Error('org err'));
    expect((await request(app).get('/api/admin/organizaciones').set('x-user-email', SYSADMIN.email)).status).toBe(500);

    // Validaciones createUsuario
    pool.query.mockResolvedValueOnce([[SYSADMIN]]);
    expect((await request(app).post('/api/admin/usuarios').set('x-user-email', SYSADMIN.email).send({ email: 'bad', nombre: 'A' })).status).toBe(400);
    pool.query.mockResolvedValueOnce([[SYSADMIN]]);
    expect((await request(app).post('/api/admin/usuarios').set('x-user-email', SYSADMIN.email).send({ email: 'a@b.com', nombre: '' })).status).toBe(400);
    pool.query.mockResolvedValueOnce([[SYSADMIN]]);
    expect((await request(app).post('/api/admin/usuarios').set('x-user-email', SYSADMIN.email).send({ email: 'a@b.com', nombre: 'A', rol: 'root' })).status).toBe(400);
    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    expect((await request(app).post('/api/admin/usuarios').set('x-user-email', LOGISTICA.email).send({ email: 'a@b.com', nombre: 'A', rol: 'sysadmin' })).status).toBe(403);

    // Conflicto email 409
    pool.query.mockResolvedValueOnce([[SYSADMIN]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({ query: jest.fn().mockResolvedValueOnce([[{ id: 5 }]]) }));
    expect((await request(app).post('/api/admin/usuarios').set('x-user-email', SYSADMIN.email).send({ email: 'dup@b.com', nombre: 'Dup', rol: 'chofer' })).status).toBe(409);

    // Create ok
    pool.query.mockResolvedValueOnce([[SYSADMIN]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) =>
      fn({
        query: jest.fn(async (sql) => {
          if (sql.includes('LOWER(email)')) return [[]];
          if (sql.includes('SELECT Codigo')) return [[{ Codigo: 'C1' }]];
          return [{ insertId: 9 }];
        })
      })
    );
    pool.query.mockResolvedValueOnce([[{ id: 9, email: 'n@donyeyo.com.ar', rol: 'chofer' }]]);
    expect((await request(app).post('/api/admin/usuarios').set('x-user-email', SYSADMIN.email).send({ email: 'n@donyeyo.com.ar', nombre: 'N', rol: 'chofer', organizacion_id: 406 })).status).toBe(201);

    // Update validaciones y ok
    pool.query.mockResolvedValueOnce([[SYSADMIN]]);
    expect((await request(app).put('/api/admin/usuarios/0').set('x-user-email', SYSADMIN.email).send({})).status).toBe(400);
    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[]]);
    expect((await request(app).put('/api/admin/usuarios/999').set('x-user-email', SYSADMIN.email).send({})).status).toBe(404);
    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[{ id: 9, email: 'n@b.com', rol: 'chofer', activo: 1 }]]);
    expect((await request(app).put('/api/admin/usuarios/9').set('x-user-email', SYSADMIN.email).send({ rol: 'invalid' })).status).toBe(400);
    pool.query.mockResolvedValueOnce([[LOGISTICA]]).mockResolvedValueOnce([[{ id: 1, email: 's@b.com', rol: 'sysadmin', activo: 1 }]]);
    expect((await request(app).put('/api/admin/usuarios/1').set('x-user-email', LOGISTICA.email).send({ nombre: 'X' })).status).toBe(403);
    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[{ id: 1, email: SYSADMIN.email, rol: 'sysadmin', activo: 1 }]]);
    expect((await request(app).put('/api/admin/usuarios/1').set('x-user-email', SYSADMIN.email).send({ activo: false })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[{ id: 9, email: 'n@b.com', nombre: 'N', rol: 'chofer', organizacion_id: 406, activo: 1 }]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({ query: jest.fn().mockResolvedValueOnce([[{ Codigo: 'C1' }]]).mockResolvedValueOnce([{ affectedRows: 1 }]) }));
    pool.query.mockResolvedValueOnce([[{ id: 9, email: 'n@b.com', nombre: 'N2', rol: 'chofer', activo: 1 }]]);
    expect((await request(app).put('/api/admin/usuarios/9').set('x-user-email', SYSADMIN.email).send({ nombre: 'N2', organizacion_id: 406, codigo_chofer: '' })).status).toBe(200);

    // Delete validaciones y ok (sysadmin DELETE + logistica UPDATE activo=0)
    pool.query.mockResolvedValueOnce([[SYSADMIN]]);
    expect((await request(app).delete('/api/admin/usuarios/0').set('x-user-email', SYSADMIN.email)).status).toBe(400);
    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[]]);
    expect((await request(app).delete('/api/admin/usuarios/999').set('x-user-email', SYSADMIN.email)).status).toBe(404);
    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[SYSADMIN]]);
    expect((await request(app).delete('/api/admin/usuarios/1').set('x-user-email', SYSADMIN.email)).status).toBe(400);
    pool.query.mockResolvedValueOnce([[LOGISTICA]]).mockResolvedValueOnce([[SYSADMIN]]);
    expect((await request(app).delete('/api/admin/usuarios/1').set('x-user-email', LOGISTICA.email)).status).toBe(403);

    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[{ id: 9, email: 'n@b.com', rol: 'chofer' }]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({ query: jest.fn().mockResolvedValue([{ affectedRows: 1 }]) }));
    expect((await request(app).delete('/api/admin/usuarios/9').set('x-user-email', SYSADMIN.email)).status).toBe(200);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]).mockResolvedValueOnce([[{ id: 9, email: 'n@b.com', rol: 'chofer' }]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({ query: jest.fn().mockResolvedValue([{ affectedRows: 1 }]) }));
    expect((await request(app).delete('/api/admin/usuarios/9').set('x-user-email', LOGISTICA.email)).status).toBe(200);

    // Auditoria
    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[{ total: 1 }]]).mockResolvedValueOnce([[{ id_auditoria: 1, tabla_nombre: 'v2_REMITOS_FIRMADOS', operacion: 'INSERT' }]]);
    expect((await request(app).get('/api/admin/auditoria?tabla=v2_REMITOS_FIRMADOS&operacion=INSERT&usuario=gab').set('x-user-email', SYSADMIN.email)).status).toBe(200);
    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockRejectedValueOnce(new Error('aud err'));
    expect((await request(app).get('/api/admin/auditoria').set('x-user-email', SYSADMIN.email)).status).toBe(500);
    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    expect((await request(app).get('/api/admin/auditoria').set('x-user-email', LOGISTICA.email)).status).toBe(403);

    // Errores 500 en create/update/deleteUsuario y parámetros por defecto
    pool.query.mockResolvedValueOnce([[SYSADMIN]]);
    withAuditConnection.mockRejectedValueOnce(new Error('create fail'));
    expect((await request(app).post('/api/admin/usuarios').set('x-user-email', SYSADMIN.email).send({ email: 'e@b.com', nombre: 'E', rol: 'chofer', activo: false })).status).toBe(500);

    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[{ id: 9, email: 'n@b.com', nombre: 'N', rol: 'chofer', activo: 1 }]]);
    withAuditConnection.mockRejectedValueOnce(new Error('upd fail'));
    expect((await request(app).put('/api/admin/usuarios/9').set('x-user-email', SYSADMIN.email).send({ nombre: 'N2' })).status).toBe(500);

    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[{ id: 9, email: 'n@b.com', rol: 'chofer' }]]);
    withAuditConnection.mockRejectedValueOnce(new Error('del fail'));
    expect((await request(app).delete('/api/admin/usuarios/9').set('x-user-email', SYSADMIN.email)).status).toBe(500);

    // Default queries sin filtros
    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[{ total: 0 }]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/admin/novedades').set('x-user-email', SYSADMIN.email)).status).toBe(200);
    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[{ total: 0 }]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/admin/retornables').set('x-user-email', SYSADMIN.email)).status).toBe(200);
    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[{ total: 0 }]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/admin/auditoria').set('x-user-email', SYSADMIN.email)).status).toBe(200);
    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/admin/organizaciones').set('x-user-email', SYSADMIN.email)).status).toBe(200);
  });

  test('Rol cajones, recepción en planta y configuración de correos', async () => {
    // RBAC: cajones puede acceder a /recepcion-planta pero NO a /dashboard
    pool.query.mockResolvedValueOnce([[CAJONES]]);
    expect((await request(app).get('/api/admin/dashboard').set('x-user-email', CAJONES.email)).status).toBe(403);

    pool.query
      .mockResolvedValueOnce([[CAJONES]])
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952', estado_cierre: 'PENDIENTE', clientes_cerrados: 1, clientes_totales: 1 }]]);
    expect((await request(app).get('/api/admin/recepcion-planta?q=25952&estado=PENDIENTE').set('x-user-email', CAJONES.email)).status).toBe(200);

    pool.query
      .mockResolvedValueOnce([[CAJONES]])
      .mockResolvedValueOnce([[{ total: 0 }]])
      .mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/admin/recepcion-planta?estado=CERRADA').set('x-user-email', CAJONES.email)).status).toBe(200);

    pool.query.mockResolvedValueOnce([[CAJONES]]).mockRejectedValueOnce(new Error('rp list err'));
    expect((await request(app).get('/api/admin/recepcion-planta').set('x-user-email', CAJONES.email)).status).toBe(500);

    // Detalle recepción en planta (400, 404, 200, 500)
    pool.query.mockResolvedValueOnce([[CAJONES]]);
    expect((await request(app).get('/api/admin/recepcion-planta/0').set('x-user-email', CAJONES.email)).status).toBe(400);

    pool.query.mockResolvedValueOnce([[CAJONES]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/admin/recepcion-planta/999').set('x-user-email', CAJONES.email)).status).toBe(404);

    pool.query
      .mockResolvedValueOnce([[CAJONES]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952', estado_cierre: 'PENDIENTE' }]])
      .mockResolvedValueOnce([[{ NovedadId: 1, Productoid: 10, cantidad_informada: 2, cantidad_recibida: 2 }]])
      .mockResolvedValueOnce([[{ id_remito_cajones_item: 5, Productoid: 2026, cantidad_informada: 4, cantidad_recibida: 4 }]]);
    const rpDet = await request(app).get('/api/admin/recepcion-planta/2140486').set('x-user-email', CAJONES.email);
    expect(rpDet.status).toBe(200);
    expect(rpDet.body.devoluciones).toHaveLength(1);
    expect(rpDet.body.retornables).toHaveLength(1);

    pool.query.mockResolvedValueOnce([[CAJONES]]).mockRejectedValueOnce(new Error('rp det err'));
    expect((await request(app).get('/api/admin/recepcion-planta/2140486').set('x-user-email', CAJONES.email)).status).toBe(500);

    // POST guardar control parcial + cerrar hoja de ruta + rollback + 400
    pool.query.mockResolvedValueOnce([[CAJONES]]);
    expect((await request(app).post('/api/admin/recepcion-planta/0').set('x-user-email', CAJONES.email).send({})).status).toBe(400);

    const connOk = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn().mockResolvedValue([{ affectedRows: 1 }])
    };
    pool.query.mockResolvedValueOnce([[CAJONES]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connOk));
    const savePartial = await request(app)
      .post('/api/admin/recepcion-planta/2140486')
      .set('x-user-email', CAJONES.email)
      .send({
        observaciones: 'Faltan 2 cajones',
        cerrar_hoja_ruta: false,
        retornables: [{ id_remito_cajones_item: 5, cantidad_recibida: 3 }],
        devoluciones: [
          { NovedadId: 1, Productoid: 10, Id_cliente: 50, cantidad_informada: 2, cantidad_recibida: 2, fecha_vencimiento_informada: '2027-01-10', fecha_vencimiento_recibida: '2027-01-10' },
          { Productoid: 0 }
        ]
      });
    expect(savePartial.status).toBe(200);
    expect(connOk.commit).toHaveBeenCalled();

    pool.query.mockResolvedValueOnce([[CAJONES]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connOk));
    const saveClose = await request(app)
      .post('/api/admin/recepcion-planta/2140486')
      .set('x-user-email', CAJONES.email)
      .send({ cerrar_hoja_ruta: true, observaciones: 'Cerrada OK' });
    expect(saveClose.status).toBe(200);
    expect(saveClose.body.message).toContain('cerrada');

    const connFail = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn().mockRejectedValueOnce(new Error('tx fail'))
    };
    pool.query.mockResolvedValueOnce([[CAJONES]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connFail));
    expect((await request(app).post('/api/admin/recepcion-planta/2140486').set('x-user-email', CAJONES.email).send({ retornables: [{ id_remito_cajones_item: 5, cantidad_recibida: 1 }] })).status).toBe(500);
    expect(connFail.rollback).toHaveBeenCalled();

    // Configuración BCC + email de organización
    pool.query.mockResolvedValueOnce([[LOGISTICA]]).mockResolvedValueOnce([[{ clave: 'INFORME_EMAIL_BCC', valor: 'a@donyeyo.com.ar' }]]);
    expect((await request(app).get('/api/admin/configuracion').set('x-user-email', LOGISTICA.email)).status).toBe(200);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]).mockRejectedValueOnce(new Error('cfg err'));
    expect((await request(app).get('/api/admin/configuracion').set('x-user-email', LOGISTICA.email)).status).toBe(500);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    expect((await request(app).put('/api/admin/configuracion/x').set('x-user-email', LOGISTICA.email).send({ valor: 'a' })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({ query: jest.fn().mockResolvedValue([{ affectedRows: 1 }]) }));
    expect((await request(app).put('/api/admin/configuracion/INFORME_EMAIL_BCC').set('x-user-email', LOGISTICA.email).send({ valor: 'logistica@donyeyo.com.ar' })).status).toBe(200);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    withAuditConnection.mockRejectedValueOnce(new Error('upd cfg err'));
    expect((await request(app).put('/api/admin/configuracion/INFORME_EMAIL_BCC').set('x-user-email', LOGISTICA.email).send({ valor: 'a' })).status).toBe(500);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    expect((await request(app).put('/api/admin/organizaciones/0/email').set('x-user-email', LOGISTICA.email).send({ email: 'a@b.com' })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    expect((await request(app).put('/api/admin/organizaciones/10/email').set('x-user-email', LOGISTICA.email).send({ email: 'bad-mail' })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({ query: jest.fn().mockResolvedValue([{ affectedRows: 1 }]) }));
    expect((await request(app).put('/api/admin/organizaciones/10/email').set('x-user-email', LOGISTICA.email).send({ email: 'cliente@ok.com' })).status).toBe(200);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn({ query: jest.fn().mockResolvedValue([{ affectedRows: 1 }]) }));
    expect((await request(app).put('/api/admin/organizaciones/10/email').set('x-user-email', LOGISTICA.email).send({ email: '' })).status).toBe(200);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    withAuditConnection.mockRejectedValueOnce(new Error('org mail err'));
    expect((await request(app).put('/api/admin/organizaciones/10/email').set('x-user-email', LOGISTICA.email).send({ email: 'a@b.com' })).status).toBe(500);

    // Cobertura extra de branches en recepcion planta (estado=TODAS, campos vacíos/null)
    pool.query
      .mockResolvedValueOnce([[CAJONES]])
      .mockResolvedValueOnce([[{ total: 0 }]])
      .mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/admin/recepcion-planta?estado=TODAS').set('x-user-email', CAJONES.email)).status).toBe(200);

    const connMin = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      query: jest.fn().mockResolvedValue([{ affectedRows: 1 }])
    };
    pool.query.mockResolvedValueOnce([[CAJONES]]);
    withAuditConnection.mockImplementationOnce(async (_u, fn) => fn(connMin));
    expect((await request(app).post('/api/admin/recepcion-planta/2140486').set('x-user-email', CAJONES.email).send({
      retornables: [{ id_remito_cajones_item: 0 }],
      devoluciones: [{ Productoid: 10 }]
    })).status).toBe(200);
  });
});
