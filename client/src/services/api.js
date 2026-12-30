import axios from 'axios';
import { attachBearerInterceptor } from '@don-yeyo/security-kit/client';
import { resolveApiAssetUrlWithBase } from './urlResolver';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

const API_TIMEOUT_MS = Math.max(
  parseInt(import.meta.env.VITE_API_TIMEOUT_MS || '30000', 10) || 30000,
  5000
);

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: API_TIMEOUT_MS
});

/**
 * Resuelve URLs relativas de assets API (/api/..., /uploads/...) contra VITE_API_URL.
 */
export function resolveApiAssetUrl(assetUrl) {
  return resolveApiAssetUrlWithBase(assetUrl, API_BASE_URL);
}

let ejectBearerInterceptor = null;
let forceRefreshTokenFn = null;
let onUnauthorizedFn = null;

/**
 * Conecta el proveedor de Bearer token JWT (MSAL acquireTokenSilent) a Axios,
 * con soporte opcional para renovación forzada y reintento único ante 401.
 */
export function configureAuthTokenGetter(getTokenFn, options = {}) {
  if (typeof ejectBearerInterceptor === 'function') {
    ejectBearerInterceptor();
    ejectBearerInterceptor = null;
  }
  if (typeof getTokenFn === 'function') {
    ejectBearerInterceptor = attachBearerInterceptor(api, getTokenFn);
    forceRefreshTokenFn = typeof options.forceRefreshToken === 'function' ? options.forceRefreshToken : null;
    onUnauthorizedFn = typeof options.onUnauthorized === 'function' ? options.onUnauthorized : null;
  } else {
    forceRefreshTokenFn = null;
    onUnauthorizedFn = null;
  }
}

