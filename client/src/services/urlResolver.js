/**
 * Resuelve URLs relativas de assets servidos por la API (ej. /api/remitos/firmas/4/imagen?... o /uploads/...)
 * contra la URL base configurada en VITE_API_URL.
 *
 * - En producción con VITE_API_URL="/api", mantiene las rutas relativas "/api/...".
 * - En desarrollo con VITE_API_URL="http://localhost:5002/api", reescribe a "http://localhost:5002/api/...".
 * - URLs absolutas (http/https), data: o blob: se devuelven intactas.
 */
export function resolveApiAssetUrlWithBase(assetUrl, apiBaseUrl = '/api') {
  if (typeof assetUrl !== 'string') return '';
  const url = assetUrl.trim();
  if (!url) return '';

  if (/^(https?:|data:|blob:)/i.test(url)) {
    return url;
  }

  const base = String(apiBaseUrl || '/api').trim().replace(/\/+$/, '');

  const extractOrigin = (candidate) => {
    if (!/^https?:\/\//i.test(candidate)) return null;
    try {
      return new URL(candidate).origin;
    } catch {
      return null;
    }
  };

  if (url === '/api' || url.startsWith('/api/')) {
    if (base.endsWith('/api')) {
      return `${base}${url.slice(4)}`;
    }
    const origin = extractOrigin(base);
    if (origin) {
      return `${origin}${url}`;
    }
    return url;
  }

  if (url.startsWith('/')) {
    const origin = extractOrigin(base);
    if (origin) {
      return `${origin}${url}`;
    }
  }

  return url;
}
