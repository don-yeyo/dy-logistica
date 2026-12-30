const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pool, withAuditConnection } = require('../config/db');
const { getV2Tables } = require('../config/v2Schema');
const SharePointService = require('../services/sharepointService');
const { uploadsDir } = require('../middlewares/uploadMiddleware');
const { normalizeRemitoNumber, parseSafeTransaccionId } = require('../services/remitoNormalizer');

function getSigningSecret() {
  return process.env.API_SECRET_KEY || 'dy_logistica_default_secret';
}

function getUrlTtlSeconds() {
  return Math.max(parseInt(process.env.REMITO_PHOTO_URL_TTL_SECONDS || '3600', 10) || 3600, 60);
}

function getMaxUrlLen() {
  return Math.max(parseInt(process.env.REMITO_V2_URL_MAX_LEN || '500', 10) || 500, 100);
}

function signFirmaImagenUrl(firmaId) {
  const exp = Math.floor(Date.now() / 1000) + getUrlTtlSeconds();
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`firma_v2:${firmaId}:${exp}`)
    .digest('hex');
  return `/api/remitos/firmas/${firmaId}/imagen?exp=${exp}&sig=${sig}`;
}

function verifyFirmaImagenSignature(firmaId, exp, sig) {
  if (!Number.isInteger(firmaId) || firmaId <= 0) return false;
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) return false;

  const expected = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`firma_v2:${firmaId}:${exp}`)
    .digest('hex');

  const sigBuf = Buffer.from(String(sig || ''), 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expectedBuf);
}

function inferLocalMimeType(fileName) {
  const lower = String(fileName || '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function parseCoordinate(raw, min, max) {
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < min || num > max) return NaN;
  return Number(num.toFixed(6));
}

function toBoolInt(val) {
  return val === true || val === 1 || val === '1' || String(val).toLowerCase() === 'true' ? 1 : 0;
}

function mapFirmaRow(row) {
  const id = Number(row.Id_remito_firmado);
  return {
    Id_remito_firmado: id,
    Id_etapa: row.Id_etapa,
    Transaccionid: Number(row.Transaccionid),
    Lugar_de_Entrega: row.Lugar_de_Entrega || '',
    Id_cliente: row.Id_cliente ? Number(row.Id_cliente) : null,
    Cliente: row.Cliente || '',
    Organizacionid_chofer: row.Organizacionid_chofer ? Number(row.Organizacionid_chofer) : null,
    Fecha_hora: row.Fecha_hora || null,
    Latitud: row.Latitud !== null && row.Latitud !== undefined ? Number(row.Latitud) : null,
    Longitud: row.Longitud !== null && row.Longitud !== undefined ? Number(row.Longitud) : null,
    Url_imagen: row.Url_imagen || null,
    Sharepoint_url: row.Sharepoint_url || null,
    Nombre_archivo: row.Nombre_archivo || null,
    imagen_preview_url: signFirmaImagenUrl(id),
    Firmado_cliente: Boolean(row.Firmado_cliente),
    Firmado_distribuidor: Boolean(row.Firmado_distribuidor),
    Id_transaccion_remito: row.Id_transaccion_remito ? Number(row.Id_transaccion_remito) : null,
    Nro_remito: row.Nro_remito || null,
    usuario_email: row.usuario_email || null
  };
}

/**
 * Buscar remito por código de barras (Id_transaccion_remito o Numeroremito).
 */