api.interceptors.request.use(
  (config) => {
    config.headers = config.headers || {};
    const impEmail = localStorage.getItem('dy_impersonated_email');
    if (impEmail) {
      config.headers['x-impersonate-email'] = impEmail;
    }
    // Solo en dev/test (sin token Bearer MSAL) enviamos x-user-email para bypass local / E2E
    if (import.meta.env.DEV || import.meta.env.MODE === 'test') {
      const userEmail = localStorage.getItem('dy_user_email');
      if (userEmail && !config.headers.Authorization) {
        config.headers['x-user-email'] = userEmail;
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error?.config;
    if (error.response && error.response.status === 401) {
      if (originalRequest && !originalRequest._retriedAuth && typeof forceRefreshTokenFn === 'function') {
        originalRequest._retriedAuth = true;
        try {
          const refreshedToken = await forceRefreshTokenFn();
          if (refreshedToken) {
            originalRequest.headers = originalRequest.headers || {};
            originalRequest.headers.Authorization = `Bearer ${refreshedToken}`;
            return api(originalRequest);
          }
        } catch (refreshErr) {
          console.warn('[API] Falló la renovación silenciosa del token:', refreshErr?.message || refreshErr);
        }
        if (navigator.onLine && typeof onUnauthorizedFn === 'function') {
          onUnauthorizedFn(error);
        }
      } else {
        console.warn('[API] Sesión no identificada o credenciales rechazadas.');
      }
    }
    return Promise.reject(error);
  }
);

// ============================================================================
// AUTH
// ============================================================================

export async function fetchCurrentUser() {
  const { data } = await api.get('/auth/me');
  return data;
}

export async function fetchUsersList() {
  const { data } = await api.get('/auth/users');
  return data;
}

// ============================================================================
// HOJAS DE RUTA, LUGARES, NOVEDADES Y RETORNABLES (V2.0)
// ============================================================================

export async function fetchHojasDeRuta(params = {}) {
  const { data } = await api.get('/hojas-ruta', { params });
  return data;
}

export async function fetchLugaresHojaRuta(transaccionId) {
  const { data } = await api.get(`/hojas-ruta/${transaccionId}/lugares`);
  return data;
}

export async function fetchNovedadesHojaRuta(transaccionId, lugar = '') {
  const { data } = await api.get(`/hojas-ruta/${transaccionId}/novedades`, {
    params: lugar ? { lugar } : {}
  });
  return data;
}

export async function fetchProductosClienteHojaRuta(transaccionId, { idCliente, clienteCodigo } = {}) {
  const params = {};
  if (idCliente) params.id_cliente = idCliente;
  if (clienteCodigo) params.cliente_codigo = clienteCodigo;
  const { data } = await api.get(`/hojas-ruta/${transaccionId}/productos-cliente`, { params });
  return data;
}

export async function saveNovedadesHojaRuta(transaccionId, payload) {
  const { data } = await api.post(`/hojas-ruta/${transaccionId}/novedades`, payload);
  return data;
}

export async function fetchRetornablesHojaRuta(transaccionId, lugar = '') {
  const { data } = await api.get(`/hojas-ruta/${transaccionId}/retornables`, {
    params: lugar ? { lugar } : {}
  });
  return data;
}

export async function saveRetornablesHojaRuta(transaccionId, items, lugar = null) {
  const { data } = await api.post(`/hojas-ruta/${transaccionId}/retornables`, {
    items,
    ...(lugar ? { lugar } : {})
  });
  return data;
}

export async function fetchEstadoLugarHojaRuta(transaccionId, lugar = '') {
  const { data } = await api.get(`/hojas-ruta/${transaccionId}/estado-lugar`, {
    params: lugar ? { lugar } : {}
  });
  return data;
}

export async function cerrarInformeLugar(transaccionId, payload) {
  const { data } = await api.post(`/hojas-ruta/${transaccionId}/cerrar-informe`, payload);
  return data;
}

export async function reabrirClienteInforme(transaccionId, payload) {
  const { data } = await api.post(`/hojas-ruta/${transaccionId}/reabrir-cliente`, payload);
  return data;
}

// ============================================================================
// REMITOS Y FIRMAS CON GPS (V2.0)
// ============================================================================

export async function searchRemitoByCode(code) {
  const { data } = await api.get('/remitos/buscar', {
    params: { transaccion_id: code }
  });
  return data;
}

export async function uploadFotoRemito(formData) {
  const { data } = await api.post('/remitos/upload-foto', formData, {
    headers: {
      'Content-Type': 'multipart/form-data'
    }
  });
  return data;
}

export async function fetchFirmasEtapa(transaccionId, lugar = '') {
  const { data } = await api.get(`/remitos/firmas-etapa/${transaccionId}`, {
    params: lugar ? { lugar } : {}
  });
  return data;
}

export async function createFirmaRemito(payload) {
  const { data } = await api.post('/remitos/firmas', payload);
  return data;
}

export async function updateFirmaRemito(firmaId, payload) {
  const { data } = await api.patch(`/remitos/firmas/${firmaId}`, payload);
  return data;
}

export async function deleteFirmaRemito(firmaId) {
  const { data } = await api.delete(`/remitos/firmas/${firmaId}`);
  return data;
}

export async function syncOfflineBatch(items) {
  const { data } = await api.post('/remitos/sync-offline', { items });
  return data;
}

// ============================================================================
// GESTOR DE ESCRITORIO (/api/admin)
// ============================================================================

export async function fetchAdminDashboard() {
  const { data } = await api.get('/admin/dashboard');
  return data;
}

export async function fetchAdminHojasRuta(params = {}) {
  const { data } = await api.get('/admin/hojas-ruta', { params });
  return data;
}

export async function fetchAdminHojaRutaDetalle(transaccionId) {
  const { data } = await api.get(`/admin/hojas-ruta/${transaccionId}`);
  return data;
}

export async function fetchAdminNovedades(params = {}) {
  const { data } = await api.get('/admin/novedades', { params });
  return data;
}

export async function fetchAdminMotivosNovedades() {
  const { data } = await api.get('/admin/motivos-novedades');
  return data;
}

export async function updateAdminMotivoNovedad(codigo, payload) {
  const { data } = await api.put(`/admin/motivos-novedades/${codigo}`, payload);
  return data;
}

export async function fetchAdminRetornables(params = {}) {
  const { data } = await api.get('/admin/retornables', { params });
  return data;
}

export async function fetchAdminUsuarios(params = {}) {
  const { data } = await api.get('/admin/usuarios', { params });
  return data;
}

export async function fetchAdminOrganizaciones(params = {}) {
  const { data } = await api.get('/admin/organizaciones', { params });
  return data;
}

export async function createAdminUsuario(payload) {
  const { data } = await api.post('/admin/usuarios', payload);
  return data;
}

export async function updateAdminUsuario(id, payload) {
  const { data } = await api.put(`/admin/usuarios/${id}`, payload);
  return data;
}

export async function deleteAdminUsuario(id) {
  const { data } = await api.delete(`/admin/usuarios/${id}`);
  return data;
}

export async function fetchAdminAuditoria(params = {}) {
  const { data } = await api.get('/admin/auditoria', { params });
  return data;
}

export async function fetchAdminRecepcionPlanta(params = {}) {
  const { data } = await api.get('/admin/recepcion-planta', { params });
  return data;
}

export async function fetchAdminRecepcionPlantaDetalle(transaccionId) {
  const { data } = await api.get(`/admin/recepcion-planta/${transaccionId}`);
  return data;
}

export async function saveAdminRecepcionPlanta(transaccionId, payload) {
  const { data } = await api.post(`/admin/recepcion-planta/${transaccionId}`, payload);
  return data;
}

export async function fetchAdminConfiguracion() {
  const { data } = await api.get('/admin/configuracion');
  return data;
}

export async function updateAdminConfiguracion(clave, valor) {
  const { data } = await api.put(`/admin/configuracion/${clave}`, { valor });
  return data;
}

export async function updateAdminOrganizacionEmail(organizacionId, email) {
  const { data } = await api.put(`/admin/organizaciones/${organizacionId}/email`, { email });
  return data;
}

// ============================================================================
// SUGERENCIAS DE MEJORA (/api/sugerencias)
// ============================================================================

export async function enviarSugerencia(payload) {
  const { data } = await api.post('/sugerencias', payload);
  return data;
}

export default api;
