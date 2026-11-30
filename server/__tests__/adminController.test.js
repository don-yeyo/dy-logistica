jest.mock('../config/db', () => ({
  pool: { query: jest.fn() },
  withAuditConnection: jest.fn()
}));

const request = require('supertest');
const { pool, withAuditConnection } = require('../config/db');
const app = require('../app');

const SYSADMIN = {
  id: 1,
  email: 'gabrielt@donyeyo.com.ar',
  nombre: 'Gabriel T.',
  rol: 'sysadmin',
  activo: 1
};

const LOGISTICA = {
  id: 2,
  email: 'logistica@donyeyo.com.ar',
  nombre: 'Equipo Logistica',
  rol: 'logistica',
  activo: 1
};

describe('AdminController', () => {
  test('GET /api/admin/dashboard retorna KPIs y eventos auditoría para sysadmin', async () => {
    pool.query
      .mockResolvedValueOnce([[SYSADMIN]])
      .mockResolvedValueOnce([[{ total_hojas_ruta_activas: 5 }]])
      .mockResolvedValueOnce([[{ total_items: 20, items_confirmados: 10, items_con_diferencia: 2, total_unidades_remitidas: 100, total_unidades_entregadas: 95 }]])
      .mockResolvedValueOnce([[{ total_devoluciones_cabeceras: 3, total_devoluciones_items: 4, total_unidades_devueltas: 8 }]])
      .mockResolvedValueOnce([[{ cajones_entregados: 12, cajones_devueltos: 10 }]])
      .mockResolvedValueOnce([[{ rol: 'chofer', cantidad: 4 }, { rol: 'sysadmin', cantidad: 1 }]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952' }]])
      .mockResolvedValueOnce([[{ id_auditoria: 1, tabla_nombre: 'APP_USUARIOS', operacion: 'INSERT' }]]);

    const res = await request(app)
      .get('/api/admin/dashboard')
      .set('x-user-email', SYSADMIN.email);

    expect(res.status).toBe(200);
    expect(res.body.kpis.cajones_diferencia).toBe(2);
    expect(res.body.ultimos_eventos_auditoria).toHaveLength(1);
  });

  test('GET /api/admin/hojas-ruta y /api/admin/hojas-ruta/:id aplican filtros y retornan detalle', async () => {
    pool.query
      .mockResolvedValueOnce([[LOGISTICA]])
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952' }]]);

    const listRes = await request(app)
      .get('/api/admin/hojas-ruta?q=25952&estado_descarga=PARCIAL&fecha_desde=2026-11-01&fecha_hasta=2026-11-30')
      .set('x-user-email', LOGISTICA.email);
    expect(listRes.status).toBe(200);
    expect(listRes.body.pagination.total).toBe(1);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    const badId = await request(app)
      .get('/api/admin/hojas-ruta/abc')
      .set('x-user-email', LOGISTICA.email);
    expect(badId.status).toBe(400);

    pool.query
      .mockResolvedValueOnce([[LOGISTICA]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, Hoja_de_ruta: '25952' }]])
      .mockResolvedValueOnce([[{ Hojarutaitemid: 1 }]])
      .mockResolvedValueOnce([[{ id_remito_devoluciones_item: 2 }]])
      .mockResolvedValueOnce([[{ Cliente: 'Cli', cajones_entregados: 5, cajones_devueltos: 3 }]]);

    const detRes = await request(app)
      .get('/api/admin/hojas-ruta/2140486')
      .set('x-user-email', LOGISTICA.email);
    expect(detRes.status).toBe(200);
    expect(detRes.body.cajones[0].diferencia).toBe(2);
  });

  test('GET /api/admin/devoluciones y /api/admin/cajones soportan pestañas y filtros', async () => {
    pool.query
      .mockResolvedValueOnce([[LOGISTICA]])
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([[{ id_remito_devoluciones_item: 10 }]])
      .mockResolvedValueOnce([[{ Hojarutaitemid: 20 }]]);

    const devRes = await request(app)
      .get('/api/admin/devoluciones?q=Salame&tipo=F%C3%ADsico&tab=all')
      .set('x-user-email', LOGISTICA.email);
    expect(devRes.status).toBe(200);
    expect(devRes.body.devoluciones).toHaveLength(1);
    expect(devRes.body.faltantes).toHaveLength(1);

    pool.query
      .mockResolvedValueOnce([[LOGISTICA]])
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([[{ Transaccionid: 2140486, cajones_entregados: 8, cajones_devueltos: 5 }]]);

    const cajRes = await request(app)
      .get('/api/admin/cajones?q=BULNES&solo_con_diferencia=true')
      .set('x-user-email', LOGISTICA.email);
    expect(cajRes.status).toBe(200);
    expect(cajRes.body.cajones[0].diferencia).toBe(3);
  });

  test('CRUD /api/admin/usuarios y GET /organizaciones respetan RBAC y validaciones', async () => {
    pool.query
      .mockResolvedValueOnce([[LOGISTICA]])
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([[{ id: 3, rol: 'chofer' }]]);
    const listUsersRes = await request(app)
      .get('/api/admin/usuarios?q=chofer')
      .set('x-user-email', LOGISTICA.email);
    expect(listUsersRes.status).toBe(200);

    pool.query
      .mockResolvedValueOnce([[SYSADMIN]])
      .mockResolvedValueOnce([[{ Organizacionid: 406, Nombre: 'Transp' }]]);
    const orgsRes = await request(app)
      .get('/api/admin/organizaciones?q=406')
      .set('x-user-email', SYSADMIN.email);
    expect(orgsRes.status).toBe(200);

    // Validación RBAC: logística no puede crear sysadmin
    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    const rbacCreate = await request(app)
      .post('/api/admin/usuarios')
      .set('x-user-email', LOGISTICA.email)
      .send({ email: 'nuevo@donyeyo.com.ar', nombre: 'Nuevo', rol: 'sysadmin' });
    expect(rbacCreate.status).toBe(403);

    // Creación exitosa sysadmin
    const connCreate = {
      query: jest.fn()
        .mockResolvedValueOnce([[]])
        .mockResolvedValueOnce([[{ Codigo: '406' }]])
        .mockResolvedValueOnce([{ insertId: 10 }])
    };
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connCreate));
    pool.query
      .mockResolvedValueOnce([[SYSADMIN]])
      .mockResolvedValueOnce([[{ id: 10, email: 'nuevo@donyeyo.com.ar', rol: 'chofer' }]]);

    const okCreate = await request(app)
      .post('/api/admin/usuarios')
      .set('x-user-email', SYSADMIN.email)
      .send({ email: 'nuevo@donyeyo.com.ar', nombre: 'Nuevo', rol: 'chofer', organizacion_id: 406 });
    expect(okCreate.status).toBe(201);

    // Update usuario: prevenir auto-desactivación
    pool.query
      .mockResolvedValueOnce([[SYSADMIN]])
      .mockResolvedValueOnce([[SYSADMIN]]);
    const selfDisable = await request(app)
      .put('/api/admin/usuarios/1')
      .set('x-user-email', SYSADMIN.email)
      .send({ activo: false });
    expect(selfDisable.status).toBe(400);

    // Update exitoso
    const connUpd = { query: jest.fn().mockResolvedValue([{ affectedRows: 1 }]) };
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connUpd));
    pool.query
      .mockResolvedValueOnce([[SYSADMIN]])
      .mockResolvedValueOnce([[{ id: 10, email: 'nuevo@donyeyo.com.ar', rol: 'chofer', organizacion_id: 406, activo: 1 }]])
      .mockResolvedValueOnce([[{ id: 10, nombre: 'Editado', rol: 'chofer' }]]);
    const okUpd = await request(app)
      .put('/api/admin/usuarios/10')
      .set('x-user-email', SYSADMIN.email)
      .send({ nombre: 'Editado', activo: 1 });
    expect(okUpd.status).toBe(200);

    // Delete usuario: prevenir auto-eliminación y permitir borrar otro
    pool.query
      .mockResolvedValueOnce([[SYSADMIN]])
      .mockResolvedValueOnce([[SYSADMIN]]);
    const selfDel = await request(app)
      .delete('/api/admin/usuarios/1')
      .set('x-user-email', SYSADMIN.email);
    expect(selfDel.status).toBe(400);

    pool.query
      .mockResolvedValueOnce([[SYSADMIN]])
      .mockResolvedValueOnce([[{ id: 10, email: 'nuevo@donyeyo.com.ar', rol: 'chofer' }]]);
    const okDel = await request(app)
      .delete('/api/admin/usuarios/10')
      .set('x-user-email', SYSADMIN.email);
    expect(okDel.status).toBe(200);
  });

  test('GET /api/admin/auditoria exclusivo sysadmin y soporta filtros', async () => {
    pool.query.mockResolvedValueOnce([[LOGISTICA]]);
    const denied = await request(app)
      .get('/api/admin/auditoria')
      .set('x-user-email', LOGISTICA.email);
    expect(denied.status).toBe(403);

    pool.query
      .mockResolvedValueOnce([[SYSADMIN]])
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([[{ id_auditoria: 99, tabla_nombre: 'APP_SUGERENCIAS', operacion: 'INSERT' }]]);

    const okAud = await request(app)
      .get('/api/admin/auditoria?tabla=APP_SUGERENCIAS&operacion=INSERT&usuario=gabriel')
      .set('x-user-email', SYSADMIN.email);
    expect(okAud.status).toBe(200);
    expect(okAud.body.auditoria).toHaveLength(1);
  });
});

