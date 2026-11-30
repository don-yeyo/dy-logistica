jest.mock('../config/db', () => ({
  pool: { query: jest.fn() },
  withAuditConnection: jest.fn()
}));

const { pool } = require('../config/db');
const {
  authMiddleware,
  requireRole,
  apiKeyGuard,
  resolveUserByEmail
} = require('../middlewares/authMiddleware');

function createMockRes() {
  const res = { statusCode: 200, body: null };
  res.status = jest.fn((code) => {
    res.statusCode = code;
    return res;
  });
  res.json = jest.fn((payload) => {
    res.body = payload;
    return res;
  });
  return res;
}

describe('authMiddleware', () => {
  const originalApiKey = process.env.API_SECRET_KEY;

  afterEach(() => {
    if (originalApiKey === undefined) delete process.env.API_SECRET_KEY;
    else process.env.API_SECRET_KEY = originalApiKey;
  });

  test('resolveUserByEmail retorna usuario desde APP_USUARIOS', async () => {
    pool.query.mockResolvedValueOnce([
      [{ id: 1, email: 'chofer@donyeyo.com.ar', rol: 'chofer', organizacion_id: 406, activo: 1 }]
    ]);

    const user = await resolveUserByEmail('chofer@donyeyo.com.ar');
    expect(user).toEqual(expect.objectContaining({ id: 1, organizacion_id: 406 }));
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('resolveUserByEmail hace fallback a ORGANIZACION.EMail y maneja error DB', async () => {
    pool.query
      .mockRejectedValueOnce(new Error('APP_USUARIOS error'))
      .mockResolvedValueOnce([
        [{ Organizacionid: 500, Codigo: '500', Nombre: 'Transp X', EMail: 'x@donyeyo.com.ar', Activo: Buffer.from([1]) }]
      ]);

    const user = await resolveUserByEmail('x@donyeyo.com.ar');
    expect(user).toEqual(
      expect.objectContaining({ id: 500, rol: 'chofer', organizacion_id: 500, activo: 0 })
    );

    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([
        [{ Organizacionid: 501, Codigo: null, Nombre: null, EMail: null, Activo: 1 }]
      ]);
    const activeOrgUser = await resolveUserByEmail('active@donyeyo.com.ar');
    expect(activeOrgUser.activo).toBe(1);
    expect(activeOrgUser.nombre).toBe('active');

    pool.query.mockResolvedValueOnce([[]]).mockRejectedValueOnce(new Error('ORG error'));
    const nullUser = await resolveUserByEmail('none@donyeyo.com.ar');
    expect(nullUser).toBeNull();
  });

  test('authMiddleware retorna 401 sin header de email', async () => {
    const req = { headers: {}, query: {} };
    const res = createMockRes();
    const next = jest.fn();

    await authMiddleware(req, res, next);
    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  test('authMiddleware retorna 403 cuando usuario no existe o está inactivo', async () => {
    pool.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]);
    const req1 = { headers: { 'x-user-email': 'NOEXISTE@donyeyo.com.ar' }, query: {} };
    const res1 = createMockRes();
    const next1 = jest.fn();

    await authMiddleware(req1, res1, next1);
    expect(res1.statusCode).toBe(403);

    pool.query.mockResolvedValueOnce([[{ id: 2, email: 'inactivo@donyeyo.com.ar', activo: 0 }]]);
    const req2 = { headers: { 'x-ms-client-principal-name': 'inactivo@donyeyo.com.ar' }, query: {} };
    const res2 = createMockRes();
    await authMiddleware(req2, res2, next1);
    expect(res2.statusCode).toBe(403);
    expect(next1).not.toHaveBeenCalled();
  });

  test('authMiddleware asigna req.user y llama next() cuando está activo', async () => {
    pool.query.mockResolvedValueOnce([[{ id: 3, email: 'ok@donyeyo.com.ar', rol: 'chofer', activo: 1 }]]);
    const req = { headers: {}, query: { mock_email: ' OK@donyeyo.com.ar ' } };
    const res = createMockRes();
    const next = jest.fn();

    await authMiddleware(req, res, next);
    expect(req.user.email).toBe('ok@donyeyo.com.ar');
    expect(next).toHaveBeenCalledTimes(1);
  });

  test('requireRole valida roles permitidos', () => {
    const guard = requireRole('sysadmin', 'logistica');
    const res1 = createMockRes();
    const next = jest.fn();

    guard({ user: { rol: 'chofer' } }, res1, next);
    expect(res1.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();

    const res2 = createMockRes();
    guard({ user: { rol: 'sysadmin' } }, res2, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  test('apiKeyGuard valida clave si está configurada', () => {
    const next = jest.fn();
    delete process.env.API_SECRET_KEY;
    apiKeyGuard({ headers: {}, query: {} }, createMockRes(), next);
    expect(next).toHaveBeenCalledTimes(1);

    process.env.API_SECRET_KEY = 'secret-123';
    const resBad = createMockRes();
    apiKeyGuard({ headers: {}, query: {} }, resBad, next);
    expect(resBad.statusCode).toBe(403);

    apiKeyGuard({ headers: { 'x-api-key': 'secret-123' }, query: {} }, createMockRes(), next);
    expect(next).toHaveBeenCalledTimes(2);
  });
});
