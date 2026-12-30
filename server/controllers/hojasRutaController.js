const { pool, withAuditConnection } = require('../config/db');
const {
  getV2Tables,
  getRetornableProductIds,
  getCajonesTipos
} = require('../config/v2Schema');
const finnegansService = require('../services/finnegansService');
const { emailService } = require('../services/emailService');

const NON_NEGATIVE_INT_REGEX = /^\d+$/;
const POSITIVE_INT_REGEX = /^[1-9]\d*$/;
const NON_ZERO_INT_REGEX = /^-?[1-9]\d*$/;
const DATE_ISO_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_NOVEDAD_TIPOS = ['ENTREGA_ACTUAL', 'DEVOLUCION_ANTERIOR', 'ENTREGA', 'DEVOLUCION'];

function isValidIsoDate(val) {
  if (!DATE_ISO_REGEX.test(String(val || '').trim())) return false;
  const d = new Date(`${val}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
}

function parseNonNegativeIntEnv(value, fallback) {
  const parsed = parseInt(value, 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

function allowUnassignedFallback(user) {
  return Boolean(!user?.organizacion_id && process.env.ALLOW_UNASSIGNED_HR_FALLBACK === 'true');
}

/**
 * Obtiene cabecera de hoja de ruta desde HOJAS_DE_RUTA_A_ENTREGAR
 * validando acceso del chofer por EMail o por mapeo organizacion_id.
 */
async function findHojaRutaHeader(transaccionId, user) {
  const txId = Number(transaccionId);
  if (!Number.isInteger(txId) || txId <= 0) {
    return null;
  }

  const tables = getV2Tables();
  const baseSelect = `
    SELECT
      v.Transaccionid,
      v.Hoja_de_ruta,
      v.Fecha,
      hr.Usr_viaje AS Viaje,
      COALESCE(NULLIF(TRIM(v.Chofer), ''), NULLIF(TRIM(tr.Nombre), ''), 'Sin Chofer Asignado') AS Chofer,
      v.EMail,
      COALESCE(NULLIF(TRIM(tr.Nombre), ''), NULLIF(TRIM(v.Chofer), ''), 'Transporte No Informado') AS Transporte,
      v.Patente_camion,
      v.Patente_acoplado,
      hr.Organizacionid_chofer,
      hr.Organizacionid_transportista,
      COALESCE(hrc.estado, 'PENDIENTE') AS estado_cierre
    FROM HOJAS_DE_RUTA_A_ENTREGAR v
    LEFT JOIN HOJA_DE_RUTA hr ON hr.Transaccionid = v.Transaccionid
    LEFT JOIN ORGANIZACION tr ON tr.Organizacionid = hr.Organizacionid_transportista
    LEFT JOIN \`${tables.HOJA_RUTA_CIERRE}\` hrc ON hrc.Transaccionid = v.Transaccionid
  `;

  if (user.organizacion_id) {
    const [mappedRows] = await pool.query(
      `${baseSelect}
       WHERE v.Transaccionid = ?
         AND (LOWER(v.EMail) = LOWER(?) OR hr.Organizacionid_chofer = ? OR hr.Organizacionid_transportista = ?)
       LIMIT 1`,
      [txId, user.email, user.organizacion_id, user.organizacion_id]
    );
    return mappedRows?.[0] || null;
  }

  const [emailRows] = await pool.query(
    `${baseSelect} WHERE v.Transaccionid = ? AND LOWER(v.EMail) = LOWER(?) LIMIT 1`,
    [txId, user.email]
  );
  if (emailRows && emailRows.length > 0) {
    return emailRows[0];
  }

  if (allowUnassignedFallback(user)) {
    const [fallbackRows] = await pool.query(`${baseSelect} WHERE v.Transaccionid = ? LIMIT 1`, [txId]);
    return fallbackRows?.[0] || null;
  }

  return null;
}

/**
 * Sección 4.2: Listado de hojas de ruta asignadas al chofer autenticado.
 */
async function getHojasDeRuta(req, res) {
  try {
    const user = req.user;
    const defaultLimit = parseInt(process.env.MAX_HOJAS_RUTA_LIST || '20', 10);
    const parsedLimit = parseInt(req.query.limit || defaultLimit, 10);
    const limit = Number.isInteger(parsedLimit) && parsedLimit > 0 ? parsedLimit : 20;
    const diasAtras = parseNonNegativeIntEnv(process.env.HOJAS_RUTA_DIAS_ATRAS, 1);
    const diasAdelante = parseNonNegativeIntEnv(process.env.HOJAS_RUTA_DIAS_ADELANTE, 1);
    const dateWindowClause =
      'DATE(v.Fecha) BETWEEN DATE_SUB(CURDATE(), INTERVAL ? DAY) AND DATE_ADD(CURDATE(), INTERVAL ? DAY)';
    const tables = getV2Tables();
    const pendingClause = "COALESCE(hrc.estado, 'PENDIENTE') <> 'CERRADA'";

    const baseSelect = `
      SELECT
        v.Hoja_de_ruta,
        v.Fecha,
        hr.Usr_viaje AS Viaje,
        COALESCE(NULLIF(TRIM(v.Chofer), ''), NULLIF(TRIM(tr.Nombre), ''), 'Sin Chofer Asignado') AS Chofer,
        v.Patente_camion,
        v.Patente_acoplado,
        COALESCE(NULLIF(TRIM(tr.Nombre), ''), NULLIF(TRIM(v.Chofer), ''), 'Transporte No Informado') AS Transporte,
        v.Transaccionid,
        v.EMail,
        COALESCE(hrc.estado, 'PENDIENTE') AS estado_cierre
      FROM HOJAS_DE_RUTA_A_ENTREGAR v
      LEFT JOIN HOJA_DE_RUTA hr ON hr.Transaccionid = v.Transaccionid
      LEFT JOIN ORGANIZACION tr ON tr.Organizacionid = hr.Organizacionid_transportista
      LEFT JOIN \`${tables.HOJA_RUTA_CIERRE}\` hrc ON hrc.Transaccionid = v.Transaccionid
    `;

    let rows = [];
    let fallbackUsed = false;

    if (user.organizacion_id) {
      const [mappedRows] = await pool.query(
        `${baseSelect}
         WHERE (LOWER(v.EMail) = LOWER(?) OR hr.Organizacionid_chofer = ? OR hr.Organizacionid_transportista = ?)
           AND ${dateWindowClause}
           AND ${pendingClause}
         ORDER BY v.Fecha DESC, v.Transaccionid DESC
         LIMIT ?`,
        [user.email, user.organizacion_id, user.organizacion_id, diasAtras, diasAdelante, limit]
      );
      rows = mappedRows || [];
    } else {
      const [emailRows] = await pool.query(
        `${baseSelect}
         WHERE LOWER(v.EMail) = LOWER(?)
           AND ${dateWindowClause}
           AND ${pendingClause}
         ORDER BY v.Fecha DESC, v.Transaccionid DESC
         LIMIT ?`,
        [user.email, diasAtras, diasAdelante, limit]
      );
      rows = emailRows || [];

      if (rows.length === 0 && allowUnassignedFallback(user)) {
        const [fallbackRows] = await pool.query(
          `${baseSelect}
           WHERE ${dateWindowClause}
             AND ${pendingClause}
           ORDER BY v.Fecha DESC, v.Transaccionid DESC
           LIMIT ?`,
          [diasAtras, diasAdelante, limit]
        );
        rows = fallbackRows || [];
        fallbackUsed = true;
      }
    }

    return res.json({
      ok: true,
      fallback_sin_email: fallbackUsed,
      ventana_dias: {
        atras: diasAtras,
        adelante: diasAdelante
      },
      hojas_ruta: rows
    });
  } catch (error) {
    console.error(`[HojasRutaController.getHojasDeRuta] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al consultar las hojas de ruta asignadas.',
      details: error.message
    });
  }
}

/**
 * Paso 2 del wizard V2.0: Lugares de entrega únicos con contadores de Novedades, Retornables y Firmas.
 */
async function getLugaresByTransaccion(req, res) {
  try {
    const tables = getV2Tables();
    const { transaccionId } = req.params;
    const hojaRuta = await findHojaRutaHeader(transaccionId, req.user);

    if (!hojaRuta) {
      return res.status(404).json({
        ok: false,
        error: 'Hoja de ruta no encontrada o no asignada al chofer autenticado.'
      });
    }

    const [rows] = await pool.query(
      `SELECT
         TRIM(e.Direccionentrega) AS lugar,
         COUNT(DISTINCT e.Organizacionidoperador) AS total_clientes,
         GROUP_CONCAT(DISTINCT NULLIF(TRIM(cl.Nombre), '') ORDER BY cl.Nombre ASC SEPARATOR ' · ') AS clientes_preview,
         COUNT(DISTINCT ir.Id_transaccion_remito) AS total_remitos,
         COUNT(DISTINCT nov.NovedadId) AS total_novedades,
         COUNT(DISTINCT CASE WHEN rci.cantidad_check_chofer > 0 THEN rci.id_remito_cajones_item END) AS total_retornables,
         COUNT(DISTINCT rf.Id_remito_firmado) AS total_firmas
       FROM HOJA_RUTA_ETAPA e
       LEFT JOIN ORGANIZACION cl ON cl.Organizacionid = e.Organizacionidoperador
       LEFT JOIN HOJA_RUTA_ITEM_REMITO ir ON ir.Id_etapa = e.Id_etapa
       LEFT JOIN \`${tables.HOJA_RUTA_NOVEDADES}\` nov
         ON nov.Transaccionid = e.Transaccionid_hoja_de_ruta
         AND nov.Id_etapa COLLATE utf8mb4_0900_ai_ci = e.Id_etapa COLLATE utf8mb4_0900_ai_ci
       LEFT JOIN \`${tables.REMITO_CAJONES}\` rc
         ON rc.transaccion_id = e.Transaccionid_hoja_de_ruta
         AND rc.id_etapa COLLATE utf8mb4_0900_ai_ci = e.Id_etapa COLLATE utf8mb4_0900_ai_ci
       LEFT JOIN \`${tables.REMITO_CAJONES_ITEMS}\` rci
         ON rci.id_remito_cajones = rc.id_remito_cajones
       LEFT JOIN \`${tables.REMITOS_FIRMADOS}\` rf
         ON rf.Transaccionid = e.Transaccionid_hoja_de_ruta
         AND rf.Id_etapa COLLATE utf8mb4_0900_ai_ci = e.Id_etapa COLLATE utf8mb4_0900_ai_ci
       WHERE e.Transaccionid_hoja_de_ruta = ?
         AND NULLIF(TRIM(e.Direccionentrega), '') IS NOT NULL
       GROUP BY TRIM(e.Direccionentrega)
       ORDER BY TRIM(e.Direccionentrega) ASC`,
      [hojaRuta.Transaccionid]
    );

    const lugares = (rows || []).map((r) => ({
      lugar: r.lugar,
      total_clientes: Number(r.total_clientes || 0),
      clientes_preview: r.clientes_preview || '',
      total_remitos: Number(r.total_remitos || 0),
      total_novedades: Number(r.total_novedades || 0),
      total_retornables: Number(r.total_retornables || 0),
      total_firmas: Number(r.total_firmas || 0)
    }));

    return res.json({
      ok: true,
      hoja_ruta: hojaRuta,
      lugares
    });
  } catch (error) {
    console.error(`[HojasRutaController.getLugaresByTransaccion] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al consultar los lugares de entrega de la hoja de ruta.',
      details: error.message
    });
  }
}

async function queryNovedadesData(transaccionId, lugar = '') {
  const tables = getV2Tables();
  const cleanLugar = String(lugar || '').trim();
  const etapaParams = [transaccionId];
  let etapaLugarClause = '';
  if (cleanLugar) {
    etapaLugarClause = 'AND TRIM(e.Direccionentrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci';
    etapaParams.push(cleanLugar);
  }

  const [etapas] = await pool.query(
    `SELECT
       e.Id_etapa,
       TRIM(e.Direccionentrega) AS Lugar_de_Entrega,
       e.Organizacionidoperador AS Id_cliente,
       cl.Codigo AS Codigo_Cliente,
       cl.Nombre AS Cliente
     FROM HOJA_RUTA_ETAPA e
     LEFT JOIN ORGANIZACION cl ON cl.Organizacionid = e.Organizacionidoperador
     WHERE e.Transaccionid_hoja_de_ruta = ?
       ${etapaLugarClause}
     ORDER BY TRIM(e.Direccionentrega) ASC, cl.Nombre ASC, e.Id_etapa ASC`,
    etapaParams
  );

  const novParams = [transaccionId];
  let novLugarClause = '';
  if (cleanLugar) {
    novLugarClause = `AND (
      TRIM(n.Lugar_de_Entrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci
      OR TRIM(e.Direccionentrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci
    )`;
    novParams.push(cleanLugar, cleanLugar);
  }

  const [novedades] = await pool.query(
    `SELECT
       n.NovedadId,
       n.Operacionitemid_remito,
       n.Id_transaccion_remito,
       COALESCE(n.Numeroremito, r.Numeroremito) AS Numeroremito,
       n.Id_etapa,
       n.Transaccionid,
       COALESCE(NULLIF(TRIM(n.Lugar_de_Entrega), ''), TRIM(e.Direccionentrega)) AS Lugar_de_Entrega,
       n.Id_cliente,
       o.Codigo AS Codigo_Cliente,
       o.Nombre AS Cliente,
       n.Productoid,
       p.Codigo AS Codigo_Producto,
       p.Nombre AS Producto,
       n.Cantidad,
       n.codigo_motivo_dif,
       COALESCE(vm.descripcion, TRIM(md.Descripcion)) AS Motivo_diferencia,
       COALESCE(NULLIF(TRIM(md.TipoNovedad), ''), vm.tipo_novedad, 'ENTREGA o DEVOLUCION') AS tipo_novedad,
       n.Tipo,
       DATE_FORMAT(n.fecha_vencimiento, '%Y-%m-%d') AS fecha_vencimiento,
       n.usuario_email,
       n.updated_at
     FROM \`${tables.HOJA_RUTA_NOVEDADES}\` n
     LEFT JOIN HOJA_RUTA_ETAPA e
       ON e.Id_etapa COLLATE utf8mb4_0900_ai_ci = n.Id_etapa COLLATE utf8mb4_0900_ai_ci
     LEFT JOIN ORGANIZACION o ON o.Organizacionid = n.Id_cliente
     LEFT JOIN PRODUCTO p ON p.Productoid = n.Productoid
     LEFT JOIN \`${tables.MOTIVOS_NOVEDADES}\` vm ON vm.codigo = n.codigo_motivo_dif
     LEFT JOIN MOTIVO_DIFERENCIA md ON CAST(TRIM(md.Codigo) AS UNSIGNED) = n.codigo_motivo_dif
     LEFT JOIN REMITO r ON r.Id_transaccion_remito = n.Id_transaccion_remito
     WHERE n.Transaccionid = ?
       ${novLugarClause}
     ORDER BY n.NovedadId ASC`,
    novParams
  );

  const itemParams = [transaccionId];
  let itemLugarClause = '';
  if (cleanLugar) {
    itemLugarClause = 'AND TRIM(e.Direccionentrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci';
    itemParams.push(cleanLugar);
  }

  const [itemsAEntregar] = await pool.query(
    `SELECT
       COALESCE(ir.Operacionitemid_remito, ir.Hojarutaitemid) AS Operacionitemid_remito,
       ir.Hojarutaitemid,
       ir.Id_etapa,
       TRIM(e.Direccionentrega) AS Lugar_de_Entrega,
       ir.Id_transaccion_remito,
       r.Numeroremito,
       COALESCE(r.Organizacioniddestinatarioremito, e.Organizacionidoperador) AS Id_cliente,
       cl.Codigo AS Codigo_Cliente,
       cl.Nombre AS Cliente,
       ir.Productoid,
       p.Codigo AS Codigo_Producto,
       TRIM(COALESCE(p.Codigomtx, '')) AS Codigomtx,
       p.Nombre AS Producto,
       ir.Cantidad
     FROM HOJA_RUTA_ITEM_REMITO ir
     INNER JOIN HOJA_RUTA_ETAPA e ON e.Id_etapa = ir.Id_etapa
     LEFT JOIN REMITO r ON r.Id_transaccion_remito = ir.Id_transaccion_remito
     LEFT JOIN ORGANIZACION cl ON cl.Organizacionid = COALESCE(r.Organizacioniddestinatarioremito, e.Organizacionidoperador)
     LEFT JOIN PRODUCTO p ON p.Productoid = ir.Productoid
     WHERE e.Transaccionid_hoja_de_ruta = ?
       ${itemLugarClause}
     ORDER BY r.Numeroremito ASC, ir.Hojarutaitemid ASC`,
    itemParams
  );

  // Armar lista de clientes incluidos en la etapa / remitos / novedades ya cargadas
  const clientesMap = new Map();
  const ensureCliente = (idCliente, codigo, nombre, idEtapa, lugarEntrega, enHojaActual) => {
    const cid = Number(idCliente);
    if (!Number.isInteger(cid) || cid <= 0) return;
    if (!clientesMap.has(cid)) {
      clientesMap.set(cid, {
        Id_cliente: cid,
        Codigo_Cliente: codigo || '',
        Cliente: nombre || `Cliente #${cid}`,
        Id_etapa: idEtapa || null,
        Lugar_de_Entrega: lugarEntrega || cleanLugar || '',
        en_hoja_actual: Boolean(enHojaActual)
      });
    } else if (enHojaActual) {
      const curr = clientesMap.get(cid);
      curr.en_hoja_actual = true;
      if (!curr.Id_etapa && idEtapa) curr.Id_etapa = idEtapa;
    }
  };

  for (const et of etapas || []) {
    ensureCliente(et.Id_cliente, et.Codigo_Cliente, et.Cliente, et.Id_etapa, et.Lugar_de_Entrega, true);
  }
  for (const it of itemsAEntregar || []) {
    ensureCliente(it.Id_cliente, it.Codigo_Cliente, it.Cliente, it.Id_etapa, it.Lugar_de_Entrega, true);
  }
  for (const nv of novedades || []) {
    ensureCliente(nv.Id_cliente, nv.Codigo_Cliente, nv.Cliente, nv.Id_etapa, nv.Lugar_de_Entrega, false);
  }

  return {
    etapas: etapas || [],
    clientes_etapa: Array.from(clientesMap.values()),
    novedades: novedades || [],
    items_a_entregar: itemsAEntregar || []
  };
}

/**
 * Sección 4.2.1 V2.0: Obtener novedades, clientes de la etapa, ítems remitidos y catálogos.
 */
async function getNovedadesByTransaccion(req, res) {
  try {
    const tables = getV2Tables();
    const { transaccionId } = req.params;
    const cleanLugar = String(req.query.lugar || '').trim();
    const hojaRuta = await findHojaRutaHeader(transaccionId, req.user);

    if (!hojaRuta) {
      return res.status(404).json({
        ok: false,
        error: 'Hoja de ruta no encontrada o no asignada al chofer autenticado.'
      });
    }

    const data = await queryNovedadesData(hojaRuta.Transaccionid, cleanLugar);

    const [productos] = await pool.query(
      `SELECT
         Productoid AS id_producto,
         Codigo AS codigo,
         Nombre AS nombre,
         TRIM(COALESCE(Codigomtx, '')) AS codigomtx
       FROM PRODUCTO
       WHERE Activo = '1' OR Activo = 1 OR Activo IS NULL
       ORDER BY Nombre ASC`
    );

    const diasHabituales = parseNonNegativeIntEnv(process.env.CLIENTES_HABITUALES_DIAS_ATRAS, 180);
    let clientesHabituales = [];
    if (cleanLugar) {
      const [habRows] = await pool.query(
        `SELECT DISTINCT
           o.Organizacionid AS id_cliente,
           o.Codigo AS codigo,
           o.Nombre AS nombre,
           CASE
             WHEN (
               (? IS NOT NULL AND (hr.Organizacionid_chofer = ? OR hr.Organizacionid_transportista = ?))
               OR LOWER(COALESCE(v.EMail, '')) = LOWER(?)
             ) THEN 1
             ELSE 0
           END AS mismo_chofer
         FROM HOJA_RUTA_ETAPA e
         INNER JOIN HOJA_DE_RUTA hr ON hr.Transaccionid = e.Transaccionid_hoja_de_ruta
         LEFT JOIN HOJAS_DE_RUTA_A_ENTREGAR v ON v.Transaccionid = hr.Transaccionid
         LEFT JOIN HOJA_RUTA_ITEM_REMITO ir ON ir.Id_etapa = e.Id_etapa
         LEFT JOIN REMITO r ON r.Id_transaccion_remito = ir.Id_transaccion_remito
         INNER JOIN ORGANIZACION o ON o.Organizacionid = COALESCE(r.Organizacioniddestinatarioremito, e.Organizacionidoperador)
         WHERE TRIM(e.Direccionentrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci
           AND hr.Fecha >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
           AND (o.Activo = '1' OR o.Activo = 1 OR o.Activo IS NULL)
         ORDER BY mismo_chofer DESC, o.Nombre ASC`,
        [
          req.user?.organizacion_id || null,
          req.user?.organizacion_id || null,
          req.user?.organizacion_id || null,
          req.user?.email || '',
          cleanLugar,
          diasHabituales
        ]
      );
      const seenCli = new Set();
      clientesHabituales = (habRows || []).filter((c) => {
        const id = Number(c.id_cliente);
        if (!id || seenCli.has(id)) return false;
        seenCli.add(id);
        return true;
      }).map(({ id_cliente, codigo, nombre }) => ({ id_cliente, codigo, nombre }));
    }

    const [motivos] = await pool.query(
      `SELECT
         vm.codigo AS codigo,
         vm.descripcion AS descripcion,
         UPPER(COALESCE(NULLIF(TRIM(md.TipoNovedad), ''), vm.tipo_novedad, '')) AS tipo_novedad
       FROM \`${tables.MOTIVOS_NOVEDADES}\` vm
       LEFT JOIN MOTIVO_DIFERENCIA md ON CAST(TRIM(md.Codigo) AS UNSIGNED) = vm.codigo
       WHERE vm.activo = 1
         AND UPPER(COALESCE(NULLIF(TRIM(md.TipoNovedad), ''), vm.tipo_novedad, '')) IN ('ENTREGA', 'DEVOLUCION')
       ORDER BY FIELD(UPPER(COALESCE(NULLIF(TRIM(md.TipoNovedad), ''), vm.tipo_novedad, '')), 'ENTREGA', 'DEVOLUCION') ASC, vm.descripcion ASC`
    );

    const [infRows] = await pool.query(
      `SELECT Id_cliente, estado, cantidad_cierres, cerrado_at, reabierto_at, email_enviado_at
       FROM \`${tables.INFORMES_CLIENTE}\`
       WHERE Transaccionid = ?
         ${cleanLugar ? 'AND TRIM(Lugar_de_Entrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci' : ''}`,
      cleanLugar ? [hojaRuta.Transaccionid, cleanLugar] : [hojaRuta.Transaccionid]
    );

    return res.json({
      ok: true,
      hoja_ruta: hojaRuta,
      lugar: cleanLugar || null,
      ...data,
      informes_clientes: infRows || [],
      catalogos: {
        productos: productos || [],
        clientes: clientesHabituales,
        motivos: motivos || []
      }
    });
  } catch (error) {
    console.error(`[HojasRutaController.getNovedadesByTransaccion] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al consultar las novedades de la hoja de ruta.',
      details: error.message
    });
  }
}

/**
 * Sección 4.2.1 V2.0: Guardar / actualizar / eliminar registros en v2_HOJA_RUTA_NOVEDADES
 * con lógica condicional por tipo_novedad (ENTREGA, DEVOLUCION, ENTREGA o DEVOLUCION).
 */
async function guardarNovedades(req, res) {
  try {
    const tables = getV2Tables();
    const { transaccionId } = req.params;
    const { lugar, novedades = [], deleted_ids = [] } = req.body || {};
    const cleanLugar = String(lugar || '').trim();
    const hojaRuta = await findHojaRutaHeader(transaccionId, req.user);

    if (!hojaRuta) {
      return res.status(404).json({
        ok: false,
        error: 'Hoja de ruta no encontrada o no asignada al chofer autenticado.'
      });
    }

    if (!Array.isArray(novedades) || !Array.isArray(deleted_ids)) {
      return res.status(400).json({
        ok: false,
        error: 'Formato inválido: se esperaban listas "novedades" y "deleted_ids".'
      });
    }

    const [motivosRows] = await pool.query(
      `SELECT
         vm.codigo,
         vm.descripcion,
         COALESCE(NULLIF(TRIM(md.TipoNovedad), ''), vm.tipo_novedad, 'ENTREGA o DEVOLUCION') AS tipo_novedad
       FROM \`${tables.MOTIVOS_NOVEDADES}\` vm
       LEFT JOIN MOTIVO_DIFERENCIA md ON CAST(TRIM(md.Codigo) AS UNSIGNED) = vm.codigo`
    );
    const motivoMap = new Map(
      (motivosRows || []).map((m) => [Number(m.codigo), m])
    );

    const [itemsRemito] = await pool.query(
      `SELECT
         COALESCE(ir.Operacionitemid_remito, ir.Hojarutaitemid) AS Operacionitemid_remito,
         ir.Id_etapa,
         TRIM(e.Direccionentrega) AS Lugar_de_Entrega,
         ir.Id_transaccion_remito,
         r.Numeroremito,
         COALESCE(r.Organizacioniddestinatarioremito, e.Organizacionidoperador) AS Id_cliente,
         ir.Productoid
       FROM HOJA_RUTA_ITEM_REMITO ir
       INNER JOIN HOJA_RUTA_ETAPA e ON e.Id_etapa = ir.Id_etapa
       LEFT JOIN REMITO r ON r.Id_transaccion_remito = ir.Id_transaccion_remito
       WHERE e.Transaccionid_hoja_de_ruta = ?`,
      [hojaRuta.Transaccionid]
    );

    const itemByOpId = new Map();
    const itemsByClientProd = new Map();
    const itemsByLugarClientProd = new Map();
    for (const it of itemsRemito || []) {
      const opId = Number(it.Operacionitemid_remito);
      if (Number.isInteger(opId) && opId > 0) {
        itemByOpId.set(opId, it);
      }
      const key = `${Number(it.Id_cliente || 0)}::${Number(it.Productoid || 0)}`;
      if (!itemsByClientProd.has(key)) itemsByClientProd.set(key, []);
      itemsByClientProd.get(key).push(it);
      const lugarNorm = String(it.Lugar_de_Entrega || '').trim().toLowerCase();
      const lKey = `${lugarNorm}::${key}`;
      if (!itemsByLugarClientProd.has(lKey)) itemsByLugarClientProd.set(lKey, []);
      itemsByLugarClientProd.get(lKey).push(it);
    }

    const [fallbackEtapas] = await pool.query(
      `SELECT Id_etapa, TRIM(Direccionentrega) AS Lugar_de_Entrega
       FROM HOJA_RUTA_ETAPA
       WHERE Transaccionid_hoja_de_ruta = ?
       ORDER BY Id_etapa ASC`,
      [hojaRuta.Transaccionid]
    );
    const defaultEtapaObj =
      (fallbackEtapas || []).find(
        (e) => cleanLugar && String(e.Lugar_de_Entrega || '').toLowerCase() === cleanLugar.toLowerCase()
      ) || fallbackEtapas?.[0] || null;

    const normalized = [];
    for (const nv of novedades) {
      const prodId = Number(nv.Productoid);
      if (!Number.isInteger(prodId) || prodId <= 0) {
        return res.status(400).json({
          ok: false,
          error: 'Debe seleccionar un producto válido para cada novedad.'
        });
      }

      const cantStr = nv.Cantidad === null || nv.Cantidad === undefined ? '' : String(nv.Cantidad).trim();

      const codigoMotivo = Number(nv.codigo_motivo_dif);
      const motivoMeta = motivoMap.get(codigoMotivo);
      if (!motivoMeta) {
        return res.status(400).json({
          ok: false,
          error: 'Debe seleccionar un motivo válido de novedad.'
        });
      }

      const idEtapa = String(nv.Id_etapa || defaultEtapaObj?.Id_etapa || '').trim();
      if (!idEtapa) {
        return res.status(400).json({
          ok: false,
          error: 'No se pudo determinar la etapa (Id_etapa) de la novedad.'
        });
      }

      const idCliente = nv.Id_cliente ? Number(nv.Id_cliente) : null;
      const lugarEntrega = String(nv.Lugar_de_Entrega || cleanLugar || defaultEtapaObj?.Lugar_de_Entrega || '').trim().slice(0, 250);
      const tipoMotivo = String(motivoMeta.tipo_novedad || '').trim().toUpperCase();
      let tipoRegistro = nv.Tipo ? String(nv.Tipo).trim().toUpperCase() : null;
      if (tipoRegistro && !VALID_NOVEDAD_TIPOS.includes(tipoRegistro)) {
        tipoRegistro = null;
      }

      let opItemId = nv.Operacionitemid_remito ? Number(nv.Operacionitemid_remito) : null;
      let idTxRemito = nv.Id_transaccion_remito ? Number(nv.Id_transaccion_remito) : null;
      let nroRemito = nv.Numeroremito ? String(nv.Numeroremito).trim().slice(0, 45) : null;
      let fechaVencimiento = null;

      if (tipoMotivo !== 'ENTREGA' && tipoMotivo !== 'DEVOLUCION') {
        return res.status(400).json({
          ok: false,
          error: `El motivo "${motivoMeta.descripcion}" no es de tipo ENTREGA ni DEVOLUCION y no puede utilizarse en novedades.`
        });
      }

      if (tipoMotivo === 'DEVOLUCION') {
        if (!POSITIVE_INT_REGEX.test(cantStr)) {
          return res.status(400).json({
            ok: false,
            error: 'Para motivos de tipo DEVOLUCION, la cantidad debe ser un número entero positivo a partir de 1.'
          });
        }
        const rawVenc = String(nv.fecha_vencimiento || '').trim().slice(0, 10);
        if (!isValidIsoDate(rawVenc)) {
          return res.status(400).json({
            ok: false,
            error: 'Para motivos de tipo DEVOLUCION, la fecha de vencimiento es obligatoria.'
          });
        }
        fechaVencimiento = rawVenc;
        tipoRegistro = 'DEVOLUCION';
        opItemId = null;
        idTxRemito = null;
        nroRemito = null;
      } else {
        if (!NON_ZERO_INT_REGEX.test(cantStr)) {
          return res.status(400).json({
            ok: false,
            error: 'Para motivos de tipo ENTREGA, la cantidad debe ser un número entero distinto de cero (admite negativos).'
          });
        }
        tipoRegistro = 'ENTREGA';
        const lKey = `${lugarEntrega.toLowerCase()}::${Number(idCliente || 0)}::${prodId}`;
        const matchesLugar = itemsByLugarClientProd.get(lKey) || [];
        const matchesClient = matchesLugar.length > 0
          ? matchesLugar
          : (itemsByClientProd.get(`${Number(idCliente || 0)}::${prodId}`) || []);

        if (matchesClient.length === 0) {
          return res.status(400).json({
            ok: false,
            error: 'El producto seleccionado para ENTREGA no pertenece a los remitos transportados en esta Hoja de Ruta para el cliente y lugar.'
          });
        }

        if (opItemId && itemByOpId.has(opItemId)) {
          const matched = itemByOpId.get(opItemId);
          idTxRemito = matched.Id_transaccion_remito || idTxRemito;
          nroRemito = matched.Numeroremito || nroRemito;
        } else if (matchesClient.length === 1) {
          opItemId = Number(matchesClient[0].Operacionitemid_remito);
          idTxRemito = matchesClient[0].Id_transaccion_remito || null;
          nroRemito = matchesClient[0].Numeroremito || null;
        } else if (matchesClient.length > 1) {
          return res.status(400).json({
            ok: false,
            error: `Hay ${matchesClient.length} remitos posibles para el producto seleccionado; elija cuál corresponde.`
          });
        }
      }

      normalized.push({
        NovedadId: nv.NovedadId ? Number(nv.NovedadId) : null,
        Operacionitemid_remito: opItemId,
        Id_transaccion_remito: idTxRemito,
        Numeroremito: nroRemito,
        Id_etapa: idEtapa,
        Lugar_de_Entrega: lugarEntrega || null,
        Id_cliente: idCliente,
        Productoid: prodId,
        Cantidad: parseInt(cantStr, 10),
        codigo_motivo_dif: codigoMotivo,
        Tipo: tipoRegistro,
        fecha_vencimiento: fechaVencimiento
      });
    }

    const cleanDeletedIds = deleted_ids
      .map((id) => Number(id))
      .filter((id) => Number.isInteger(id) && id > 0);

    const resumen = await withAuditConnection(req.user, async (connection) => {
      await connection.beginTransaction();
      try {
        let eliminadas = 0;
        let insertadas = 0;
        let actualizadas = 0;

        if (cleanDeletedIds.length > 0) {
          const [delRes] = await connection.query(
            `DELETE FROM \`${tables.HOJA_RUTA_NOVEDADES}\`
             WHERE Transaccionid = ? AND NovedadId IN (${cleanDeletedIds.map(() => '?').join(',')})`,
            [hojaRuta.Transaccionid, ...cleanDeletedIds]
          );
          eliminadas = delRes?.affectedRows || 0;
        }

        for (const nv of normalized) {
          if (nv.NovedadId) {
            await connection.query(
              `UPDATE \`${tables.HOJA_RUTA_NOVEDADES}\`
               SET Operacionitemid_remito = ?,
                   Id_transaccion_remito = ?,
                   Numeroremito = ?,
                   Id_etapa = ?,
                   Lugar_de_Entrega = ?,
                   Id_cliente = ?,
                   Productoid = ?,
                   Cantidad = ?,
                   codigo_motivo_dif = ?,
                   Tipo = ?,
                   fecha_vencimiento = ?,
                   usuario_email = ?
               WHERE NovedadId = ? AND Transaccionid = ?`,
              [
                nv.Operacionitemid_remito,
                nv.Id_transaccion_remito,
                nv.Numeroremito,
                nv.Id_etapa,
                nv.Lugar_de_Entrega,
                nv.Id_cliente,
                nv.Productoid,
                nv.Cantidad,
                nv.codigo_motivo_dif,
                nv.Tipo,
                nv.fecha_vencimiento,
                req.user?.email || null,
                nv.NovedadId,
                hojaRuta.Transaccionid
              ]
            );
            actualizadas += 1;
          } else {
            await connection.query(
              `INSERT INTO \`${tables.HOJA_RUTA_NOVEDADES}\`
                 (Operacionitemid_remito, Id_transaccion_remito, Numeroremito, Id_etapa, Transaccionid,
                  Lugar_de_Entrega, Id_cliente, Productoid, Cantidad, codigo_motivo_dif, Tipo, fecha_vencimiento, usuario_email)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                nv.Operacionitemid_remito,
                nv.Id_transaccion_remito,
                nv.Numeroremito,
                nv.Id_etapa,
                hojaRuta.Transaccionid,
                nv.Lugar_de_Entrega,
                nv.Id_cliente,
                nv.Productoid,
                nv.Cantidad,
                nv.codigo_motivo_dif,
                nv.Tipo,
                nv.fecha_vencimiento,
                req.user?.email || null
              ]
            );
            insertadas += 1;
          }
        }

        await connection.commit();
        return { insertadas, actualizadas, eliminadas };
      } catch (txErr) {
        await connection.rollback();
        throw txErr;
      }
    });

    const refreshed = await queryNovedadesData(hojaRuta.Transaccionid, cleanLugar);
    return res.json({
      ok: true,
      message: `Novedades guardadas correctamente (Nuevas: ${resumen.insertadas}, Actualizadas: ${resumen.actualizadas}, Eliminadas: ${resumen.eliminadas}).`,
      resumen,
      ...refreshed
    });
  } catch (error) {
    console.error(`[HojasRutaController.guardarNovedades] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al guardar las novedades de la hoja de ruta.',
      details: error.message
    });
  }
}

async function queryRetornablesGrouped(transaccionId, lugar = '') {
  const tables = getV2Tables();
  const prodIds = getRetornableProductIds();
  const tipos = getCajonesTipos();
  const cleanLugar = String(lugar || '').trim();

  const etapaParams = [transaccionId];
  let lugarClause = '';
  if (cleanLugar) {
    lugarClause = 'AND TRIM(e.Direccionentrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci';
    etapaParams.push(cleanLugar);
  }

  const [etapas] = await pool.query(
    `SELECT
       e.Transaccionid_hoja_de_ruta AS Transaccionid,
       e.Id_etapa,
       TRIM(e.Direccionentrega) AS Lugar_de_Entrega,
       e.Organizacionidoperador AS id_cliente,
       cl.Nombre AS Cliente
     FROM HOJA_RUTA_ETAPA e
     LEFT JOIN ORGANIZACION cl ON cl.Organizacionid = e.Organizacionidoperador
     WHERE e.Transaccionid_hoja_de_ruta = ?
       ${lugarClause}
     ORDER BY TRIM(e.Direccionentrega) ASC, cl.Nombre ASC, e.Id_etapa ASC`,
    etapaParams
  );

  const rcParams = [transaccionId];
  let rcLugarClause = '';
  if (cleanLugar) {
    rcLugarClause = 'AND TRIM(rc.lugar_entrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci';
    rcParams.push(cleanLugar);
  }

  const [rcRows] = await pool.query(
    `SELECT
       rc.id_remito_cajones,
       rc.id_etapa,
       rc.transaccion_id,
       TRIM(rc.lugar_entrega) AS lugar_entrega,
       rc.id_cliente,
       rc.cliente_nombre,
       rc.tipo,
       rci.id_remito_cajones_item,
       rci.Productoid,
       rci.cantidad_check_chofer
     FROM \`${tables.REMITO_CAJONES}\` rc
     LEFT JOIN \`${tables.REMITO_CAJONES_ITEMS}\` rci
       ON rci.id_remito_cajones = rc.id_remito_cajones
     WHERE rc.transaccion_id = ?
       ${rcLugarClause}
     ORDER BY rc.id_remito_cajones ASC`,
    rcParams
  );

  const grouped = new Map();
  const ensureEntry = (idEtapa, lugarEntrega, idCliente, cliente) => {
    const key = `${idEtapa}::${idCliente || 0}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        Transaccionid: Number(transaccionId),
        Id_etapa: idEtapa,
        Lugar_de_Entrega: lugarEntrega || cleanLugar || 'Sin Dirección',
        id_cliente: idCliente ? Number(idCliente) : null,
        Cliente: cliente || 'Sin Cliente',
        cajones_entregados: 0,
        cajones_devueltos: 0,
        diferencia_cajones: 0,
        pallets_entregados: 0,
        pallets_devueltos: 0,
        diferencia_pallets: 0,
        id_remito_entrega: null,
        id_remito_devolucion: null,
        id_item_cajones_entrega: null,
        id_item_cajones_devolucion: null,
        id_item_pallets_entrega: null,
        id_item_pallets_devolucion: null
      });
    }
    return grouped.get(key);
  };

  for (const et of etapas || []) {
    ensureEntry(et.Id_etapa, et.Lugar_de_Entrega, et.id_cliente, et.Cliente);
  }

  for (const r of rcRows || []) {
    const entry = ensureEntry(r.id_etapa, r.lugar_entrega, r.id_cliente, r.cliente_nombre);
    const tipo = Number(r.tipo);
    const prodId = Number(r.Productoid);
    const qty = Number(r.cantidad_check_chofer || 0);

    if (tipo === tipos.ENTREGA) {
      entry.id_remito_entrega = r.id_remito_cajones;
      if (prodId === prodIds.CAJONES) {
        entry.cajones_entregados = qty;
        entry.id_item_cajones_entrega = r.id_remito_cajones_item || null;
      } else if (prodId === prodIds.PALLETS) {
        entry.pallets_entregados = qty;
        entry.id_item_pallets_entrega = r.id_remito_cajones_item || null;
      }
    } else if (tipo === tipos.DEVOLUCION) {
      entry.id_remito_devolucion = r.id_remito_cajones;
      if (prodId === prodIds.CAJONES) {
        entry.cajones_devueltos = qty;
        entry.id_item_cajones_devolucion = r.id_remito_cajones_item || null;
      } else if (prodId === prodIds.PALLETS) {
        entry.pallets_devueltos = qty;
        entry.id_item_pallets_devolucion = r.id_remito_cajones_item || null;
      }
    }

    entry.diferencia_cajones = entry.cajones_devueltos - entry.cajones_entregados;
    entry.diferencia_pallets = entry.pallets_devueltos - entry.pallets_entregados;
  }

  return Array.from(grouped.values());
}

/**
 * Sección 4.2.3 V2.0: Obtener retornables (cajones y pallets) por etapa/cliente.
 */
async function getRetornablesByTransaccion(req, res) {
  try {
    const { transaccionId } = req.params;
    const cleanLugar = String(req.query.lugar || '').trim();
    const hojaRuta = await findHojaRutaHeader(transaccionId, req.user);

    if (!hojaRuta) {
      return res.status(404).json({
        ok: false,
        error: 'Hoja de ruta no encontrada o no asignada al chofer autenticado.'
      });
    }

    const tables = getV2Tables();
    const items = await queryRetornablesGrouped(hojaRuta.Transaccionid, cleanLugar);
    const [infRows] = await pool.query(
      `SELECT Id_cliente, estado, cantidad_cierres, cerrado_at, reabierto_at
       FROM \`${tables.INFORMES_CLIENTE}\`
       WHERE Transaccionid = ?
         ${cleanLugar ? 'AND TRIM(Lugar_de_Entrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci' : ''}`,
      cleanLugar ? [hojaRuta.Transaccionid, cleanLugar] : [hojaRuta.Transaccionid]
    );
    return res.json({
      ok: true,
      hoja_ruta: hojaRuta,
      lugar: cleanLugar || null,
      product_ids: getRetornableProductIds(),
      informes_clientes: infRows || [],
      items
    });
  } catch (error) {
    console.error(`[HojasRutaController.getRetornablesByTransaccion] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al consultar retornables (cajones y pallets).',
      details: error.message
    });
  }
}

async function upsertRetornableTipo(connection, tables, {
  transaccionId,
  idEtapa,
  lugarEntrega,
  fecha,
  idCliente,
  clienteNombre,
  tipo,
  cajonesQty,
  palletsQty,
  existingCabId,
  existingCajonesItemId,
  existingPalletsItemId,
  usuarioEmail
}) {
  const prodIds = getRetornableProductIds();
  const shouldCreate =
    cajonesQty > 0 ||
    palletsQty > 0 ||
    Boolean(existingCabId || existingCajonesItemId || existingPalletsItemId);
  if (!shouldCreate) return;

  let cabId = existingCabId ? Number(existingCabId) : null;
  if (!cabId) {
    const [found] = await connection.query(
      `SELECT id_remito_cajones
       FROM \`${tables.REMITO_CAJONES}\`
       WHERE transaccion_id = ? AND id_etapa = ? AND id_cliente <=> ? AND tipo = ?
       LIMIT 1`,
      [transaccionId, idEtapa, idCliente, tipo]
    );
    if (found && found.length > 0) {
      cabId = found[0].id_remito_cajones;
    }
  }

  if (!cabId) {
    const [ins] = await connection.query(
      `INSERT INTO \`${tables.REMITO_CAJONES}\`
         (id_etapa, transaccion_id, id_transaccion_remito, fecha, id_cliente, cliente_nombre, lugar_entrega, numero, tipo, usuario_email)
       VALUES (?, ?, NULL, ?, ?, ?, ?, NULL, ?, ?)`,
      [idEtapa, transaccionId, fecha, idCliente, clienteNombre, lugarEntrega, tipo, usuarioEmail]
    );
    cabId = ins.insertId;
  }

  const upsertLine = async (productId, cantidad, knownItemId) => {
    if (cantidad === 0 && !knownItemId) {
      const [existingLine] = await connection.query(
        `SELECT id_remito_cajones_item FROM \`${tables.REMITO_CAJONES_ITEMS}\`
         WHERE id_remito_cajones = ? AND Productoid = ? LIMIT 1`,
        [cabId, productId]
      );
      if (!existingLine || existingLine.length === 0) return;
      await connection.query(
        `UPDATE \`${tables.REMITO_CAJONES_ITEMS}\` SET cantidad_check_chofer = ? WHERE id_remito_cajones_item = ?`,
        [cantidad, existingLine[0].id_remito_cajones_item]
      );
      return;
    }

    if (knownItemId) {
      await connection.query(
        `UPDATE \`${tables.REMITO_CAJONES_ITEMS}\` SET cantidad_check_chofer = ? WHERE id_remito_cajones_item = ?`,
        [cantidad, Number(knownItemId)]
      );
      return;
    }

    await connection.query(
      `INSERT INTO \`${tables.REMITO_CAJONES_ITEMS}\`
         (id_remito_cajones, cantidad, cantidad_check_chofer, cantidad_check_sector_cajones, Productoid)
       VALUES (?, NULL, ?, NULL, ?)
       ON DUPLICATE KEY UPDATE cantidad_check_chofer = VALUES(cantidad_check_chofer)`,
      [cabId, cantidad, productId]
    );
  };

  await upsertLine(prodIds.CAJONES, cajonesQty, existingCajonesItemId);
  await upsertLine(prodIds.PALLETS, palletsQty, existingPalletsItemId);
}

/**
 * Sección 4.2.3 V2.0: Guardar retornables (2 cabeceras separadas Entrega / Devolución en v2_REMITO_CAJONES
 * e ítems con Productoid=2026 Cajones y Productoid=3871 Pallets en v2_REMITO_CAJONES_ITEMS).
 */
async function guardarRetornables(req, res) {
  try {
    const tables = getV2Tables();
    const tipos = getCajonesTipos();
    const { transaccionId } = req.params;
    const { items, lugar } = req.body || {};
    const cleanLugar = String(lugar || '').trim();
    const hojaRuta = await findHojaRutaHeader(transaccionId, req.user);

    if (!hojaRuta) {
      return res.status(404).json({
        ok: false,
        error: 'Hoja de ruta no encontrada o no asignada al chofer autenticado.'
      });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        ok: false,
        error: 'Debe informar al menos un movimiento de retornables.'
      });
    }

    const normalized = [];
    for (const item of items) {
      const ceStr = String(item.cajones_entregados ?? '0').trim();
      const cdStr = String(item.cajones_devueltos ?? '0').trim();
      const peStr = String(item.pallets_entregados ?? '0').trim();
      const pdStr = String(item.pallets_devueltos ?? '0').trim();

      if (
        !NON_NEGATIVE_INT_REGEX.test(ceStr) ||
        !NON_NEGATIVE_INT_REGEX.test(cdStr) ||
        !NON_NEGATIVE_INT_REGEX.test(peStr) ||
        !NON_NEGATIVE_INT_REGEX.test(pdStr)
      ) {
        return res.status(400).json({
          ok: false,
          error: 'Las cantidades de cajones y pallets deben ser números enteros positivos o cero.'
        });
      }

      const idEtapa = String(item.Id_etapa || '').trim();
      if (!idEtapa) {
        return res.status(400).json({
          ok: false,
          error: 'Falta el identificador de etapa (Id_etapa) en uno de los registros de retornables.'
        });
      }

      normalized.push({
        Id_etapa: idEtapa,
        Lugar_de_Entrega: String(item.Lugar_de_Entrega || cleanLugar || 'Entrega en Ruta').trim().slice(0, 250),
        id_cliente: item.id_cliente ? Number(item.id_cliente) : null,
        Cliente: String(item.Cliente || 'Cliente').trim().slice(0, 200),
        cajones_entregados: parseInt(ceStr, 10),
        cajones_devueltos: parseInt(cdStr, 10),
        pallets_entregados: parseInt(peStr, 10),
        pallets_devueltos: parseInt(pdStr, 10),
        id_remito_entrega: item.id_remito_entrega || null,
        id_remito_devolucion: item.id_remito_devolucion || null,
        id_item_cajones_entrega: item.id_item_cajones_entrega || null,
        id_item_cajones_devolucion: item.id_item_cajones_devolucion || null,
        id_item_pallets_entrega: item.id_item_pallets_entrega || null,
        id_item_pallets_devolucion: item.id_item_pallets_devolucion || null
      });
    }

    const fecha = new Date().toISOString().slice(0, 10);

    await withAuditConnection(req.user, async (connection) => {
      await connection.beginTransaction();
      try {
        for (const row of normalized) {
          await upsertRetornableTipo(connection, tables, {
            transaccionId: hojaRuta.Transaccionid,
            idEtapa: row.Id_etapa,
            lugarEntrega: row.Lugar_de_Entrega,
            fecha,
            idCliente: row.id_cliente,
            clienteNombre: row.Cliente,
            tipo: tipos.ENTREGA,
            cajonesQty: row.cajones_entregados,
            palletsQty: row.pallets_entregados,
            existingCabId: row.id_remito_entrega,
            existingCajonesItemId: row.id_item_cajones_entrega,
            existingPalletsItemId: row.id_item_pallets_entrega,
            usuarioEmail: req.user?.email || null
          });

          await upsertRetornableTipo(connection, tables, {
            transaccionId: hojaRuta.Transaccionid,
            idEtapa: row.Id_etapa,
            lugarEntrega: row.Lugar_de_Entrega,
            fecha,
            idCliente: row.id_cliente,
            clienteNombre: row.Cliente,
            tipo: tipos.DEVOLUCION,
            cajonesQty: row.cajones_devueltos,
            palletsQty: row.pallets_devueltos,
            existingCabId: row.id_remito_devolucion,
            existingCajonesItemId: row.id_item_cajones_devolucion,
            existingPalletsItemId: row.id_item_pallets_devolucion,
            usuarioEmail: req.user?.email || null
          });
        }
        await connection.commit();
      } catch (txErr) {
        await connection.rollback();
        throw txErr;
      }
    });

    const updatedItems = await queryRetornablesGrouped(hojaRuta.Transaccionid, cleanLugar);
    return res.json({
      ok: true,
      lugar: cleanLugar || null,
      message: `Retornables guardados correctamente (${normalized.length} clientes procesados).`,
      items: updatedItems
    });
  } catch (error) {
    console.error(`[HojasRutaController.guardarRetornables] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al guardar movimientos de retornables.',
      details: error.message
    });
  }
}

/**
 * Productos comercializados con un cliente (endpoint Finnegans DYPortalProductosAPI_V26_1)
 * con caché LRU en memoria y fallback al maestro local PRODUCTO.
 */
async function getProductosCliente(req, res) {
  try {
    const { transaccionId } = req.params;
    const hojaRuta = await findHojaRutaHeader(transaccionId, req.user);
    if (!hojaRuta) {
      return res.status(404).json({
        ok: false,
        error: 'Hoja de ruta no encontrada o no asignada al chofer autenticado.'
      });
    }

    let clienteCodigo = String(req.query.cliente_codigo || '').trim();
    const idCliente = req.query.id_cliente ? Number(req.query.id_cliente) : null;

    if (!clienteCodigo && idCliente && Number.isInteger(idCliente) && idCliente > 0) {
      const [orgRows] = await pool.query(
        'SELECT Codigo FROM ORGANIZACION WHERE Organizacionid = ? LIMIT 1',
        [idCliente]
      );
      clienteCodigo = String(orgRows?.[0]?.Codigo || '').trim();
    }

    const [localProducts] = await pool.query(
      `SELECT
         Productoid AS id_producto,
         Codigo AS codigo,
         Nombre AS nombre,
         TRIM(COALESCE(Codigomtx, '')) AS codigomtx
       FROM PRODUCTO
       WHERE Activo = '1' OR Activo = 1 OR Activo IS NULL
       ORDER BY Nombre ASC`
    );

    const result = await finnegansService.getProductsByClientCode(
      clienteCodigo,
      localProducts || []
    );

    return res.json({
      ok: true,
      cliente_codigo: clienteCodigo || null,
      id_cliente: idCliente || null,
      source: result.source,
      warning: result.warning,
      productos: result.productos || []
    });
  } catch (error) {
    console.error(`[HojasRutaController.getProductosCliente] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al obtener la lista de productos del cliente.',
      details: error.message
    });
  }
}

function buildSnapshotDiff(prevSnap, nextSnap) {
  const changes = [];
  if (!prevSnap || typeof prevSnap !== 'object') return changes;

  const prevRet = prevSnap.retornables || {};
  const nextRet = nextSnap.retornables || {};
  if (Number(prevRet.cajones_entregados || 0) !== Number(nextRet.cajones_entregados || 0)) {
    changes.push(`${nextSnap.Cliente}: Cajones entregados ${prevRet.cajones_entregados || 0} → ${nextRet.cajones_entregados || 0}`);
  }
  if (Number(prevRet.cajones_devueltos || 0) !== Number(nextRet.cajones_devueltos || 0)) {
    changes.push(`${nextSnap.Cliente}: Cajones devueltos ${prevRet.cajones_devueltos || 0} → ${nextRet.cajones_devueltos || 0}`);
  }
  if (Number(prevRet.pallets_entregados || 0) !== Number(nextRet.pallets_entregados || 0)) {
    changes.push(`${nextSnap.Cliente}: Pallets entregados ${prevRet.pallets_entregados || 0} → ${nextRet.pallets_entregados || 0}`);
  }
  if (Number(prevRet.pallets_devueltos || 0) !== Number(nextRet.pallets_devueltos || 0)) {
    changes.push(`${nextSnap.Cliente}: Pallets devueltos ${prevRet.pallets_devueltos || 0} → ${nextRet.pallets_devueltos || 0}`);
  }

  const prevNov = Array.isArray(prevSnap.novedades) ? prevSnap.novedades : [];
  const nextNov = Array.isArray(nextSnap.novedades) ? nextSnap.novedades : [];
  const novSig = (list) => list
    .map((n) => `${n.Productoid}|${n.codigo_motivo_dif}|${n.Cantidad}|${n.fecha_vencimiento || ''}`)
    .sort()
    .join(';');
  if (novSig(prevNov) !== novSig(nextNov)) {
    changes.push(`${nextSnap.Cliente}: Se actualizaron las novedades (${prevNov.length} → ${nextNov.length} ítems)`);
  }

  const prevFir = Array.isArray(prevSnap.firmas) ? prevSnap.firmas : [];
  const nextFir = Array.isArray(nextSnap.firmas) ? nextSnap.firmas : [];
  const firSig = (list) => list
    .map((f) => `${f.Nro_remito || f.Id_transaccion_remito}|${f.Firmado_cliente ? 1 : 0}|${f.Firmado_distribuidor ? 1 : 0}`)
    .sort()
    .join(';');
  if (firSig(prevFir) !== firSig(nextFir)) {
    changes.push(`${nextSnap.Cliente}: Se actualizaron los remitos/firmas (${prevFir.length} → ${nextFir.length} fotos)`);
  }

  return changes;
}

async function computeEstadoLugarData(transaccionId, cleanLugar) {
  const tables = getV2Tables();
  const [cierreRows] = await pool.query(
    `SELECT estado, fecha_cierre, usuario_cierre FROM \`${tables.HOJA_RUTA_CIERRE}\` WHERE Transaccionid = ? LIMIT 1`,
    [transaccionId]
  );
  const hojaRutaCerrada = cierreRows?.[0]?.estado === 'CERRADA';

  const novData = await queryNovedadesData(transaccionId, cleanLugar);
  const retItems = await queryRetornablesGrouped(transaccionId, cleanLugar);

  const [remitoRows] = await pool.query(
    `SELECT DISTINCT
       ir.Id_etapa,
       COALESCE(r.Organizacioniddestinatarioremito, e.Organizacionidoperador) AS Id_cliente,
       ir.Id_transaccion_remito,
       r.Numeroremito
     FROM HOJA_RUTA_ITEM_REMITO ir
     INNER JOIN HOJA_RUTA_ETAPA e ON e.Id_etapa = ir.Id_etapa
     LEFT JOIN REMITO r ON r.Id_transaccion_remito = ir.Id_transaccion_remito
     WHERE e.Transaccionid_hoja_de_ruta = ?
       AND ir.Id_transaccion_remito IS NOT NULL
       ${cleanLugar ? 'AND TRIM(e.Direccionentrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci' : ''}`,
    cleanLugar ? [transaccionId, cleanLugar] : [transaccionId]
  );

  const [firmaRows] = await pool.query(
    `SELECT Id_remito_firmado, Id_etapa, Id_cliente, Id_transaccion_remito, Nro_remito,
            Firmado_cliente, Firmado_distribuidor, Latitud, Longitud, Fecha_hora
     FROM \`${tables.REMITOS_FIRMADOS}\`
     WHERE Transaccionid = ?
       ${cleanLugar ? 'AND TRIM(Lugar_de_Entrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci' : ''}`,
    cleanLugar ? [transaccionId, cleanLugar] : [transaccionId]
  );

  const [infRows] = await pool.query(
    `SELECT Id_cliente, estado, cantidad_cierres, cerrado_at, reabierto_at, email_enviado_at, ultimo_snapshot_json
     FROM \`${tables.INFORMES_CLIENTE}\`
     WHERE Transaccionid = ?
       ${cleanLugar ? 'AND TRIM(Lugar_de_Entrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci' : ''}`,
    cleanLugar ? [transaccionId, cleanLugar] : [transaccionId]
  );

  const infByClient = new Map((infRows || []).map((r) => [Number(r.Id_cliente), r]));
  const retByClient = new Map();
  for (const rt of retItems || []) {
    retByClient.set(Number(rt.id_cliente || 0), rt);
  }

  const clientes = (novData.clientes_etapa || []).map((cli) => {
    const cid = Number(cli.Id_cliente);
    const inf = infByClient.get(cid);
    const cliNovs = (novData.novedades || []).filter((n) => Number(n.Id_cliente) === cid);
    const cliRet = retByClient.get(cid) || null;
    const hasRetRow = Boolean(cliRet && (cliRet.id_remito_entrega || cliRet.id_remito_devolucion));
    const cliRemitos = (remitoRows || []).filter(
      (r) => Number(r.Id_cliente) === cid || (cli.Id_etapa && String(r.Id_etapa) === String(cli.Id_etapa))
    );
    const cliFirmas = (firmaRows || []).filter(
      (f) => Number(f.Id_cliente) === cid || (cli.Id_etapa && String(f.Id_etapa) === String(cli.Id_etapa))
    );

    const coveredIds = new Set();
    const coveredNros = new Set();
    for (const f of cliFirmas) {
      if (f.Id_transaccion_remito) coveredIds.add(Number(f.Id_transaccion_remito));
      if (f.Nro_remito) coveredNros.add(String(f.Nro_remito).trim().toLowerCase());
    }

    const seenRem = new Set();
    const remitosSinFoto = [];
    for (const r of cliRemitos) {
      const rid = Number(r.Id_transaccion_remito);
      if (seenRem.has(rid)) continue;
      seenRem.add(rid);
      const nro = r.Numeroremito || String(rid);
      const covered = coveredIds.has(rid) || coveredNros.has(String(nro).trim().toLowerCase());
      if (!covered) {
        remitosSinFoto.push({ Id_transaccion_remito: rid, Numeroremito: nro });
      }
    }

    const sinRegistros = cliNovs.length === 0 && !hasRetRow && cliFirmas.length === 0;
    return {
      Id_cliente: cid,
      Id_etapa: cli.Id_etapa || null,
      Cliente: cli.Cliente || `Cliente #${cid}`,
      Lugar_de_Entrega: cli.Lugar_de_Entrega || cleanLugar,
      estado: inf?.estado || 'ABIERTO',
      cantidad_cierres: Number(inf?.cantidad_cierres || 0),
      reabierto_at: inf?.reabierto_at || null,
      cerrado_at: inf?.cerrado_at || null,
      email_enviado_at: inf?.email_enviado_at || null,
      total_novedades: cliNovs.length,
      has_retornables: hasRetRow,
      total_remitos: seenRem.size,
      total_firmas: cliFirmas.length,
      remitos_sin_foto: remitosSinFoto,
      sin_registros: sinRegistros,
      _prev_snapshot: inf?.ultimo_snapshot_json || null,
      _snapshot: {
        Id_cliente: cid,
        Cliente: cli.Cliente || `Cliente #${cid}`,
        novedades: cliNovs.map((n) => ({
          NovedadId: n.NovedadId,
          Productoid: n.Productoid,
          Producto: n.Producto,
          Cantidad: n.Cantidad,
          codigo_motivo_dif: n.codigo_motivo_dif,
          Motivo_diferencia: n.Motivo_diferencia,
          Tipo: n.Tipo,
          fecha_vencimiento: n.fecha_vencimiento || null
        })),
        retornables: cliRet
          ? {
            cajones_entregados: Number(cliRet.cajones_entregados || 0),
            cajones_devueltos: Number(cliRet.cajones_devueltos || 0),
            pallets_entregados: Number(cliRet.pallets_entregados || 0),
            pallets_devueltos: Number(cliRet.pallets_devueltos || 0)
          }
          : { cajones_entregados: 0, cajones_devueltos: 0, pallets_entregados: 0, pallets_devueltos: 0 },
        firmas: cliFirmas.map((f) => ({
          Id_remito_firmado: f.Id_remito_firmado,
          Id_transaccion_remito: f.Id_transaccion_remito,
          Nro_remito: f.Nro_remito,
          Firmado_cliente: Boolean(f.Firmado_cliente),
          Firmado_distribuidor: Boolean(f.Firmado_distribuidor)
        }))
      }
    };
  });

  const remitosSinFotoGlobal = [];
  for (const c of clientes) {
    for (const r of c.remitos_sin_foto) {
      remitosSinFotoGlobal.push(`Falta fotografía de Remito ${r.Numeroremito}`);
    }
  }

  return {
    hoja_ruta_cerrada: hojaRutaCerrada,
    cierre_info: cierreRows?.[0] || null,
    clientes,
    remitos_sin_foto_mensajes: remitosSinFotoGlobal
  };
}

/**
 * Estado consolidado de cierre / completitud de un lugar de entrega.
 */
async function getEstadoLugar(req, res) {
  try {
    const { transaccionId } = req.params;
    const cleanLugar = String(req.query.lugar || '').trim();
    const hojaRuta = await findHojaRutaHeader(transaccionId, req.user);
    if (!hojaRuta) {
      return res.status(404).json({ ok: false, error: 'Hoja de ruta no encontrada o no asignada.' });
    }
    const estado = await computeEstadoLugarData(hojaRuta.Transaccionid, cleanLugar);
    const clientesPublic = estado.clientes.map(({ _prev_snapshot, _snapshot, ...rest }) => rest);
    return res.json({
      ok: true,
      hoja_ruta: hojaRuta,
      lugar: cleanLugar || null,
      hoja_ruta_cerrada: estado.hoja_ruta_cerrada,
      clientes: clientesPublic,
      remitos_sin_foto_mensajes: estado.remitos_sin_foto_mensajes
    });
  } catch (error) {
    console.error(`[HojasRutaController.getEstadoLugar] Error: ${error.message}`);
    return res.status(500).json({ ok: false, error: 'Error al obtener estado del lugar.', details: error.message });
  }
}

/**
 * Cierra el informe por cada cliente del lugar de entrega y envía correo al responsable + BCC.
 */
async function cerrarInformeLugar(req, res) {
  try {
    const tables = getV2Tables();
    const { transaccionId } = req.params;
    const cleanLugar = String(req.body?.lugar || '').trim();
    const hojaRuta = await findHojaRutaHeader(transaccionId, req.user);
    if (!hojaRuta) {
      return res.status(404).json({ ok: false, error: 'Hoja de ruta no encontrada o no asignada.' });
    }

    const estado = await computeEstadoLugarData(hojaRuta.Transaccionid, cleanLugar);
    if (estado.hoja_ruta_cerrada) {
      return res.status(409).json({
        ok: false,
        error: 'Esta hoja de ruta ya fue cerrada en planta y no admite modificaciones.'
      });
    }

    if (estado.remitos_sin_foto_mensajes.length > 0) {
      return res.status(400).json({
        ok: false,
        error: estado.remitos_sin_foto_mensajes.join(' · '),
        faltantes: estado.remitos_sin_foto_mensajes
      });
    }

    const filterIds = Array.isArray(req.body?.clientes_ids) && req.body.clientes_ids.length > 0
      ? new Set(req.body.clientes_ids.map((id) => Number(id)))
      : null;

    const targetClientes = estado.clientes.filter((c) => !filterIds || filterIds.has(c.Id_cliente));
    if (targetClientes.length === 0) {
      return res.status(400).json({ ok: false, error: 'No hay clientes en el lugar para cerrar.' });
    }

    let esCorreccion = false;
    const cambiosResumen = [];

    await withAuditConnection(req.user, async (conn) => {
      await conn.beginTransaction();
      try {
        for (const c of targetClientes) {
          if (c.cantidad_cierres >= 1) {
            esCorreccion = true;
            try {
              const prevParsed = c._prev_snapshot ? JSON.parse(c._prev_snapshot) : null;
              const diffLines = buildSnapshotDiff(prevParsed, c._snapshot);
              cambiosResumen.push(...diffLines);
            } catch {
              cambiosResumen.push(`${c.Cliente}: Informe reabierto y actualizado.`);
            }
          }

          await conn.query(
            `INSERT INTO \`${tables.INFORMES_CLIENTE}\`
               (Transaccionid, Id_etapa, Lugar_de_Entrega, Id_cliente, Cliente, estado, cantidad_cierres, cerrado_at, ultimo_snapshot_json, usuario_email)
             VALUES (?, ?, ?, ?, ?, 'CERRADO', 1, NOW(), ?, ?)
             ON DUPLICATE KEY UPDATE
               Id_etapa = VALUES(Id_etapa),
               Cliente = VALUES(Cliente),
               estado = 'CERRADO',
               cantidad_cierres = cantidad_cierres + 1,
               cerrado_at = NOW(),
               ultimo_snapshot_json = VALUES(ultimo_snapshot_json),
               usuario_email = VALUES(usuario_email)`,
            [
              hojaRuta.Transaccionid,
              c.Id_etapa,
              cleanLugar,
              c.Id_cliente,
              c.Cliente,
              JSON.stringify(c._snapshot),
              req.user?.email || null
            ]
          );
        }
        await conn.commit();
      } catch (txErr) {
        await conn.rollback();
        throw txErr;
      }
    });

    // Resolver email del responsable del lugar (intermediario/operador o cliente final)
    let destinatario = { nombre: cleanLugar, email: '' };
    try {
      const [opRows] = await pool.query(
        `SELECT
           o.Organizacionid,
           o.Nombre,
           COALESCE(NULLIF(TRIM(oe.email), ''), NULLIF(TRIM(o.EMail), '')) AS email_resuelto
         FROM HOJA_RUTA_ETAPA e
         INNER JOIN ORGANIZACION o ON o.Organizacionid = e.Organizacionidoperador
         LEFT JOIN \`${tables.ORGANIZACION_EMAILS}\` oe ON oe.Organizacionid = o.Organizacionid
         WHERE e.Transaccionid_hoja_de_ruta = ?
           AND TRIM(e.Direccionentrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci
         ORDER BY e.Id_etapa ASC
         LIMIT 1`,
        [hojaRuta.Transaccionid, cleanLugar]
      );
      if (opRows?.[0]) {
        destinatario = {
          nombre: opRows[0].Nombre || cleanLugar,
          email: opRows[0].email_resuelto || ''
        };
      }
    } catch (destErr) {
      console.warn(`[cerrarInformeLugar] No se pudo resolver destinatario: ${destErr.message}`);
    }

    // Resolver BCC desde configuración editable en Gestor Desktop o env var
    let bcc = process.env.INFORME_EMAIL_BCC || process.env.DEVOLUCIONES_EMAIL_BCC || '';
    try {
      const [cfgRows] = await pool.query(
        `SELECT valor FROM \`${tables.CONFIGURACION}\` WHERE clave = 'INFORME_EMAIL_BCC' LIMIT 1`
      );
      if (cfgRows?.[0]?.valor !== undefined && cfgRows[0].valor !== null && String(cfgRows[0].valor).trim() !== '') {
        bcc = String(cfgRows[0].valor).trim();
      }
    } catch (cfgErr) {
      console.warn(`[cerrarInformeLugar] No se pudo leer config BCC: ${cfgErr.message}`);
    }

    let emailResult = { sent: false, skipped: true };
    try {
      emailResult = await emailService.sendInformeCierreEmail({
        hojaRuta,
        lugar: cleanLugar,
        chofer: req.user,
        destinatario,
        bcc,
        clientesInformes: targetClientes.map((c) => c._snapshot),
        esCorreccion,
        cambiosResumen
      });
      if (emailResult.sent) {
        const ids = targetClientes.map((c) => c.Id_cliente);
        await pool.query(
          `UPDATE \`${tables.INFORMES_CLIENTE}\`
           SET email_enviado_at = NOW()
           WHERE Transaccionid = ?
             AND TRIM(Lugar_de_Entrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci
             AND Id_cliente IN (${ids.map(() => '?').join(',')})`,
          [hojaRuta.Transaccionid, cleanLugar, ...ids]
        );
      }
    } catch (mailErr) {
      console.warn(`[cerrarInformeLugar] Error enviando correo (el informe quedó cerrado): ${mailErr.message}`);
      emailResult = { sent: false, skipped: false, error: mailErr.message };
    }

    return res.json({
      ok: true,
      message: esCorreccion
        ? 'Informe corregido y cerrado correctamente.'
        : 'Informe cerrado y enviado correctamente.',
      es_correccion: esCorreccion,
      email_result: emailResult
    });
  } catch (error) {
    console.error(`[HojasRutaController.cerrarInformeLugar] Error: ${error.message}`);
    return res.status(500).json({ ok: false, error: 'Error al cerrar el informe.', details: error.message });
  }
}

/**
 * Reabre el informe de un cliente cerrado (solo si la Hoja de Ruta aún no fue cerrada en planta).
 */
async function reabrirClienteInforme(req, res) {
  try {
    const tables = getV2Tables();
    const { transaccionId } = req.params;
    const cleanLugar = String(req.body?.lugar || '').trim();
    const idCliente = Number(req.body?.id_cliente);

    if (!Number.isInteger(idCliente) || idCliente <= 0) {
      return res.status(400).json({ ok: false, error: 'id_cliente inválido.' });
    }

    const hojaRuta = await findHojaRutaHeader(transaccionId, req.user);
    if (!hojaRuta) {
      return res.status(404).json({ ok: false, error: 'Hoja de ruta no encontrada o no asignada.' });
    }

    if (hojaRuta.estado_cierre === 'CERRADA') {
      return res.status(409).json({
        ok: false,
        error: 'Esta hoja de ruta ya fue cerrada en planta y no puede reabrirse.'
      });
    }

    await withAuditConnection(req.user, async (conn) => {
      await conn.query(
        `UPDATE \`${tables.INFORMES_CLIENTE}\`
         SET estado = 'ABIERTO', reabierto_at = NOW(), usuario_email = ?
         WHERE Transaccionid = ?
           AND TRIM(Lugar_de_Entrega) COLLATE utf8mb4_0900_ai_ci = ? COLLATE utf8mb4_0900_ai_ci
           AND Id_cliente = ?`,
        [req.user?.email || null, hojaRuta.Transaccionid, cleanLugar, idCliente]
      );
    });

    return res.json({
      ok: true,
      message: 'Informe del cliente reabierto. Recordá cerrarlo nuevamente para reenviar la corrección.'
    });
  } catch (error) {
    console.error(`[HojasRutaController.reabrirClienteInforme] Error: ${error.message}`);
    return res.status(500).json({ ok: false, error: 'Error al reabrir el cliente.', details: error.message });
  }
}

module.exports = {
  getHojasDeRuta,
  getLugaresByTransaccion,
  getNovedadesByTransaccion,
  getProductosCliente,
  guardarNovedades,
  getRetornablesByTransaccion,
  guardarRetornables,
  getCajonesByTransaccion: getRetornablesByTransaccion,
  guardarCajones: guardarRetornables,
  getEstadoLugar,
  cerrarInformeLugar,
  reabrirClienteInforme
};
