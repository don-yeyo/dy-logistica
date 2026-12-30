function decodeBase64Url(segment) {
  const padded = String(segment || '').replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const base64 = padded + '='.repeat(padLen);

  if (typeof globalThis.atob === 'function') {
    return globalThis.atob(base64);
  }
  if (typeof globalThis.Buffer !== 'undefined') {
    return globalThis.Buffer.from(base64, 'base64').toString('utf8');
  }
  throw new Error('Base64 decoder unavailable');
}

/**
 * Decodifica el claim `exp` (segundos Unix epoch) de un JWT sin validar firma.
 * Devuelve `null` si el token no tiene formato JWT válido o carece de `exp`.
 */
export function decodeJwtExp(token) {
  if (typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const payload = JSON.parse(decodeBase64Url(parts[1]));
    const exp = Number(payload?.exp);
    return Number.isFinite(exp) && exp > 0 ? exp : null;
  } catch {
    return null;
  }
}

/**
 * Indica si un token está vencido o vencerá dentro de `marginSeconds`.
 */
export function isTokenExpiringSoon(
  token,
  marginSeconds = 300,
  nowSeconds = Math.floor(Date.now() / 1000)
) {
  if (!token) return true;
  const exp = decodeJwtExp(token);
  if (exp === null) return true;
  const safeMargin = Number.isFinite(marginSeconds) && marginSeconds > 0 ? marginSeconds : 0;
  return exp <= nowSeconds + safeMargin;
}

/**
 * Gestor single-flight de token JWT con renovación silenciosa proactiva y bajo demanda.
 * Nunca devuelve un token ya expirado cuando la renovación falla.
 */
export function createSilentRefreshTokenManager({
  acquireSilent,
  marginSeconds = 300,
  initialToken = null
} = {}) {
  let cachedToken = initialToken && !isTokenExpiringSoon(initialToken, 0) ? initialToken : null;
  let inflightPromise = null;

  const refresh = async (forceRefresh) => {
    const shouldForce = Boolean(forceRefresh) || Boolean(cachedToken);
    if (typeof acquireSilent !== 'function') {
      return cachedToken && !isTokenExpiringSoon(cachedToken, 0) ? cachedToken : null;
    }

    try {
      let nextToken = await acquireSilent(shouldForce);
      if (nextToken && !shouldForce && isTokenExpiringSoon(nextToken, marginSeconds)) {
        const forcedToken = await acquireSilent(true);
        if (forcedToken) {
          nextToken = forcedToken;
        }
      }

      if (nextToken && !isTokenExpiringSoon(nextToken, 0)) {
        cachedToken = nextToken;
        return cachedToken;
      }

      if (cachedToken && !isTokenExpiringSoon(cachedToken, 0)) {
        return cachedToken;
      }

      cachedToken = null;
      return null;
    } catch {
      if (cachedToken && !isTokenExpiringSoon(cachedToken, 0)) {
        return cachedToken;
      }
      cachedToken = null;
      return null;
    }
  };

  return {
    getToken({ forceRefresh = false } = {}) {
      if (!forceRefresh && cachedToken && !isTokenExpiringSoon(cachedToken, marginSeconds)) {
        return Promise.resolve(cachedToken);
      }

      if (!inflightPromise) {
        inflightPromise = refresh(forceRefresh).finally(() => {
          inflightPromise = null;
        });
      }
      return inflightPromise;
    },
    setToken(token) {
      cachedToken = token && !isTokenExpiringSoon(token, 0) ? token : null;
    },
    clear() {
      cachedToken = null;
      inflightPromise = null;
    }
  };
}
