import {
  decodeJwtExp,
  isTokenExpiringSoon,
  createSilentRefreshTokenManager
} from '../tokenExpiry';

function makeJwt(payload) {
  const encode = (obj) =>
    Buffer.from(JSON.stringify(obj))
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(payload)}.sig`;
}

describe('tokenExpiry', () => {
  const nowSec = Math.floor(Date.now() / 1000);

  test('decodeJwtExp decodifica exp válido y maneja formatos inválidos', () => {
    const exp = nowSec + 3600;
    const token = makeJwt({ sub: 'u1', exp });
    expect(decodeJwtExp(token)).toBe(exp);
    expect(decodeJwtExp(null)).toBeNull();
    expect(decodeJwtExp('not-a-jwt')).toBeNull();
    expect(decodeJwtExp('a.b.c')).toBeNull();
    expect(decodeJwtExp(makeJwt({ sub: 'no-exp' }))).toBeNull();
    expect(decodeJwtExp(makeJwt({ exp: -5 }))).toBeNull();
  });

  test('isTokenExpiringSoon detecta expirados, próximos a vencer y vigentes', () => {
    const fresh = makeJwt({ exp: nowSec + 1800 });
    const expiring = makeJwt({ exp: nowSec + 120 });
    const expired = makeJwt({ exp: nowSec - 60 });

    expect(isTokenExpiringSoon(fresh, 300, nowSec)).toBe(false);
    expect(isTokenExpiringSoon(expiring, 300, nowSec)).toBe(true);
    expect(isTokenExpiringSoon(expired, 300, nowSec)).toBe(true);
    expect(isTokenExpiringSoon(null, 300, nowSec)).toBe(true);
    expect(isTokenExpiringSoon('bad.token.val', 300, nowSec)).toBe(true);
  });

  test('createSilentRefreshTokenManager reutiliza cache vigente y renueva proactivamente al acercarse exp', async () => {
    const fresh = makeJwt({ exp: nowSec + 1800 });
    const renewed = makeJwt({ exp: nowSec + 3600 });
    const acquireSilent = jest.fn().mockResolvedValue(renewed);

    const mgr = createSilentRefreshTokenManager({
      acquireSilent,
      marginSeconds: 300,
      initialToken: fresh
    });

    // Cache hit sin llamar a acquireSilent
    await expect(mgr.getToken()).resolves.toBe(fresh);
    expect(acquireSilent).not.toHaveBeenCalled();

    // Token próximo a vencer dispara renovación silenciosa con forceRefresh=true
    const soonExpiring = makeJwt({ exp: nowSec + 60 });
    mgr.setToken(soonExpiring);
    await expect(mgr.getToken()).resolves.toBe(renewed);
    expect(acquireSilent).toHaveBeenCalledWith(true);

    // clear limpia el cache
    mgr.clear();
    acquireSilent.mockResolvedValueOnce(fresh);
    await expect(mgr.getToken()).resolves.toBe(fresh);
    expect(acquireSilent).toHaveBeenLastCalledWith(false);
  });

  test('reintenta con forceRefresh si acquireSilent devuelve un token próximo a vencer', async () => {
    const almostExpired = makeJwt({ exp: nowSec + 30 });
    const brandNew = makeJwt({ exp: nowSec + 3600 });
    const acquireSilent = jest
      .fn()
      .mockResolvedValueOnce(almostExpired)
      .mockResolvedValueOnce(brandNew);

    const mgr = createSilentRefreshTokenManager({
      acquireSilent,
      marginSeconds: 300
    });

    await expect(mgr.getToken()).resolves.toBe(brandNew);
    expect(acquireSilent).toHaveBeenNthCalledWith(1, false);
    expect(acquireSilent).toHaveBeenNthCalledWith(2, true);
  });

  test('deduplica llamadas concurrentes en un único refresh (single-flight)', async () => {
    const renewed = makeJwt({ exp: nowSec + 3600 });
    let resolveFn;
    const acquireSilent = jest.fn(
      () => new Promise((resolve) => { resolveFn = resolve; })
    );

    const mgr = createSilentRefreshTokenManager({ acquireSilent, marginSeconds: 300 });
    const p1 = mgr.getToken();
    const p2 = mgr.getToken();
    expect(acquireSilent).toHaveBeenCalledTimes(1);
    resolveFn(renewed);
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe(renewed);
    expect(r2).toBe(renewed);
  });

  test('conserva token aún vigente si falla refresh offline, pero nunca devuelve token vencido', async () => {
    const stillValid = makeJwt({ exp: nowSec + 120 });
    const acquireSilent = jest.fn().mockRejectedValue(new Error('network down'));
    const mgr = createSilentRefreshTokenManager({
      acquireSilent,
      marginSeconds: 300,
      initialToken: stillValid
    });

    await expect(mgr.getToken()).resolves.toBe(stillValid);

    const expired = makeJwt({ exp: nowSec - 10 });
    mgr.setToken(expired);
    await expect(mgr.getToken()).resolves.toBeNull();

    // Si acquireSilent devuelve un token ya expirado, también retorna null
    acquireSilent.mockResolvedValueOnce(expired);
    await expect(mgr.getToken({ forceRefresh: true })).resolves.toBeNull();

    // Sin acquireSilent configurado
    const emptyMgr = createSilentRefreshTokenManager({ initialToken: stillValid });
    await expect(emptyMgr.getToken({ forceRefresh: true })).resolves.toBe(stillValid);
  });
});