describe('AdminController - ramas de validación, filtros y errores', () => {
  test('maneja errores DB 500 en dashboard, hojas-ruta, detalle, devoluciones, cajones, usuarios, organizaciones y auditoría', async () => {
    const authFailThenDbErr = async (method, url) => {
      pool.query
        .mockResolvedValueOnce([[SYSADMIN]])
        .mockRejectedValueOnce(new Error('DB err'));
      const r = await request(app)[method](url).set('x-user-email', SYSADMIN.email);
      expect(r.status).toBe(500);
    };

    await authFailThenDbErr('get', '/api/admin/dashboard');
    await authFailThenDbErr('get', '/api/admin/hojas-ruta');
    await authFailThenDbErr('get', '/api/admin/hojas-ruta/2140486');
    await authFailThenDbErr('get', '/api/admin/devoluciones');
    await authFailThenDbErr('get', '/api/admin/cajones');
    await authFailThenDbErr('get', '/api/admin/usuarios');
    await authFailThenDbErr('get', '/api/admin/organizaciones');
    await authFailThenDbErr('get', '/api/admin/auditoria');
  });

  test('getHojasRutaAdmin cubre todos los filtros estado_descarga y 404 detalle', async () => {
    for (const est of ['PENDIENTE', 'COMPLETA', 'CON_DIFERENCIAS', 'TODOS']) {
      pool.query
        .mockResolvedValueOnce([[LOGISTICA]])
        .mockResolvedValueOnce([[{ total: 0 }]])
        .mockResolvedValueOnce([[]]);
      const r = await request(app)
        .get(`/api/admin/hojas-ruta?estado_descarga=${est}`)
        .set('x-user-email', LOGISTICA.email);
      expect(r.status).toBe(200);
    }

    pool.query
      .mockResolvedValueOnce([[SYSADMIN]])
      .mockResolvedValueOnce([[]]);
    const nf = await request(app)
      .get('/api/admin/hojas-ruta/999999')
      .set('x-user-email', SYSADMIN.email);
    expect(nf.status).toBe(404);
  });

  test('getDevolucionesAdmin cubre tab=devoluciones y tab=faltantes, y getCajonesAdmin sin filtros', async () => {
    pool.query
      .mockResolvedValueOnce([[LOGISTICA]])
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([[{ id_remito_devoluciones_item: 1 }]]);
    const onlyDev = await request(app)
      .get('/api/admin/devoluciones?tab=devoluciones&tipo=Virtual')
      .set('x-user-email', LOGISTICA.email);
    expect(onlyDev.status).toBe(200);
    expect(onlyDev.body.faltantes).toEqual([]);

    pool.query
      .mockResolvedValueOnce([[LOGISTICA]])
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([[{ Hojarutaitemid: 2 }]]);
    const onlyFalt = await request(app)
      .get('/api/admin/devoluciones?tab=faltantes')
      .set('x-user-email', LOGISTICA.email);
    expect(onlyFalt.status).toBe(200);
    expect(onlyFalt.body.devoluciones).toEqual([]);

    pool.query
      .mockResolvedValueOnce([[LOGISTICA]])
      .mockResolvedValueOnce([[{ total: 0 }]])
      .mockResolvedValueOnce([[]]);
    const cajEmpty = await request(app)
      .get('/api/admin/cajones')
      .set('x-user-email', LOGISTICA.email);
    expect(cajEmpty.status).toBe(200);
  });

  test('createUsuario, updateUsuario y deleteUsuario cubren validaciones 400, 403, 404, 409 y 500', async () => {
    // createUsuario email inválido, nombre vacío, rol inválido, duplicado 409, error 500
    for (const body of [
      { email: 'mal', nombre: 'A', rol: 'chofer' },
      { email: 'ok@donyeyo.com.ar', nombre: '', rol: 'chofer' },
      { email: 'ok@donyeyo.com.ar', nombre: 'A', rol: 'otro' }
    ]) {
      pool.query.mockResolvedValueOnce([[SYSADMIN]]);
      const r = await request(app).post('/api/admin/usuarios').set('x-user-email', SYSADMIN.email).send(body);
      expect(r.status).toBe(400);
    }

    withAuditConnection.mockRejectedValueOnce(Object.assign(new Error('dup'), { status: 409 }));
    pool.query.mockResolvedValueOnce([[SYSADMIN]]);
    const r409 = await request(app)
      .post('/api/admin/usuarios')
      .set('x-user-email', SYSADMIN.email)
      .send({ email: 'dup@donyeyo.com.ar', nombre: 'Dup', rol: 'chofer' });
    expect(r409.status).toBe(409);

    withAuditConnection.mockRejectedValueOnce(new Error('unexpected'));
    pool.query.mockResolvedValueOnce([[SYSADMIN]]);
    const r500c = await request(app)
      .post('/api/admin/usuarios')
      .set('x-user-email', SYSADMIN.email)
      .send({ email: 'ok@donyeyo.com.ar', nombre: 'Ok', rol: 'chofer' });
    expect(r500c.status).toBe(500);

    // updateUsuario id inválido, 404, rol inválido, RBAC logística, resuelto código org, error 500
    pool.query.mockResolvedValueOnce([[SYSADMIN]]);
    expect((await request(app).put('/api/admin/usuarios/abc').set('x-user-email', SYSADMIN.email).send({})).status).toBe(400);

    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[]]);
    expect((await request(app).put('/api/admin/usuarios/99').set('x-user-email', SYSADMIN.email).send({})).status).toBe(404);

    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[{ id: 10, email: 'c@donyeyo.com.ar', rol: 'chofer', activo: 1 }]]);
    expect((await request(app).put('/api/admin/usuarios/10').set('x-user-email', SYSADMIN.email).send({ rol: 'invalid' })).status).toBe(400);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]).mockResolvedValueOnce([[SYSADMIN]]);
    expect((await request(app).put('/api/admin/usuarios/1').set('x-user-email', LOGISTICA.email).send({ nombre: 'X' })).status).toBe(403);

    const connUpdOrg = {
      query: jest.fn().mockResolvedValueOnce([[{ Codigo: '406' }]]).mockResolvedValueOnce([{ affectedRows: 1 }])
    };
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connUpdOrg));
    pool.query
      .mockResolvedValueOnce([[SYSADMIN]])
      .mockResolvedValueOnce([[{ id: 10, email: 'c@donyeyo.com.ar', nombre: 'C', rol: 'chofer', organizacion_id: null, codigo_chofer: null, activo: 1 }]])
      .mockResolvedValueOnce([[{ id: 10, codigo_chofer: '406' }]]);
    expect((await request(app).put('/api/admin/usuarios/10').set('x-user-email', SYSADMIN.email).send({ organizacion_id: 406, codigo_chofer: '' })).status).toBe(200);

    withAuditConnection.mockRejectedValueOnce(new Error('upd crash'));
    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[{ id: 10, email: 'c@donyeyo.com.ar', rol: 'chofer', activo: 1 }]]);
    expect((await request(app).put('/api/admin/usuarios/10').set('x-user-email', SYSADMIN.email).send({ nombre: 'Z' })).status).toBe(500);

    // deleteUsuario id inválido, 404, RBAC logística, logística desactiva chofer, error 500
    pool.query.mockResolvedValueOnce([[SYSADMIN]]);
    expect((await request(app).delete('/api/admin/usuarios/0').set('x-user-email', SYSADMIN.email)).status).toBe(400);

    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[]]);
    expect((await request(app).delete('/api/admin/usuarios/99').set('x-user-email', SYSADMIN.email)).status).toBe(404);

    pool.query.mockResolvedValueOnce([[LOGISTICA]]).mockResolvedValueOnce([[SYSADMIN]]);
    expect((await request(app).delete('/api/admin/usuarios/1').set('x-user-email', LOGISTICA.email)).status).toBe(403);

    const connLogDel = { query: jest.fn().mockResolvedValueOnce([{ affectedRows: 1 }]) };
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connLogDel));
    pool.query.mockResolvedValueOnce([[LOGISTICA]]).mockResolvedValueOnce([[{ id: 10, email: 'c@donyeyo.com.ar', rol: 'chofer' }]]);
    const okLogDel = await request(app).delete('/api/admin/usuarios/10').set('x-user-email', LOGISTICA.email);
    expect(okLogDel.status).toBe(200);

    withAuditConnection.mockRejectedValueOnce(new Error('del crash'));
    pool.query.mockResolvedValueOnce([[SYSADMIN]]).mockResolvedValueOnce([[{ id: 10, email: 'c@donyeyo.com.ar', rol: 'chofer' }]]);
    expect((await request(app).delete('/api/admin/usuarios/10').set('x-user-email', SYSADMIN.email)).status).toBe(500);
  });

  test('dashboard y listados cubren filas vacías, fallbacks || 0 y createUsuario con activo=false', async () => {
    // getDashboard cuando todas las queries retornan vacío ([[]]) como LOGISTICA y SYSADMIN
    pool.query
      .mockResolvedValueOnce([[LOGISTICA]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);
    const dashLog = await request(app).get('/api/admin/dashboard').set('x-user-email', LOGISTICA.email);
    expect(dashLog.status).toBe(200);
    expect(dashLog.body.kpis.total_hojas_ruta_activas).toBe(0);
    expect(dashLog.body.ultimos_eventos_auditoria).toEqual([]);

    pool.query
      .mockResolvedValueOnce([[SYSADMIN]])
      .mockResolvedValueOnce([[{}]])
      .mockResolvedValueOnce([[{}]])
      .mockResolvedValueOnce([[{}]])
      .mockResolvedValueOnce([[{}]])
      .mockResolvedValueOnce([[{ rol: 'chofer', cantidad: null }]])
      .mockResolvedValueOnce([null])
      .mockResolvedValueOnce([null]);
    const dashSys = await request(app).get('/api/admin/dashboard').set('x-user-email', SYSADMIN.email);
    expect(dashSys.status).toBe(200);
    expect(dashSys.body.kpis.cajones_diferencia).toBe(0);

    // createUsuario body vacío -> 400; body válido con activo=false y sin opcionales -> 201
    pool.query.mockResolvedValueOnce([[SYSADMIN]]);
    expect((await request(app).post('/api/admin/usuarios').set('x-user-email', SYSADMIN.email).send({})).status).toBe(400);

    const connInactive = {
      query: jest.fn()
        .mockResolvedValueOnce([[]])
        .mockResolvedValueOnce([{ insertId: 55 }])
    };
    withAuditConnection.mockImplementation(async (_u, fn) => fn(connInactive));
    pool.query
      .mockResolvedValueOnce([[SYSADMIN]])
      .mockResolvedValueOnce([[{ id: 55, email: 'inactivo@donyeyo.com.ar', rol: 'logistica', activo: 0 }]]);
    const crInact = await request(app)
      .post('/api/admin/usuarios')
      .set('x-user-email', SYSADMIN.email)
      .send({ email: 'inactivo@donyeyo.com.ar', nombre: 'Inactivo', rol: 'logistica', activo: false });
    expect(crInact.status).toBe(201);
  });
});
