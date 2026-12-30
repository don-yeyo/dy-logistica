const axios = require('axios');
const { redactSensitiveData } = require('@don-yeyo/security-kit');
const { pool } = require('../config/db');
const { getV2Tables } = require('../config/v2Schema');

function cleanEnv(val, fallback = '') {
  return String(val ?? fallback).replace(/^"+|"+$/g, '').trim();
}

function getTimeoutMs() {
  const sec = parseInt(cleanEnv(process.env.FG_API_TIMEOUT_SECONDS, '15'), 10);
  return (Number.isInteger(sec) && sec > 0 ? sec : 15) * 1000;
}

function getTokenValidMinutes() {
  const min = parseInt(cleanEnv(process.env.FG_TOKEN_MINUTES_VAL, '30'), 10);
  return Number.isInteger(min) && min > 0 ? min : 30;
}

function getCacheHours() {
  const raw = cleanEnv(process.env.FG_PRODUCTS_CACHE_HOURS, '24');
  const hrs = parseFloat(raw);
  return Number.isFinite(hrs) && hrs >= 0 ? hrs : 24;
}

function getMaxCachedClients() {
  const max = parseInt(cleanEnv(process.env.FG_PRODUCTS_CACHE_MAX_CLIENTS, '500'), 10);
  return Number.isInteger(max) && max > 0 ? max : 500;
}

function isTokenAutoRetryEnabled() {
  const val = cleanEnv(process.env.FG_TOKEN_AUTO_RETRY, 'true').toLowerCase();
  return val === 'true' || val === '1' || val === 'yes';
}

function isTokenFresh(requestTime, maxMinutes) {
  if (!requestTime) return false;
  const diffMin = Math.abs(Date.now() - new Date(requestTime).getTime()) / 60000;
  return diffMin <= maxMinutes;
}

const memoryToken = {
  value: '',
  requestTime: null
};

const productsCache = new Map();

function hasFinnegansCredentials() {
  return Boolean(
    cleanEnv(process.env.FG_AUTH_CLIENTID) &&
    cleanEnv(process.env.FG_AUTH_CLIENTSECRET) &&
    cleanEnv(process.env.FG_PRODUCTOS)
  );
}

function setProductsCache(clientKey, data) {
  const maxClients = getMaxCachedClients();
  if (productsCache.has(clientKey)) {
    productsCache.delete(clientKey);
  }
  while (productsCache.size >= maxClients) {
    const oldestKey = productsCache.keys().next().value;
    if (oldestKey === undefined) break;
    productsCache.delete(oldestKey);
  }
  productsCache.set(clientKey, { data, timestamp: Date.now() });
}

function clearProductsCache(clientCode = null) {
  if (clientCode) {
    productsCache.delete(String(clientCode).trim());
  } else {
    productsCache.clear();
  }
}

async function invalidateToken() {
  memoryToken.value = '';
  memoryToken.requestTime = null;
  try {
    const tables = getV2Tables();
    await pool.query(`DELETE FROM \`${tables.FINNEGANS_TOKEN}\` WHERE id = 1`);
  } catch (err) {
    console.warn(`[FinnegansService] No se pudo limpiar token en BD: ${err.message}`);
  }
}

async function getToken(forceRefresh = false) {
  const validMinutes = getTokenValidMinutes();

  if (!forceRefresh) {
    if (memoryToken.value && isTokenFresh(memoryToken.requestTime, validMinutes)) {
      return memoryToken.value;
    }

    try {
      const tables = getV2Tables();
      const [rows] = await pool.query(
        `SELECT token_number, request_time FROM \`${tables.FINNEGANS_TOKEN}\` WHERE id = 1 LIMIT 1`
      );
      if (rows?.[0]?.token_number && isTokenFresh(rows[0].request_time, validMinutes)) {
        memoryToken.value = String(rows[0].token_number).trim();
        memoryToken.requestTime = rows[0].request_time;
        return memoryToken.value;
      }
    } catch (dbErr) {
      console.warn(`[FinnegansService] Error leyendo token en BD: ${dbErr.message}`);
    }
  } else {
    await invalidateToken();
  }

  const authUrl = cleanEnv(process.env.FG_AUTH, 'https://api.teamplace.finneg.com/api/oauth/token');
  const clientId = cleanEnv(process.env.FG_AUTH_CLIENTID);
  const clientSecret = cleanEnv(process.env.FG_AUTH_CLIENTSECRET);
  if (!clientId || !clientSecret) {
    return '';
  }

  const response = await axios.get(authUrl, {
    params: {
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret
    },
    timeout: getTimeoutMs()
  });

  const token = typeof response.data === 'string'
    ? response.data.trim()
    : String(response.data?.access_token || '').trim();

  if (!token) {
    throw new Error('Finnegans no devolvió un token válido.');
  }

  const now = new Date();
  memoryToken.value = token;
  memoryToken.requestTime = now;

  try {
    const tables = getV2Tables();
    await pool.query(
      `INSERT INTO \`${tables.FINNEGANS_TOKEN}\` (id, token_number, request_time)
       VALUES (1, ?, ?)
       ON DUPLICATE KEY UPDATE token_number = VALUES(token_number), request_time = VALUES(request_time)`,
      [token, now]
    );
  } catch (dbErr) {
    console.warn(`[FinnegansService] No se pudo persistir token en BD: ${dbErr.message}`);
  }

  return token;
}

