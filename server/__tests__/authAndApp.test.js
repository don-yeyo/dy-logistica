jest.mock('../config/db', () => ({
  pool: { query: jest.fn() },
  withAuditConnection: jest.fn()
}));

const request = require('supertest');
const { pool } = require('../config/db');
const app = require('../app');
const authController = require('../controllers/authController');

describe('App routes & AuthController', () => {
  test('GET /api/health responde ok y GET ruta inexistente responde 404', async () => {
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body).toEqual(expect.objectContaining({ ok: true, name: 'DY-LOGISTICA-API' }));

    const notFound = await request(app).get('/api/no-existe-esta-ruta');
    expect(notFound.status).toBe(404);
    expect(notFound.body.ok).toBe(false);
  });

  test('GET /api/auth/me retorna datos y rutas para sysadmin', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id: 1, email: 'admin@donyeyo.com.ar', nombre: 'Admin', rol: 'sysadmin', activo: 1 }]])
      .mockResolvedValueOnce([[{ Hoja_de_ruta: '25952' }]]);

    const res = await request(app)
      .get('/api/auth/me')
      .set('x-user-email', 'admin@donyeyo.com.ar');

    expect(res.status).toBe(200);
    expect(res.body.user.rol).toBe('sysadmin');
    expect(res.body.stats.hojas_ruta_activas).toEqual(['25952']);
  });

  test('GET /api/auth/me soporta chofer con organizacion_id, chofer sin organizacion_id y error de subconsulta', async () => {
    pool.query
      .mockResolvedValueOnce([
        [{ id: 3, email: 'chofer@donyeyo.com.ar', nombre: 'Chofer', rol: 'chofer', organizacion_id: 406, codigo_chofer: '2022', activo: 1 }]
      ])
      .mockResolvedValueOnce([[{ Hoja_de_ruta: '26000' }]]);

    const resMapped = await request(app)
      .get('/api/auth/me')
      .set('x-user-email', 'chofer@donyeyo.com.ar');
    expect(resMapped.status).toBe(200);
    expect(resMapped.body.stats.hojas_ruta_activas).toEqual(['26000']);

    pool.query
      .mockResolvedValueOnce([
        [{ id: 4, email: 'ch2@donyeyo.com.ar', nombre: 'Ch2', rol: 'chofer', organizacion_id: null, activo: 1 }]
      ])
      .mockRejectedValueOnce(new Error('view timeout'));

    const resUnmapped = await request(app)
      .get('/api/auth/me')
      .set('x-user-email', 'ch2@donyeyo.com.ar');
    expect(resUnmapped.status).toBe(200);
    expect(resUnmapped.body.stats.hojas_ruta_activas).toEqual([]);
  });

  test('authController.getMe retorna 500 si req.user es inválido', async () => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await authController.getMe({ user: null }, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });

  test('GET /api/auth/users lista usuarios activos y maneja error 500', async () => {
    pool.query.mockResolvedValueOnce([[{ id: 1, email: 'admin@donyeyo.com.ar', rol: 'sysadmin' }]]);

    const okRes = await request(app).get('/api/auth/users');
    expect(okRes.status).toBe(200);
    expect(okRes.body.users).toHaveLength(1);

    pool.query.mockRejectedValueOnce(new Error('DB crash'));
    const errRes = await request(app).get('/api/auth/users');
    expect(errRes.status).toBe(500);
  });

  test('POST JSON malformado dispara el error handler global de app.js', async () => {
    const res = await request(app)
      .post('/api/auth/me')
      .set('Content-Type', 'application/json')
      .send('{"malformed":');
    expect(res.status).toBe(400);
    expect(res.body.ok).toBe(false);
  });

  test('GET /api/auth/users en producción exige Bearer token y sysadmin real', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const res = await request(app).get('/api/auth/users');
    process.env.NODE_ENV = prevEnv;
    expect(res.status).toBe(401);
  });

  test('CORS estricto bloquea orígenes no autorizados en producción', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevCors = process.env.CORS_ALLOWED_ORIGINS;
    process.env.NODE_ENV = 'production';
    process.env.CORS_ALLOWED_ORIGINS = 'https://dy-logistica2.netlify.app';
    let prodApp;
    jest.isolateModules(() => {
      prodApp = require('../app');
    });
    const blockedRes = await request(prodApp)
      .get('/api/health')
      .set('Origin', 'https://malicioso.example.com');
    process.env.NODE_ENV = prevEnv;
    if (prevCors === undefined) delete process.env.CORS_ALLOWED_ORIGINS;
    else process.env.CORS_ALLOWED_ORIGINS = prevCors;
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body.ok).toBe(false);
  });

  test('app.js carga configuración production/development y UPLOAD_DIR custom', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevUpload = process.env.UPLOAD_DIR;
    jest.isolateModules(() => {
      process.env.NODE_ENV = 'production';
      process.env.UPLOAD_DIR = 'custom-uploads';
      const prodApp = require('../app');
      expect(prodApp).toBeDefined();
    });
    jest.isolateModules(() => {
      process.env.NODE_ENV = 'development';
      delete process.env.UPLOAD_DIR;
      const devApp = require('../app');
      expect(devApp).toBeDefined();
    });
    process.env.NODE_ENV = prevEnv;
    if (prevUpload === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = prevUpload;
  });
});
