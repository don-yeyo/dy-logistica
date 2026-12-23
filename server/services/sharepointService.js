const fs = require('fs');
const https = require('https');
const axios = require('axios');

let graphTokenCache = {
  accessToken: null,
  expiresAtMs: 0,
  cacheKey: ''
};

function resetGraphTokenCache() {
  graphTokenCache = {
    accessToken: null,
    expiresAtMs: 0,
    cacheKey: ''
  };
}

function buildAxiosTlsConfig() {
  if (
    process.env.NODE_ENV !== 'production' &&
    String(process.env.SHAREPOINT_ALLOW_INSECURE_TLS || 'false').toLowerCase() === 'true'
  ) {
    return {
      httpsAgent: new https.Agent({ rejectUnauthorized: false })
    };
  }
  return {};
}

function stripSharingPrefix(pathname = '') {
  // SharePoint sharing links usan prefijos como /:i:/r/sites/... o /:u:/s/sites/...
  return String(pathname || '').replace(/^\/:[a-z]:\/[a-z](?=\/)/i, '');
}

function stripDefaultLibraryPrefix(relativePath = '') {
  return String(relativePath || '')
    .replace(/^\/+/, '')
    .replace(/^(?:Documentos compartidos|Shared Documents)\//i, '');
}

function isPlaceholder(value) {
  const clean = String(value || '').trim();
  return (
    !clean ||
    clean.includes('placeholder') ||
    clean.includes('tu_azure_ad_') ||
    clean.includes('tu_contraseña')
  );
}

/**
 * Extrae hostname, ruta del sitio SharePoint y ruta relativa en el Drive por defecto
 * a partir de las variables de entorno y/o la URL devuelta al subir el archivo.
 */
function parseSharePointLocation(sharepointUrl, fileName) {
  const envHost = String(process.env.SHAREPOINT_SITE_HOSTNAME || '').trim();
  const envSitePath = String(process.env.SHAREPOINT_SITE_PATH || '').trim().replace(/^\/+|\/+$/g, '');
  const envFolder = String(process.env.SHAREPOINT_FOLDER_PATH || '').trim().replace(/^\/+|\/+$/g, '');

  let hostname = envHost || '';
  let sitePath = envSitePath || '';
  let driveRelativePath = '';

  const candidateUrl = [sharepointUrl, process.env.SHAREPOINT_FQDN].find(
    (u) => u && /^https?:\/\//i.test(String(u).trim())
  );

  let fqdnSubPath = '';
  if (candidateUrl) {
    try {
      const parsed = new URL(String(candidateUrl).trim());
      if (!hostname) hostname = parsed.hostname;

      const cleanPath = stripSharingPrefix(decodeURIComponent(parsed.pathname || ''));
      const siteMatch = cleanPath.match(/^\/(sites|teams)\/([^/]+)(?:\/(.*))?$/i);
      if (siteMatch) {
        if (!sitePath) {
          sitePath = `${siteMatch[1]}/${siteMatch[2]}`;
        }
        fqdnSubPath = stripDefaultLibraryPrefix(siteMatch[3] || '');
      } else {
        fqdnSubPath = stripDefaultLibraryPrefix(cleanPath);
      }
    } catch (e) {
      // URL malformada: continuar con valores por defecto
    }
  }

  if (sharepointUrl && !/^https?:\/\//i.test(String(sharepointUrl).trim())) {
    driveRelativePath = stripDefaultLibraryPrefix(String(sharepointUrl).trim());
  } else if (sharepointUrl && fqdnSubPath) {
    driveRelativePath = fqdnSubPath;
  }

  if (!driveRelativePath && fileName) {
    const cleanFile = String(fileName).replace(/^\/+/, '');
    driveRelativePath = envFolder ? `${envFolder}/${cleanFile}` : cleanFile;
  } else if (driveRelativePath && !driveRelativePath.includes('/') && envFolder) {
    driveRelativePath = `${envFolder}/${driveRelativePath}`;
  }

  return {
    hostname: hostname || null,
    sitePath: sitePath || null,
    driveRelativePath: driveRelativePath || null
  };
}

function inferImageContentType(fileName, headerType) {
  if (headerType && String(headerType).toLowerCase().startsWith('image/')) {
    return String(headerType).split(';')[0].trim();
  }
  const lower = String(fileName || '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function extractBufferFromDownloadPayload(data, fallbackContentType) {
  if (!data) return null;

  if (Buffer.isBuffer(data)) {
    const head = data.subarray(0, 64).toString('utf8').trim();
    if (head.startsWith('{')) {
      try {
        const parsed = JSON.parse(data.toString('utf8'));
        return extractBufferFromDownloadPayload(parsed, fallbackContentType);
      } catch (e) {
        return { buffer: data, contentType: fallbackContentType };
      }
    }
    if (head.startsWith('<html') || head.startsWith('<!DOCTYPE')) {
      return null;
    }
    return { buffer: data, contentType: fallbackContentType };
  }

  if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
    const buf = Buffer.from(data);
    return buf.length > 0 ? { buffer: buf, contentType: fallbackContentType } : null;
  }

  if (typeof data === 'object') {
    const rawB64 =
      data.$content ||
      data.imagebase64 ||
      data.fileContent ||
      data.content ||
      data.base64 ||
      data.resultado;
    if (typeof rawB64 === 'string' && rawB64.trim()) {
      const dataUrlMatch = rawB64.trim().match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
      const b64Clean = dataUrlMatch ? dataUrlMatch[2] : rawB64.trim();
      const mime = dataUrlMatch
        ? dataUrlMatch[1]
        : data['$content-type'] || data.contentType || fallbackContentType;
      const buf = Buffer.from(b64Clean, 'base64');
      if (buf.length > 0) {
        return { buffer: buf, contentType: mime };
      }
    }
  }

  return null;
}

/**
 * Servicio para procesar, subir y recuperar imágenes desde SharePoint / Power Automate / Microsoft Graph.
 */
class SharePointService {
  /**
   * Genera el nombre de archivo estandarizado para fotos o firmas capturadas por el chofer.
   * @param {string} codigoChofer - Código de chofer o legajo (ej. "32355")
   * @param {string} comprobante - Número de remito/comprobante (ej. "R-0050-00487512")
   * @param {string} ext - Extensión del archivo (por defecto ".jpg")
   * @param {string} prefix - Prefijo identificador ("FOTO_CAM_CHOFER" o "FIRMA_CHOFER")
   */
  static generateFileName(codigoChofer, comprobante, ext = '.jpg', prefix = 'FOTO_CAM_CHOFER') {
    const cleanComprobante = (comprobante || 'SIN_CBTE').replace(/[^a-zA-Z0-9_-]/g, '_');
    const cleanChofer = (codigoChofer || 'DESCONOCIDO').replace(/[^a-zA-Z0-9_-]/g, '');
    const cleanPrefix = (prefix || 'FOTO_CAM_CHOFER').replace(/[^a-zA-Z0-9_-]/g, '_');
    const timestamp = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14);

    return `${cleanPrefix}_${cleanChofer}_${cleanComprobante}_${timestamp}${ext.startsWith('.') ? ext : '.' + ext}`;
  }

  /**
   * Sube la imagen a Power Automate / SharePoint si está habilitado en las variables de entorno.
   * Mantiene el contrato exacto requerido por el trigger de Power Automate:
   * { filename, imagebase64, use_ia: false }.
   * @param {string} filePath - Ruta absoluta del archivo local
   * @param {string} finalFileName - Nombre estandarizado del archivo
   * @param {object} metadata - Metadatos adicionales (remitoId, choferEmail, comprobante, etc.)
   */
  static async uploadToSharePoint(filePath, finalFileName, metadata = {}) {
    const isEnabled = process.env.ENABLE_SHAREPOINT_UPLOAD === 'true';
    const powerAutomateUrl = process.env.POWERAUTOMATE_URL;

    if (!isEnabled || !powerAutomateUrl || powerAutomateUrl.includes('placeholder')) {
      console.log(`[SharePoint] Subida remota desactivada o no configurada. Conservando archivo local: ${finalFileName}`);
      return {
        success: true,
        isRemote: false,
        fileName: finalFileName,
        url: `/uploads/${finalFileName}`,
        remotePath: null,
        message: 'Archivo guardado localmente en servidor'
      };
    }

    try {
      console.log(`[SharePoint] Enviando archivo ${finalFileName} a Power Automate...`);

      const fileBuffer = fs.readFileSync(filePath);
      const base64Data = fileBuffer.toString('base64');

      const payload = {
        filename: finalFileName,
        imagebase64: base64Data,
        use_ia: false
      };

      const response = await axios.post(powerAutomateUrl, payload, {
        headers: {
          'Content-Type': 'application/json'
        },
        timeout: 45000,
        ...buildAxiosTlsConfig()
      });

      console.log(`✔ [SharePoint] Imagen enviada con éxito a SharePoint/Power Automate [Status: ${response.status}]`);

      let remoteUrl = null;
      let cleanRemotePath = null;
      if (response.data) {
        let archivoPath =
          response.data.resultado ||
          response.data.archivo ||
          response.data.url ||
          response.data.fileUrl ||
          '';
        if (typeof archivoPath === 'string' && archivoPath.trim().startsWith('{')) {
          try {
            const parsed = JSON.parse(archivoPath);
            archivoPath = parsed.archivo || parsed.resultado || archivoPath;
          } catch (e) {
            // No es JSON válido, conservar string original
          }
        }

        cleanRemotePath = archivoPath ? String(archivoPath).trim() : null;

        if (archivoPath && process.env.SHAREPOINT_FQDN) {
          const fqdn = process.env.SHAREPOINT_FQDN.replace(/\/$/, '');
          const cleanPath = decodeURIComponent(archivoPath).replace(/^\//, '');
          remoteUrl = `${fqdn}/${encodeURI(cleanPath)}`;
        } else if (archivoPath) {
          remoteUrl = archivoPath;
        } else {
          remoteUrl = `${process.env.SHAREPOINT_FQDN || 'SharePoint'}/${finalFileName}`;
        }
      }

      return {
        success: true,
        isRemote: true,
        fileName: finalFileName,
        url: remoteUrl,
        remotePath: cleanRemotePath,
        response: response.data
      };
    } catch (error) {
      const tlsHint =
        error.code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' || error.code === 'SELF_SIGNED_CERT_IN_CHAIN'
          ? ' | Pista TLS: ejecutá Node con NODE_USE_SYSTEM_CA=1 / --use-system-ca (o SHAREPOINT_ALLOW_INSECURE_TLS=true solo en desarrollo).'
          : '';
      console.error(
        `❌ [SharePoint] Error al subir imagen a SharePoint (code=${error.code || 'N/A'}, status=${error.response?.status || 'N/A'}): ${error.message}${tlsHint}. Se mantiene copia local.`
      );
      return {
        success: false,
        isRemote: false,
        fileName: finalFileName,
        url: `/uploads/${finalFileName}`,
        remotePath: null,
        error: error.message,
        errorCode: error.code || null
      };
    }
  }

  /**
   * Obtiene un Access Token de Microsoft Graph usando Client Credentials y lo cachea hasta antes de expirar.
   */
  static async getGraphAccessToken() {
    const tenantId = String(process.env.AZURE_AD_TENANT_ID || '').trim();
    const clientId = String(process.env.AZURE_AD_CLIENT_ID || '').trim();
    const clientSecret = String(process.env.AZURE_AD_CLIENT_SECRET || '').trim();

    if (isPlaceholder(tenantId) || isPlaceholder(clientId) || isPlaceholder(clientSecret)) {
      return null;
    }

    const cacheKey = `${tenantId}:${clientId}`;
    if (
      graphTokenCache.accessToken &&
      graphTokenCache.cacheKey === cacheKey &&
      Date.now() < graphTokenCache.expiresAtMs - 60000
    ) {
      return graphTokenCache.accessToken;
    }

    const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials'
    }).toString();

    const resp = await axios.post(tokenUrl, body, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 15000,
      ...buildAxiosTlsConfig()
    });

    const token = resp?.data?.access_token;
    if (!token) {
      throw new Error('Entra ID no devolvió access_token para Microsoft Graph.');
    }

    const expiresInSec = Number(resp?.data?.expires_in || 3599);
    graphTokenCache = {
      accessToken: token,
      cacheKey,
      expiresAtMs: Date.now() + expiresInSec * 1000
    };

    return token;
  }

  /**
   * Descarga los bytes de una fotografía almacenada en SharePoint usando:
   *  A) POWERAUTOMATE_DOWNLOAD_URL (si está configurado)
   *  B) Microsoft Graph API (/sites/{host}:/{site}:/drive/root:/{path}:/content)
   */
  static async downloadFromSharePoint({ sharepointUrl, fileName } = {}) {
    const loc = parseSharePointLocation(sharepointUrl, fileName);
    const defaultMime = inferImageContentType(fileName || loc.driveRelativePath);

    // Opción A: Flujo Power Automate de descarga (si está configurado)
    const downloadFlowUrl = String(process.env.POWERAUTOMATE_DOWNLOAD_URL || '').trim();
    if (downloadFlowUrl && !isPlaceholder(downloadFlowUrl)) {
      const flowMethod = String(process.env.POWERAUTOMATE_DOWNLOAD_METHOD || 'POST').trim().toUpperCase();
      const flowPayload = {
        filename: fileName || '',
        path: loc.driveRelativePath || ''
      };
      try {
        const resFlow =
          flowMethod === 'GET'
            ? await axios.get(downloadFlowUrl, {
                params: flowPayload,
                responseType: 'arraybuffer',
                timeout: 30000,
                ...buildAxiosTlsConfig()
              })
            : await axios.post(downloadFlowUrl, flowPayload, {
                headers: { 'Content-Type': 'application/json' },
                responseType: 'arraybuffer',
                timeout: 30000,
                ...buildAxiosTlsConfig()
              });

        const extracted = extractBufferFromDownloadPayload(
          resFlow.data,
          inferImageContentType(fileName, resFlow.headers?.['content-type'] || defaultMime)
        );
        if (extracted) {
          return {
            ok: true,
            buffer: extracted.buffer,
            contentType: extracted.contentType,
            source: 'powerautomate'
          };
        }
      } catch (flowErr) {
        let extra = '';
        if (flowErr.response?.data) {
          const errText = Buffer.isBuffer(flowErr.response.data)
            ? flowErr.response.data.toString('utf8').slice(0, 220)
            : JSON.stringify(flowErr.response.data).slice(0, 220);
          if (errText) extra = ` | detalle=${errText}`;
        }
        console.warn(
          `[SharePoint] Falló descarga vía Power Automate (method=${flowMethod}, status=${flowErr.response?.status || 'N/A'}): ${flowErr.message}${extra}`
        );
      }
    }

    // Opción B: Microsoft Graph API
    if (loc.hostname && loc.sitePath && loc.driveRelativePath) {
      try {
        const token = await SharePointService.getGraphAccessToken();
        if (!token) {
          return {
            ok: false,
            error: 'Credenciales Microsoft Graph no configuradas para descargar desde SharePoint.'
          };
        }

        const encodedPath = loc.driveRelativePath
          .split('/')
          .filter(Boolean)
          .map((seg) => encodeURIComponent(seg))
          .join('/');

        const graphUrl = `https://graph.microsoft.com/v1.0/sites/${loc.hostname}:/${loc.sitePath}:/drive/root:/${encodedPath}:/content`;
        const resGraph = await axios.get(graphUrl, {
          headers: { Authorization: `Bearer ${token}` },
          responseType: 'arraybuffer',
          timeout: 30000,
          ...buildAxiosTlsConfig()
        });

        const extracted = extractBufferFromDownloadPayload(
          resGraph.data,
          inferImageContentType(fileName, resGraph.headers?.['content-type'] || defaultMime)
        );
        if (extracted) {
          return {
            ok: true,
            buffer: extracted.buffer,
            contentType: extracted.contentType,
            source: 'graph'
          };
        }
        return {
          ok: false,
          error: 'Microsoft Graph devolvió una respuesta vacía o no válida para la imagen.'
        };
      } catch (graphErr) {
        const aadMsg = graphErr.response?.data?.error_description || graphErr.message;
        console.warn(`[SharePoint] Falló descarga vía Microsoft Graph: ${aadMsg}`);
        return {
          ok: false,
          error: String(aadMsg || 'Error al descargar desde Microsoft Graph')
        };
      }
    }

    return {
      ok: false,
      error: 'No hay fuente configurada para descargar la imagen desde SharePoint.'
    };
  }

  /**
   * Elimina (opcionalmente) una imagen en SharePoint vía Power Automate Delete Flow.
   * Si POWERAUTOMATE_DELETE_URL no está configurada, omite la llamada sin bloquear.
   */
  static async deleteFromSharePoint({ fileName, sharepointUrl } = {}) {
    const deleteFlowUrl = String(process.env.POWERAUTOMATE_DELETE_URL || '').trim();
    if (!deleteFlowUrl || isPlaceholder(deleteFlowUrl)) {
      return { ok: false, skipped: true, reason: 'POWERAUTOMATE_DELETE_URL no configurada' };
    }

    const loc = parseSharePointLocation(sharepointUrl, fileName);
    const payload = {
      filename: fileName || '',
      path: loc.driveRelativePath || ''
    };

    try {
      const response = await axios.post(deleteFlowUrl, payload, {
        headers: { 'Content-Type': 'application/json' },
        timeout: 20000,
        ...buildAxiosTlsConfig()
      });
      return { ok: true, status: response.status, skipped: false };
    } catch (err) {
      console.warn(`[SharePoint] Aviso al eliminar imagen remota (${fileName}): ${err.message}`);
      return { ok: false, skipped: false, error: err.message };
    }
  }
}

SharePointService.parseSharePointLocation = parseSharePointLocation;
SharePointService.resetGraphTokenCache = resetGraphTokenCache;

module.exports = SharePointService;