async function buscarRemito(req, res) {
  try {
    const tables = getV2Tables();
    const rawVal = req.query.transaccion_id ?? req.query.comprobante ?? req.query.q ?? '';
    const rawCode = String(rawVal).trim();
    if (!rawCode) {
      return res.status(400).json({
        ok: false,
        error: 'Debe especificar el código de barras o TransaccionId a buscar.'
      });
    }

    const safeTxId = parseSafeTransaccionId(rawCode);
    const upperRaw = rawCode.toUpperCase();
    const normalizedNro = normalizeRemitoNumber(rawCode);
    const compactAlnum = upperRaw.replace(/[\s\-_/]/g, '');
    const compactWithR = /^\d{12}$/.test(compactAlnum) ? `R${compactAlnum}` : compactAlnum;

    const [rows] = await pool.query(
      `SELECT
         r.Id_transaccion_remito,
         r.Fecha,
         r.Organizacioniddestinatarioremito,
         r.Numeroremito,
         cl.Codigo AS ClienteCodigo,
         cl.Nombre AS ClienteNombre,
         MAX(etapa.Id_etapa) AS Id_etapa,
         MAX(etapa.Direccionentrega) AS Direccionentrega,
         MAX(hr.Transaccionid) AS HojaRutaTransaccionId,
         MAX(hr.Numerocomprobante) AS Hoja_de_ruta,
         COUNT(DISTINCT rf.Id_remito_firmado) AS total_firmas
       FROM REMITO r
       LEFT JOIN ORGANIZACION cl ON cl.Organizacionid = r.Organizacioniddestinatarioremito
       LEFT JOIN HOJA_RUTA_ITEM_REMITO ir ON ir.Id_transaccion_remito = r.Id_transaccion_remito
       LEFT JOIN HOJA_RUTA_ETAPA etapa ON etapa.Id_etapa = ir.Id_etapa
       LEFT JOIN HOJA_DE_RUTA hr ON hr.Transaccionid = etapa.Transaccionid_hoja_de_ruta
       LEFT JOIN \`${tables.REMITOS_FIRMADOS}\` rf ON rf.Id_transaccion_remito = r.Id_transaccion_remito
       WHERE (? IS NOT NULL AND r.Id_transaccion_remito = ?)
          OR UPPER(TRIM(r.Numeroremito)) = ?
          OR (? IS NOT NULL AND UPPER(TRIM(r.Numeroremito)) = ?)
          OR REPLACE(REPLACE(UPPER(TRIM(r.Numeroremito)), '-', ''), ' ', '') IN (?, ?)
       GROUP BY r.Id_transaccion_remito, r.Fecha, r.Organizacioniddestinatarioremito, r.Numeroremito,
                cl.Codigo, cl.Nombre
       LIMIT 1`,
      [safeTxId, safeTxId, upperRaw, normalizedNro, normalizedNro, compactAlnum, compactWithR]
    );

    if (!rows || rows.length === 0) {
      return res.status(404).json({
        ok: false,
        error: `No se encontró ningún remito asociado al código / TransaccionId "${rawCode}".`
      });
    }

    const row = rows[0];
    return res.json({
      ok: true,
      remito: {
        id: row.Id_transaccion_remito,
        finne_transaccionID: row.Id_transaccion_remito,
        finne_Comprobante: row.Numeroremito || String(row.Id_transaccion_remito),
        finne_Fecha: row.Fecha,
        finne_CodigoCliente: row.ClienteCodigo || null,
        finne_Cliente: row.ClienteNombre || 'Sin Cliente',
        finne_domicilio: row.Direccionentrega || '',
        id_etapa: row.Id_etapa || null,
        transaccion_id_hoja_ruta: row.HojaRutaTransaccionId || null,
        nro_hoja_ruta: row.Hoja_de_ruta || null,
        total_firmas: Number(row.total_firmas || 0)
      }
    });
  } catch (error) {
    console.error(`[RemitosController.buscarRemito] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al buscar el remito por código.',
      details: error.message
    });
  }
}

/**
 * Subir fotografía de remito firmado a disco local y SharePoint (vía Power Automate).
 */
async function uploadFoto(req, res) {
  try {
    const user = req.user;
    const file = req.file;
    const remitoId = req.body.remito_id;
    const comprobante = req.body.comprobante;
    const idEtapa = req.body.id_etapa;

    if (!file) {
      return res.status(400).json({
        ok: false,
        error: 'No se recibió ningún archivo de imagen.'
      });
    }

    const label = comprobante || (remitoId ? `ID_${remitoId}` : idEtapa ? `ETAPA_${idEtapa}` : 'REMITO_FIRMADO');
    const finalFileName = SharePointService.generateFileName(
      user.codigo_chofer || user.organizacion_id || user.id,
      label,
      path.extname(file.originalname) || '.jpg',
      'FOTO_CAM_CHOFER'
    );

    const oldPath = file.path;
    const newPath = path.join(uploadsDir, finalFileName);
    fs.renameSync(oldPath, newPath);

    const spResult = await SharePointService.uploadToSharePoint(newPath, finalFileName, {
      remitoId,
      comprobante,
      idEtapa,
      tipo: 'foto',
      choferEmail: user.email,
      codigoChofer: user.codigo_chofer
    });

    const localUrl = `/uploads/${finalFileName}`;
    const sharepointUrl = spResult.isRemote ? spResult.url : null;
    const sharepointUploaded = Boolean(spResult.isRemote);
    const sharepointWarning =
      !sharepointUploaded && process.env.ENABLE_SHAREPOINT_UPLOAD === 'true'
        ? spResult.error || 'No se pudo subir a SharePoint; se guardó respaldo local.'
        : null;

    return res.json({
      ok: true,
      message: 'Fotografía procesada y asociada correctamente.',
      foto: {
        tipo: 'foto',
        fileName: finalFileName,
        url: localUrl,
        sharepointUrl,
        effectiveUrl: sharepointUrl || localUrl,
        sharepointUploaded,
        sharepointWarning,
        sizeKb: Math.round(file.size / 1024)
      }
    });
  } catch (error) {
    console.error(`[RemitosController.uploadFoto] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al procesar la fotografía.',
      details: error.message
    });
  }
}

