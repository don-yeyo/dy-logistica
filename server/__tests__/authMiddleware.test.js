jest.mock('../config/db', () => ({
  pool: { query: jest.fn() },
  withAuditConnection: jest.fn()
}));

const { pool } = require('../config/db');
const {
  authMiddleware,
  requireRole,
  requireRealRole,
  apiKeyGuard,
  resolveUserByEmail,
  resolveEntraOrImpersonatedUser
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
    const req2 = { headers: { 'x-user-email': 'inactivo@donyeyo.com.ar' }, query: {} };
    const res2 = createMockRes();
    await authMiddleware(req2, res2, next1);
    expect(res2.statusCode).toBe(403);
    expect(next1).not.toHaveBeenCalled();
  });

  test('authMiddleware rechaza query mock_email y rechaza x-user-email en producción', async () => {
    const reqMock = { headers: {}, query: { mock_email: 'ok@donyeyo.com.ar' } };
    const resMock = createMockRes();
    const next = jest.fn();
    await authMiddleware(reqMock, resMock, next);
    expect(resMock.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();

    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const reqProd = { headers: { 'x-user-email': 'ok@donyeyo.com.ar' }, query: {} };
    const resProd = createMockRes();
    await authMiddleware(reqProd, resProd, next);
    process.env.NODE_ENV = prevEnv;
    expect(resProd.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  test('authMiddleware asigna req.user y soporta simulación controlada para sysadmin en dev/test', async () => {
    pool.query.mockResolvedValueOnce([[{ id: 3, email: 'ok@donyeyo.com.ar', rol: 'chofer', activo: 1 }]]);
    const req = { headers: { 'x-user-email': ' OK@donyeyo.com.ar ' }, query: {} };
    const res = createMockRes();
    const next = jest.fn();

    await authMiddleware(req, res, next);
    expect(req.user.email).toBe('ok@donyeyo.com.ar');
    expect(req.realUser.email).toBe('ok@donyeyo.com.ar');
    expect(next).toHaveBeenCalledTimes(1);

    pool.query
      .mockResolvedValueOnce([[{ id: 1, email: 'admin@donyeyo.com.ar', rol: 'sysadmin', activo: 1 }]])
      .mockResolvedValueOnce([[{ id: 4, email: 'chofer@donyeyo.com.ar', rol: 'chofer', activo: 1 }]]);
    const reqImp = {
      headers: { 'x-user-email': 'admin@donyeyo.com.ar', 'x-impersonate-email': 'chofer@donyeyo.com.ar' },
      query: {}
    };
    const resImp = createMockRes();
    const nextImp = jest.fn();
    await authMiddleware(reqImp, resImp, nextImp);
    expect(reqImp.user.email).toBe('chofer@donyeyo.com.ar');
    expect(reqImp.realUser.email).toBe('admin@donyeyo.com.ar');
    expect(nextImp).toHaveBeenCalledTimes(1);

    // requireRealRole autoriza al sysadmin aunque esté simulando chofer
    const realGuard = requireRealRole('sysadmin');
    const resReal = createMockRes();
    const nextReal = jest.fn();
    realGuard(reqImp, resReal, nextReal);
    expect(nextReal).toHaveBeenCalledTimes(1);
  });

  test('authMiddleware retorna 403 si sysadmin intenta simular usuario inexistente y requireRealRole bloquea roles no autorizados', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id: 1, email: 'admin@donyeyo.com.ar', rol: 'sysadmin', activo: 1 }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);
    const req = {
      headers: { 'x-user-email': 'admin@donyeyo.com.ar', 'x-impersonate-email': 'ghost@donyeyo.com.ar' },
      query: {}
    };
    const res = createMockRes();
    const next = jest.fn();
    await authMiddleware(req, res, next);
    expect(res.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();

    // Bearer token inválido pasa por createEntraAuthMiddleware -> 401
    const prevTenant = process.env.AZURE_AD_TENANT_ID;
    const prevClient = process.env.AZURE_AD_CLIENT_ID;
    process.env.AZURE_AD_TENANT_ID = '00000000-0000-0000-0000-000000000001';
    process.env.AZURE_AD_CLIENT_ID = '00000000-0000-0000-0000-000000000002';
    const reqBearer = { headers: { authorization: 'Bearer invalid.jwt.token' }, query: {} };
    const resBearer = createMockRes();
    await authMiddleware(reqBearer, resBearer, next);
    process.env.AZURE_AD_TENANT_ID = prevTenant;
    process.env.AZURE_AD_CLIENT_ID = prevClient;
    expect(resBearer.statusCode).toBe(401);

    // requireRealRole bloquea chofer
    const realGuard = requireRealRole('sysadmin');
    const resDeny = createMockRes();
    realGuard({ user: { rol: 'chofer' } }, resDeny, next);
    expect(resDeny.statusCode).toBe(403);

    // Error inesperado en authMiddleware -> 500
    const reqErr = { headers: { 'x-user-email': 'boom@donyeyo.com.ar' }, query: {} };
    Object.defineProperty(reqErr.headers, 'x-impersonate-email', {
      get() {
        throw new Error('header crash');
      }
    });
    pool.query.mockResolvedValueOnce([[{ id: 1, email: 'boom@donyeyo.com.ar', rol: 'sysadmin', activo: 1 }]]);
    const resErr = createMockRes();
    await authMiddleware(reqErr, resErr, next);
    expect(resErr.statusCode).toBe(500);
  });

  test('resolveEntraOrImpersonatedUser valida usuario, estado y simulación sysadmin', async () => {
    const prevImp = process.env.ALLOW_SYSADMIN_IMPERSONATION;
    process.env.ALLOW_SYSADMIN_IMPERSONATION = 'true';

    pool.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]]);
    await expect(resolveEntraOrImpersonatedUser({ email: 'no@donyeyo.com.ar' }, { headers: {} })).rejects.toMatchObject({ statusCode: 403 });

    pool.query.mockResolvedValueOnce([[{ id: 2, email: 'off@donyeyo.com.ar', rol: 'chofer', activo: 0 }]]);
    await expect(resolveEntraOrImpersonatedUser({ email: 'off@donyeyo.com.ar' }, { headers: {} })).rejects.toMatchObject({ statusCode: 403 });

    pool.query.mockResolvedValueOnce([[{ id: 3, email: 'ok@donyeyo.com.ar', rol: 'chofer', activo: 1 }]]);
    const reqNormal = { headers: {} };
    const uNormal = await resolveEntraOrImpersonatedUser({ email: 'ok@donyeyo.com.ar' }, reqNormal);
    expect(uNormal.email).toBe('ok@donyeyo.com.ar');
    expect(reqNormal.realUser.email).toBe('ok@donyeyo.com.ar');

    pool.query
      .mockResolvedValueOnce([[{ id: 1, email: 'admin@donyeyo.com.ar', rol: 'sysadmin', activo: 1 }]])
      .mockResolvedValueOnce([[{ id: 4, email: 'ch@donyeyo.com.ar', rol: 'chofer', activo: 1 }]]);
    const reqImp = { headers: { 'x-impersonate-email': 'ch@donyeyo.com.ar' } };
    const uImp = await resolveEntraOrImpersonatedUser({ email: 'admin@donyeyo.com.ar' }, reqImp);
    expect(uImp.email).toBe('ch@donyeyo.com.ar');
    expect(reqImp.realUser.email).toBe('admin@donyeyo.com.ar');

    pool.query
      .mockResolvedValueOnce([[{ id: 1, email: 'admin@donyeyo.com.ar', rol: 'sysadmin', activo: 1 }]])
      .mockResolvedValueOnce([[{ id: 5, email: 'inact@donyeyo.com.ar', rol: 'chofer', activo: 0 }]]);
    await expect(
      resolveEntraOrImpersonatedUser(
        { email: 'admin@donyeyo.com.ar' },
        { headers: { 'x-impersonate-email': 'inact@donyeyo.com.ar' } }
      )
    ).rejects.toMatchObject({ statusCode: 403 });

    if (prevImp === undefined) delete process.env.ALLOW_SYSADMIN_IMPERSONATION;
    else process.env.ALLOW_SYSADMIN_IMPERSONATION = prevImp;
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