/**
 * Cruza los ítems retornados por DYPortalProductosAPI_V26_1 con la tabla local PRODUCTO
 * para preservar id_producto (FK) y codigomtx (escáner de barras).
 */
function mapFinnegansProductsToCatalog(rawItems, localProducts = []) {
  const byCode = new Map();
  for (const lp of localProducts || []) {
    const code = String(lp.codigo || '').trim().toUpperCase();
    if (code) byCode.set(code, lp);
  }

  const mapped = [];
  const seenCodes = new Set();

  for (const item of rawItems || []) {
    const code = String(item?.CODIGO ?? item?.codigo ?? '').trim();
    if (!code) continue;
    const normCode = code.toUpperCase();
    if (seenCodes.has(normCode)) continue;
    seenCodes.add(normCode);

    const localMatch = byCode.get(normCode);
    const nombre = String(
      item?.PRODUCTONOMBRE ?? item?.NOMBRE ?? item?.DESCRIPCION ?? localMatch?.nombre ?? code
    ).trim();

    if (localMatch) {
      mapped.push({
        id_producto: localMatch.id_producto,
        codigo: localMatch.codigo || code,
        nombre: localMatch.nombre || nombre,
        codigomtx: localMatch.codigomtx || String(item?.CODIGOMTX || '').trim()
      });
    }
  }

  return mapped.sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'));
}

async function fetchRawProductsFromFinnegans(clienteCodigo) {
  const url = cleanEnv(process.env.FG_PRODUCTOS);
  const timeoutMs = getTimeoutMs();
  let token = await getToken(false);
  if (!token) {
    throw new Error('Credenciales de Finnegans no configuradas.');
  }

  try {
    const resp = await axios.get(url, {
      params: { Cliente: clienteCodigo, ACCESS_TOKEN: token },
      timeout: timeoutMs
    });
    return resp.data;
  } catch (err) {
    const status = err.response?.status;
    if (isTokenAutoRetryEnabled() && [401, 403, 504].includes(status)) {
      token = await getToken(true);
      if (!token) throw err;
      const retryResp = await axios.get(url, {
        params: { Cliente: clienteCodigo, ACCESS_TOKEN: token },
        timeout: timeoutMs
      });
      return retryResp.data;
    }
    throw err;
  }
}

/**
 * Obtiene la lista de productos comercializados para un cliente desde Finnegans
 * (DYPortalProductosAPI_V26_1) con caché LRU en memoria y fallback a tabla local PRODUCTO.
 */
async function getProductsByClientCode(clienteCodigo, localProducts = []) {
  const cleanCode = String(clienteCodigo || '').trim();
  if (!cleanCode || !hasFinnegansCredentials()) {
    return {
      productos: localProducts,
      source: 'local_fallback',
      warning: !hasFinnegansCredentials()
        ? 'API Finnegans no configurada; se utiliza catálogo local.'
        : 'Cliente sin código ERP; se utiliza catálogo local.'
    };
  }

  const cacheHours = getCacheHours();
  if (cacheHours > 0) {
    const cached = productsCache.get(cleanCode);
    if (cached && (Date.now() - cached.timestamp) <= cacheHours * 3600 * 1000) {
      return {
        productos: cached.data,
        source: 'finnegans_cache',
        warning: null
      };
    }
    if (cached) productsCache.delete(cleanCode);
  }

  try {
    const rawData = await fetchRawProductsFromFinnegans(cleanCode);
    if (!Array.isArray(rawData) || rawData.length === 0) {
      return {
        productos: localProducts,
        source: 'local_fallback',
        warning: `Finnegans no devolvió productos para el cliente ${cleanCode}; se utiliza catálogo local.`
      };
    }

    const mapped = mapFinnegansProductsToCatalog(rawData, localProducts);
    if (mapped.length === 0) {
      return {
        productos: localProducts,
        source: 'local_fallback',
        warning: `Ningún código de Finnegans coincidió con el maestro local para ${cleanCode}; se utiliza catálogo local.`
      };
    }

    if (cacheHours > 0) {
      setProductsCache(cleanCode, mapped);
    }

    return {
      productos: mapped,
      source: 'finnegans',
      warning: null
    };
  } catch (err) {
    console.warn(
      '[FinnegansService.getProductsByClientCode] Fallback a catálogo local:',
      redactSensitiveData({
        clienteCodigo: cleanCode,
        status: err.response?.status || null,
        message: err.message
      })
    );
    return {
      productos: localProducts,
      source: 'local_fallback',
      warning: 'No se pudo consultar Finnegans; se utiliza catálogo local.'
    };
  }
}

module.exports = {
  hasFinnegansCredentials,
  getToken,
  invalidateToken,
  mapFinnegansProductsToCatalog,
  getProductsByClientCode,
  clearProductsCache
};