/**
 * Proxy firmado HMAC + TTL para visualizar fotos almacenadas en disco local o SharePoint.
 */
async function getFirmaImagen(req, res) {
  try {
    const tables = getV2Tables();
    const firmaId = Number(req.params.firmaId);
    const { exp, sig } = req.query || {};

    if (!verifyFirmaImagenSignature(firmaId, exp, sig)) {
      return res.status(403).json({
        ok: false,
        error: 'Enlace de imagen inválido o expirado.'
      });
    }

    const [rows] = await pool.query(
      `SELECT Id_remito_firmado, Url_imagen, Sharepoint_url, Nombre_archivo
       FROM \`${tables.REMITOS_FIRMADOS}\`
       WHERE Id_remito_firmado = ?
       LIMIT 1`,
      [firmaId]
    );

    if (!rows || rows.length === 0) {
      return res.status(404).json({
        ok: false,
        error: 'Registro de firma no encontrado.'
      });
    }

    const row = rows[0];
    const localFileCandidate =
      row.Nombre_archivo ||
      (row.Url_imagen && String(row.Url_imagen).startsWith('/uploads/')
        ? path.basename(String(row.Url_imagen))
        : null);

    if (localFileCandidate) {
      const safeName = path.basename(String(localFileCandidate).trim());
      if (safeName && safeName !== '.' && safeName !== '..') {
        const fullPath = path.join(uploadsDir, safeName);
        if (fs.existsSync(fullPath)) {
          const buf = fs.readFileSync(fullPath);
          if (buf && buf.length > 0) {
            res.setHeader('Content-Type', inferLocalMimeType(safeName));
            res.setHeader('Cache-Control', 'private, max-age=300');
            return res.status(200).send(buf);
          }
        }
      }
    }

    if (row.Sharepoint_url || row.Nombre_archivo) {
      const spDl = await SharePointService.downloadFromSharePoint({
        sharepointUrl: row.Sharepoint_url,
        fileName: row.Nombre_archivo || localFileCandidate
      });
      if (spDl?.ok && spDl.buffer) {
        res.setHeader('Content-Type', spDl.contentType || 'image/jpeg');
        res.setHeader('Cache-Control', 'private, max-age=300');
        return res.status(200).send(spDl.buffer);
      }
    }

    return res.status(404).json({
      ok: false,
      error: 'Imagen no disponible en servidor local ni SharePoint.'
    });
  } catch (error) {
    console.error(`[RemitosController.getFirmaImagen] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al recuperar la imagen del remito firmado.'
    });
  }
}

/**
 * Sección 4.2.4 V2.0: Obtener etapas/clientes y sus fotos de remitos firmados (con remitos disponibles).
 */
async function getFirmasByEtapa(req, res) {
  try {
    const tables = getV2Tables();
    const txId = Number(req.params.transaccionId);
    const cleanLugar = String(req.query.lugar || '').trim();

    if (!Number.isInteger(txId) || txId <= 0) {
      return res.status(400).json({
        ok: false,
        error: 'Identificador Transaccionid inválido.'
      });
    }

    const etapaParams = [txId];
    let lugarClause = '';
    if (cleanLugar) {
      lugarClause = 'AND TRIM(e.Direccionentrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci';
      etapaParams.push(cleanLugar);
    }

    const [etapaRows] = await pool.query(
      `SELECT
         e.Id_etapa,
         TRIM(e.Direccionentrega) AS Lugar_de_Entrega,
         e.Organizacionidoperador AS Id_cliente,
         cl.Nombre AS Cliente
       FROM HOJA_RUTA_ETAPA e
       LEFT JOIN ORGANIZACION cl ON cl.Organizacionid = e.Organizacionidoperador
       WHERE e.Transaccionid_hoja_de_ruta = ?
         ${lugarClause}
       ORDER BY TRIM(e.Direccionentrega) ASC, cl.Nombre ASC, e.Id_etapa ASC`,
      etapaParams
    );

    const [remitoRows] = await pool.query(
      `SELECT DISTINCT
         ir.Id_etapa,
         ir.Id_transaccion_remito,
         r.Numeroremito
       FROM HOJA_RUTA_ITEM_REMITO ir
       INNER JOIN HOJA_RUTA_ETAPA e ON e.Id_etapa = ir.Id_etapa
       LEFT JOIN REMITO r ON r.Id_transaccion_remito = ir.Id_transaccion_remito
       WHERE e.Transaccionid_hoja_de_ruta = ?
         AND ir.Id_transaccion_remito IS NOT NULL
         ${lugarClause}
       ORDER BY r.Numeroremito ASC`,
      etapaParams
    );

    const rfParams = [txId];
    let rfLugarClause = '';
    if (cleanLugar) {
      rfLugarClause = 'AND TRIM(rf.Lugar_de_Entrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci';
      rfParams.push(cleanLugar);
    }

    const [firmaRows] = await pool.query(
      `SELECT
         rf.Id_remito_firmado,
         rf.Id_etapa,
         rf.Transaccionid,
         rf.Lugar_de_Entrega,
         rf.Id_cliente,
         rf.Cliente,
         rf.Organizacionid_chofer,
         rf.Fecha_hora,
         rf.Latitud,
         rf.Longitud,
         rf.Url_imagen,
         rf.Sharepoint_url,
         rf.Nombre_archivo,
         rf.Firmado_cliente,
         rf.Firmado_distribuidor,
         rf.Id_transaccion_remito,
         rf.Nro_remito,
         rf.usuario_email
       FROM \`${tables.REMITOS_FIRMADOS}\` rf
       WHERE rf.Transaccionid = ?
         ${rfLugarClause}
       ORDER BY rf.Fecha_hora DESC, rf.Id_remito_firmado DESC`,
      rfParams
    );

    const remitosByEtapa = new Map();
    for (const r of remitoRows || []) {
      const key = String(r.Id_etapa);
      if (!remitosByEtapa.has(key)) remitosByEtapa.set(key, []);
      remitosByEtapa.get(key).push({
        Id_transaccion_remito: Number(r.Id_transaccion_remito),
        Numeroremito: r.Numeroremito || String(r.Id_transaccion_remito)
      });
    }

    const firmasByEtapa = new Map();
    for (const f of firmaRows || []) {
      const mapped = mapFirmaRow(f);
      const key = String(f.Id_etapa);
      if (!firmasByEtapa.has(key)) firmasByEtapa.set(key, []);
      firmasByEtapa.get(key).push(mapped);
    }

    const [infRows] = await pool.query(
      `SELECT Id_cliente, estado, cantidad_cierres, cerrado_at, reabierto_at
       FROM \`${tables.INFORMES_CLIENTE}\`
       WHERE Transaccionid = ?
         ${cleanLugar ? 'AND TRIM(Lugar_de_Entrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci' : ''}`,
      cleanLugar ? [txId, cleanLugar] : [txId]
    );
    const [cierreRows] = await pool.query(
      `SELECT estado FROM \`${tables.HOJA_RUTA_CIERRE}\` WHERE Transaccionid = ? LIMIT 1`,
      [txId]
    );

    const etapas = (etapaRows || []).map((et) => ({
      Id_etapa: et.Id_etapa,
      Lugar_de_Entrega: et.Lugar_de_Entrega || cleanLugar || '',
      Id_cliente: et.Id_cliente ? Number(et.Id_cliente) : null,
      Cliente: et.Cliente || 'Sin Cliente',
      remitos: remitosByEtapa.get(String(et.Id_etapa)) || [],
      firmas: firmasByEtapa.get(String(et.Id_etapa)) || []
    }));

    return res.json({
      ok: true,
      transaccion_id: txId,
      lugar: cleanLugar || null,
      estado_cierre: cierreRows?.[0]?.estado || 'PENDIENTE',
      informes_clientes: infRows || [],
      etapas
    });
  } catch (error) {
    console.error(`[RemitosController.getFirmasByEtapa] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al consultar las firmas de remitos de la etapa.',
      details: error.message
    });
  }
}

async function insertFirmaRecord(connection, tables, user, payload) {
  const maxUrlLen = getMaxUrlLen();
  const idEtapa = String(payload.Id_etapa || payload.id_etapa || '').trim();
  const txId = Number(payload.Transaccionid || payload.transaccion_id);
  const firmadoCliente = toBoolInt(payload.Firmado_cliente ?? payload.firmado_cliente);
  const firmadoDistribuidor = toBoolInt(payload.Firmado_distribuidor ?? payload.firmado_distribuidor);

  if (!idEtapa || !Number.isInteger(txId) || txId <= 0) {
    return { error: 'Debe especificar Id_etapa y Transaccionid válidos.' };
  }

  const rawUrl = payload.Url_imagen || payload.url_imagen || null;
  const rawSpUrl = payload.Sharepoint_url || payload.sharepoint_url || null;
  const rawFileName = payload.Nombre_archivo || payload.nombre_archivo || null;
  if (!rawUrl && !rawSpUrl && !rawFileName) {
    return { error: 'Debe adjuntar una imagen del remito firmado.' };
  }

  const lat = parseCoordinate(payload.Latitud ?? payload.latitud, -90, 90);
  const lng = parseCoordinate(payload.Longitud ?? payload.longitud, -180, 180);
  if (Number.isNaN(lat) || Number.isNaN(lng)) {
    return { error: 'Las coordenadas de geolocalización son inválidas.' };
  }

  let nroRemito = payload.Nro_remito || payload.nro_remito || null;
  nroRemito = nroRemito ? String(nroRemito).trim().slice(0, 45) : null;
  const normalizedNro = nroRemito ? normalizeRemitoNumber(nroRemito) : null;
  if (normalizedNro) {
    nroRemito = normalizedNro;
  }

  let idTxRemito = parseSafeTransaccionId(payload.Id_transaccion_remito ?? payload.id_transaccion_remito);
  if (normalizedNro && idTxRemito && String(payload.Nro_remito || payload.nro_remito || '').replace(/[\s\-_/]/g, '').includes(String(idTxRemito))) {
    idTxRemito = null;
  }

  if (idTxRemito && (!nroRemito || String(nroRemito) === String(idTxRemito))) {
    const [remRows] = await connection.query(
      'SELECT Numeroremito FROM REMITO WHERE Id_transaccion_remito = ? LIMIT 1',
      [idTxRemito]
    );
    if (remRows && remRows.length > 0 && remRows[0].Numeroremito) {
      nroRemito = String(remRows[0].Numeroremito).trim().slice(0, 45);
    }
  } else if (!idTxRemito && normalizedNro) {
    const [remRows] = await connection.query(
      'SELECT Id_transaccion_remito, Numeroremito FROM REMITO WHERE UPPER(TRIM(Numeroremito)) = ? LIMIT 1',
      [normalizedNro]
    );
    if (remRows && remRows.length > 0) {
      idTxRemito = Number(remRows[0].Id_transaccion_remito);
      if (remRows[0].Numeroremito) {
        nroRemito = String(remRows[0].Numeroremito).trim().slice(0, 45);
      }
    }
  }

  const fechaHoraRaw = payload.Fecha_hora || payload.fecha_hora || null;
  const fechaHora = fechaHoraRaw
    ? new Date(fechaHoraRaw).toISOString().slice(0, 19).replace('T', ' ')
    : new Date().toISOString().slice(0, 19).replace('T', ' ');

  const effectiveUrl = rawSpUrl || rawUrl;
  const [ins] = await connection.query(
    `INSERT INTO \`${tables.REMITOS_FIRMADOS}\`
       (Id_etapa, Transaccionid, Lugar_de_Entrega, Id_cliente, Cliente, Organizacionid_chofer,
        Fecha_hora, Latitud, Longitud, Url_imagen, Sharepoint_url, Nombre_archivo,
        Firmado_cliente, Firmado_distribuidor, Id_transaccion_remito, Nro_remito, usuario_email)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      idEtapa,
      txId,
      String(payload.Lugar_de_Entrega || payload.lugar_de_entrega || '').trim().slice(0, 250) || null,
      payload.Id_cliente || payload.id_cliente ? Number(payload.Id_cliente || payload.id_cliente) : null,
      String(payload.Cliente || payload.cliente || '').trim().slice(0, 200) || null,
      user?.organizacion_id || null,
      fechaHora,
      lat,
      lng,
      effectiveUrl ? String(effectiveUrl).slice(0, maxUrlLen) : null,
      rawSpUrl ? String(rawSpUrl).slice(0, maxUrlLen) : null,
      rawFileName ? String(rawFileName).slice(0, 255) : null,
      firmadoCliente,
      firmadoDistribuidor,
      idTxRemito,
      nroRemito,
      user?.email || null
    ]
  );

  const [createdRows] = await connection.query(
    `SELECT * FROM \`${tables.REMITOS_FIRMADOS}\` WHERE Id_remito_firmado = ? LIMIT 1`,
    [ins.insertId]
  );
  return { firma: mapFirmaRow(createdRows[0]) };
}

/**
 * Sección 4.2.4 V2.0: Insertar nueva imagen de remito firmado (admite múltiples por etapa/remito).
 */
async function createFirma(req, res) {
  try {
    const tables = getV2Tables();
    const result = await withAuditConnection(req.user, async (connection) => {
      return insertFirmaRecord(connection, tables, req.user, req.body || {});
    });

    if (result.error) {
      return res.status(400).json({ ok: false, error: result.error });
    }

    return res.status(201).json({
      ok: true,
      message: 'Firma de remito registrada correctamente.',
      firma: result.firma
    });
  } catch (error) {
    console.error(`[RemitosController.createFirma] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al registrar la firma del remito.',
      details: error.message
    });
  }
}

/**
 * Sección 4.2.4 V2.0: Actualizar quién firmó (Cliente / Distribuidor / Ambos) y/o datos de remito.
 */
async function updateFirma(req, res) {
  try {
    const tables = getV2Tables();
    const firmaId = Number(req.params.firmaId);
    if (!Number.isInteger(firmaId) || firmaId <= 0) {
      return res.status(400).json({ ok: false, error: 'Id_remito_firmado inválido.' });
    }

    const body = req.body || {};
    const firmadoCliente = toBoolInt(body.Firmado_cliente ?? body.firmado_cliente);
    const firmadoDistribuidor = toBoolInt(body.Firmado_distribuidor ?? body.firmado_distribuidor);

    const hasRemitoUpdate =
      body.Id_transaccion_remito !== undefined || body.Nro_remito !== undefined;
    const idTxRemito =
      body.Id_transaccion_remito !== undefined && body.Id_transaccion_remito !== null && String(body.Id_transaccion_remito).trim() !== ''
        ? Number(body.Id_transaccion_remito)
        : null;
    const nroRemito = body.Nro_remito ? String(body.Nro_remito).trim().slice(0, 45) : null;

    const updated = await withAuditConnection(req.user, async (connection) => {
      const [existing] = await connection.query(
        `SELECT Id_remito_firmado FROM \`${tables.REMITOS_FIRMADOS}\` WHERE Id_remito_firmado = ? LIMIT 1`,
        [firmaId]
      );
      if (!existing || existing.length === 0) return null;

      if (hasRemitoUpdate) {
        await connection.query(
          `UPDATE \`${tables.REMITOS_FIRMADOS}\`
           SET Firmado_cliente = ?, Firmado_distribuidor = ?, Id_transaccion_remito = ?, Nro_remito = ?
           WHERE Id_remito_firmado = ?`,
          [firmadoCliente, firmadoDistribuidor, idTxRemito, nroRemito, firmaId]
        );
      } else {
        await connection.query(
          `UPDATE \`${tables.REMITOS_FIRMADOS}\`
           SET Firmado_cliente = ?, Firmado_distribuidor = ?
           WHERE Id_remito_firmado = ?`,
          [firmadoCliente, firmadoDistribuidor, firmaId]
        );
      }

      const [rows] = await connection.query(
        `SELECT * FROM \`${tables.REMITOS_FIRMADOS}\` WHERE Id_remito_firmado = ? LIMIT 1`,
        [firmaId]
      );
      return rows?.[0] ? mapFirmaRow(rows[0]) : null;
    });

    if (!updated) {
      return res.status(404).json({ ok: false, error: 'Firma no encontrada.' });
    }

    return res.json({
      ok: true,
      message: 'Firma actualizada correctamente.',
      firma: updated
    });
  } catch (error) {
    console.error(`[RemitosController.updateFirma] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al actualizar la firma del remito.',
      details: error.message
    });
  }
}

/**
 * Sección 4.2.4 V2.0: Eliminar registro de v2_REMITOS_FIRMADOS + archivo local/SharePoint (opcional).
 */
async function deleteFirma(req, res) {
  try {
    const tables = getV2Tables();
    const firmaId = Number(req.params.firmaId);
    if (!Number.isInteger(firmaId) || firmaId <= 0) {
      return res.status(400).json({ ok: false, error: 'Id_remito_firmado inválido.' });
    }

    const deletedRow = await withAuditConnection(req.user, async (connection) => {
      const [rows] = await connection.query(
        `SELECT * FROM \`${tables.REMITOS_FIRMADOS}\` WHERE Id_remito_firmado = ? LIMIT 1`,
        [firmaId]
      );
      if (!rows || rows.length === 0) return null;

      await connection.query(
        `DELETE FROM \`${tables.REMITOS_FIRMADOS}\` WHERE Id_remito_firmado = ?`,
        [firmaId]
      );
      return rows[0];
    });

    if (!deletedRow) {
      return res.status(404).json({ ok: false, error: 'Firma no encontrada.' });
    }

    const localCandidate =
      deletedRow.Nombre_archivo ||
      (deletedRow.Url_imagen && String(deletedRow.Url_imagen).startsWith('/uploads/')
        ? path.basename(String(deletedRow.Url_imagen))
        : null);
    if (localCandidate) {
      try {
        const fullPath = path.join(uploadsDir, path.basename(String(localCandidate).trim()));
        if (fs.existsSync(fullPath)) {
          fs.unlinkSync(fullPath);
        }
      } catch (fsErr) {
        console.warn(`[RemitosController.deleteFirma] No se pudo borrar archivo local: ${fsErr.message}`);
      }
    }

    const spDelete = await SharePointService.deleteFromSharePoint({
      fileName: deletedRow.Nombre_archivo || localCandidate,
      sharepointUrl: deletedRow.Sharepoint_url || deletedRow.Url_imagen
    });

    return res.json({
      ok: true,
      message: 'Imagen y registro de firma eliminados correctamente.',
      sharepoint_deleted: Boolean(spDelete?.ok)
    });
  } catch (error) {
    console.error(`[RemitosController.deleteFirma] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al eliminar la firma del remito.',
      details: error.message
    });
  }
}

/**
 * Sincronización de lote de firmas V2.0 generadas en modo Offline.
 */
async function syncOffline(req, res) {
  try {
    const tables = getV2Tables();
    const user = req.user;
    const items = req.body?.items;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        ok: false,
        error: 'El cuerpo de la petición debe contener un array de "items" para sincronizar.'
      });
    }

    let procesados = 0;
    const sincronizados = [];
    const errores = [];

    for (const item of items) {
      try {
        const result = await withAuditConnection(user, async (connection) => {
          return insertFirmaRecord(connection, tables, user, item);
        });
        if (result.error) {
          errores.push({ queue_id: item.queue_id || null, error: result.error });
          continue;
        }
        procesados += 1;
        sincronizados.push(result.firma);
      } catch (itemErr) {
        errores.push({ queue_id: item.queue_id || null, error: itemErr.message });
      }
    }

    return res.json({
      ok: true,
      message: `Sincronización completada: ${procesados} firmas registradas.`,
      procesados,
      sincronizados,
      errores
    });
  } catch (error) {
    console.error(`[RemitosController.syncOffline] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error durante la sincronización de firmas offline.'
    });
  }
}

module.exports = {
  buscarRemito,
  uploadFoto,
  getFirmaImagen,
  getFirmasByEtapa,
  createFirma,
  updateFirma,
  deleteFirma,
  syncOffline,
  signFirmaImagenUrl,
  verifyFirmaImagenSignature
};
