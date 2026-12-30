const { pool, withAuditConnection } = require('../config/db');
const {
  getV2Tables,
  getRetornableProductIds,
  getCajonesTipos
} = require('../config/v2Schema');
const { signFirmaImagenUrl } = require('./remitosController');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_ROLES = ['sysadmin', 'logistica', 'chofer', 'cajones'];
const VALID_TIPO_NOVEDAD = ['ENTREGA', 'DEVOLUCION', 'ENTREGA o DEVOLUCION', 'NO APLICA'];
const ADMIN_DEFAULT_PAGE_SIZE = Math.max(parseInt(process.env.ADMIN_DEFAULT_PAGE_SIZE || '15', 10) || 15, 1);
const ADMIN_MAX_PAGE_SIZE = Math.max(parseInt(process.env.ADMIN_MAX_PAGE_SIZE || '100', 10) || 100, 10);

function parsePagination(query = {}) {
  const page = Math.max(parseInt(query.page || '1', 10) || 1, 1);
  const rawSize = parseInt(query.page_size || query.limit || String(ADMIN_DEFAULT_PAGE_SIZE), 10) || ADMIN_DEFAULT_PAGE_SIZE;
  const pageSize = Math.min(Math.max(rawSize, 1), ADMIN_MAX_PAGE_SIZE);
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function buildPagination(page, pageSize, total) {
  const totalNum = Number(total || 0);
  return {
    page,
    page_size: pageSize,
    total: totalNum,
    total_pages: Math.max(1, Math.ceil(totalNum / pageSize))
  };
}

/**
 * Dashboard principal del Gestor de Escritorio V2.0 (sysadmin / logistica).
 */
async function getDashboard(req, res) {
  try {
    const tables = getV2Tables();
    const prodIds = getRetornableProductIds();
    const tipos = getCajonesTipos();

    const [[hrStats]] = await pool.query(`
      SELECT COUNT(*) AS total_hojas_ruta_activas
      FROM HOJAS_DE_RUTA_A_ENTREGAR
    `);

    const [[novStats]] = await pool.query(`
      SELECT
        COUNT(*) AS total_novedades,
        COUNT(CASE WHEN Tipo IN ('ENTREGA', 'ENTREGA_ACTUAL') THEN 1 END) AS novedades_entrega,
        COUNT(CASE WHEN Tipo IN ('DEVOLUCION', 'DEVOLUCION_ANTERIOR') THEN 1 END) AS novedades_devolucion,
        COALESCE(SUM(Cantidad), 0) AS total_unidades_novedades
      FROM \`${tables.HOJA_RUTA_NOVEDADES}\`
    `);

    const [[retStats]] = await pool.query(
      `SELECT
         COALESCE(SUM(CASE WHEN rc.tipo = ? AND rci.Productoid = ? THEN rci.cantidad_check_chofer ELSE 0 END), 0) AS cajones_entregados,
         COALESCE(SUM(CASE WHEN rc.tipo = ? AND rci.Productoid = ? THEN rci.cantidad_check_chofer ELSE 0 END), 0) AS cajones_devueltos,
         COALESCE(SUM(CASE WHEN rc.tipo = ? AND rci.Productoid = ? THEN rci.cantidad_check_chofer ELSE 0 END), 0) AS pallets_entregados,
         COALESCE(SUM(CASE WHEN rc.tipo = ? AND rci.Productoid = ? THEN rci.cantidad_check_chofer ELSE 0 END), 0) AS pallets_devueltos
       FROM \`${tables.REMITO_CAJONES}\` rc
       INNER JOIN \`${tables.REMITO_CAJONES_ITEMS}\` rci ON rci.id_remito_cajones = rc.id_remito_cajones`,
      [
        tipos.ENTREGA, prodIds.CAJONES,
        tipos.DEVOLUCION, prodIds.CAJONES,
        tipos.ENTREGA, prodIds.PALLETS,
        tipos.DEVOLUCION, prodIds.PALLETS
      ]
    );

    const [[firmaStats]] = await pool.query(`
      SELECT COUNT(*) AS total_firmas
      FROM \`${tables.REMITOS_FIRMADOS}\`
    `);

    const [userRolesRows] = await pool.query(`
      SELECT rol, COUNT(*) AS cantidad
      FROM APP_USUARIOS
      WHERE activo = 1
      GROUP BY rol
    `);
    const usuariosPorRol = { sysadmin: 0, logistica: 0, cajones: 0, chofer: 0 };
    for (const r of userRolesRows || []) {
      usuariosPorRol[r.rol] = Number(r.cantidad || 0);
    }

    const [ultimasHojasRuta] = await pool.query(`
      SELECT
        v.Transaccionid,
        v.Hoja_de_ruta,
        v.Fecha,
        hr.Usr_viaje AS Viaje,
        COALESCE(NULLIF(TRIM(v.Chofer), ''), NULLIF(TRIM(tr.Nombre), ''), 'Sin Chofer Asignado') AS Chofer,
        COALESCE(NULLIF(TRIM(tr.Nombre), ''), 'Transporte No Informado') AS Transporte,
        v.Patente_camion,
        v.Patente_acoplado,
        COUNT(DISTINCT etapa.Id_etapa) AS total_paradas,
        COUNT(DISTINCT nov.NovedadId) AS total_novedades,
        COUNT(DISTINCT rf.Id_remito_firmado) AS total_firmas
      FROM HOJAS_DE_RUTA_A_ENTREGAR v
      LEFT JOIN HOJA_DE_RUTA hr ON hr.Transaccionid = v.Transaccionid
      LEFT JOIN ORGANIZACION tr ON tr.Organizacionid = hr.Organizacionid_transportista
      LEFT JOIN HOJA_RUTA_ETAPA etapa ON etapa.Transaccionid_hoja_de_ruta = v.Transaccionid
      LEFT JOIN \`${tables.HOJA_RUTA_NOVEDADES}\` nov ON nov.Transaccionid = v.Transaccionid
      LEFT JOIN \`${tables.REMITOS_FIRMADOS}\` rf ON rf.Transaccionid = v.Transaccionid
      GROUP BY v.Transaccionid, v.Hoja_de_ruta, v.Fecha, hr.Usr_viaje, v.Chofer, tr.Nombre, v.Patente_camion, v.Patente_acoplado
      ORDER BY v.Fecha DESC, v.Transaccionid DESC
      LIMIT 10
    `);

    let ultimosEventosAuditoria = [];
    if (req.user.rol === 'sysadmin') {
      const [audRows] = await pool.query(`
        SELECT id_auditoria, tabla_nombre, operacion, registro_pk, usuario_app, usuario_rol, fecha_hora
        FROM AUDITORIA
        ORDER BY id_auditoria DESC
        LIMIT 8
      `);
      ultimosEventosAuditoria = audRows || [];
    }

    const cajEnt = Number(retStats?.cajones_entregados || 0);
    const cajDev = Number(retStats?.cajones_devueltos || 0);
    const palEnt = Number(retStats?.pallets_entregados || 0);
    const palDev = Number(retStats?.pallets_devueltos || 0);

    return res.json({
      ok: true,
      kpis: {
        total_hojas_ruta_activas: Number(hrStats?.total_hojas_ruta_activas || 0),
        total_novedades: Number(novStats?.total_novedades || 0),
        novedades_entrega: Number(novStats?.novedades_entrega || 0),
        novedades_devolucion: Number(novStats?.novedades_devolucion || 0),
        total_unidades_novedades: Number(novStats?.total_unidades_novedades || 0),
        cajones_entregados: cajEnt,
        cajones_devueltos: cajDev,
        cajones_diferencia: cajDev - cajEnt,
        pallets_entregados: palEnt,
        pallets_devueltos: palDev,
        pallets_diferencia: palDev - palEnt,
        total_firmas: Number(firmaStats?.total_firmas || 0),
        usuarios_por_rol: usuariosPorRol
      },
      ultimas_hojas_ruta: ultimasHojasRuta || [],
      ultimos_eventos_auditoria: ultimosEventosAuditoria
    });
  } catch (error) {
    console.error(`[AdminController.getDashboard] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al cargar métricas del dashboard.',
      details: error.message
    });
  }
}

/**
 * Listado de Hojas de Ruta para seguimiento en escritorio V2.0 con paginación server-side.
 */
async function getHojasRutaAdmin(req, res) {
  try {
    const tables = getV2Tables();
    const q = (req.query.q || '').trim();
    const fechaDesde = (req.query.fecha_desde || '').trim();
    const fechaHasta = (req.query.fecha_hasta || '').trim();
    const filtroActividad = (req.query.filtro || '').trim().toUpperCase();
    const { page, pageSize, offset } = parsePagination(req.query);

    const whereClauses = ['1=1'];
    const params = [];

    if (q) {
      whereClauses.push(`(
        v.Hoja_de_ruta LIKE ?
        OR v.Chofer LIKE ?
        OR tr.Nombre LIKE ?
        OR v.Patente_camion LIKE ?
        OR v.Patente_acoplado LIKE ?
        OR hr.Usr_viaje LIKE ?
      )`);
      const pat = `%${q}%`;
      params.push(pat, pat, pat, pat, pat, pat);
    }
    if (fechaDesde) {
      whereClauses.push('v.Fecha >= ?');
      params.push(fechaDesde);
    }
    if (fechaHasta) {
      whereClauses.push('v.Fecha <= ?');
      params.push(fechaHasta);
    }

    let havingClause = '';
    if (filtroActividad === 'CON_NOVEDADES') {
      havingClause = 'HAVING total_novedades > 0';
    } else if (filtroActividad === 'CON_FIRMAS') {
      havingClause = 'HAVING total_firmas > 0';
    }

    const baseGroupedSql = `
      SELECT
        v.Transaccionid,
        v.Hoja_de_ruta,
        v.Fecha,
        hr.Usr_viaje AS Viaje,
        COALESCE(NULLIF(TRIM(v.Chofer), ''), NULLIF(TRIM(tr.Nombre), ''), 'Sin Chofer Asignado') AS Chofer,
        COALESCE(NULLIF(TRIM(tr.Nombre), ''), 'Transporte No Informado') AS Transporte,
        v.Patente_camion,
        v.Patente_acoplado,
        COUNT(DISTINCT etapa.Id_etapa) AS total_paradas,
        COUNT(DISTINCT nov.NovedadId) AS total_novedades,
        COUNT(DISTINCT rf.Id_remito_firmado) AS total_firmas
      FROM HOJAS_DE_RUTA_A_ENTREGAR v
      LEFT JOIN HOJA_DE_RUTA hr ON hr.Transaccionid = v.Transaccionid
      LEFT JOIN ORGANIZACION tr ON tr.Organizacionid = hr.Organizacionid_transportista
      LEFT JOIN HOJA_RUTA_ETAPA etapa ON etapa.Transaccionid_hoja_de_ruta = v.Transaccionid
      LEFT JOIN \`${tables.HOJA_RUTA_NOVEDADES}\` nov ON nov.Transaccionid = v.Transaccionid
      LEFT JOIN \`${tables.REMITOS_FIRMADOS}\` rf ON rf.Transaccionid = v.Transaccionid
      WHERE ${whereClauses.join(' AND ')}
      GROUP BY v.Transaccionid, v.Hoja_de_ruta, v.Fecha, hr.Usr_viaje, v.Chofer, tr.Nombre, v.Patente_camion, v.Patente_acoplado
      ${havingClause}
    `;

    const [[countRow]] = await pool.query(`SELECT COUNT(*) AS total FROM (${baseGroupedSql}) AS sub_hr`, params);
    const [rows] = await pool.query(
      `${baseGroupedSql} ORDER BY v.Fecha DESC, v.Transaccionid DESC LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    return res.json({
      ok: true,
      hojas_ruta: rows || [],
      pagination: buildPagination(page, pageSize, countRow?.total || 0)
    });
  } catch (error) {
    console.error(`[AdminController.getHojasRutaAdmin] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al listar hojas de ruta.',
      details: error.message
    });
  }
}

/**
 * Detalle consolidado V2.0 de una hoja de ruta: Novedades, Retornables (Cajones + Pallets) y Firmas con GPS.
 */
async function getHojaRutaDetalleAdmin(req, res) {
  try {
    const tables = getV2Tables();
    const prodIds = getRetornableProductIds();
    const tipos = getCajonesTipos();
    const txId = Number(req.params.transaccionId);
    if (!Number.isInteger(txId) || txId <= 0) {
      return res.status(400).json({ ok: false, error: 'Transaccionid inválido.' });
    }

    const [hrRows] = await pool.query(
      `SELECT
         v.Transaccionid,
         v.Hoja_de_ruta,
         v.Fecha,
         hr.Usr_viaje AS Viaje,
         COALESCE(NULLIF(TRIM(v.Chofer), ''), NULLIF(TRIM(tr.Nombre), ''), 'Sin Chofer Asignado') AS Chofer,
         COALESCE(NULLIF(TRIM(tr.Nombre), ''), 'Transporte No Informado') AS Transporte,
         v.Patente_camion,
         v.Patente_acoplado
       FROM HOJAS_DE_RUTA_A_ENTREGAR v
       LEFT JOIN HOJA_DE_RUTA hr ON hr.Transaccionid = v.Transaccionid
       LEFT JOIN ORGANIZACION tr ON tr.Organizacionid = hr.Organizacionid_transportista
       WHERE v.Transaccionid = ?
       LIMIT 1`,
      [txId]
    );

    if (!hrRows || hrRows.length === 0) {
      return res.status(404).json({ ok: false, error: 'Hoja de ruta no encontrada.' });
    }

    const [novedades] = await pool.query(
      `SELECT
         n.NovedadId,
         n.Id_etapa,
         n.Lugar_de_Entrega,
         o.Nombre AS Cliente,
         p.Nombre AS Producto,
         n.Cantidad,
         COALESCE(vm.descripcion, TRIM(md.Descripcion)) AS Motivo,
         n.Tipo,
         n.Numeroremito,
         n.Operacionitemid_remito,
         n.usuario_email
       FROM \`${tables.HOJA_RUTA_NOVEDADES}\` n
       LEFT JOIN ORGANIZACION o ON o.Organizacionid = n.Id_cliente
       LEFT JOIN PRODUCTO p ON p.Productoid = n.Productoid
       LEFT JOIN \`${tables.MOTIVOS_NOVEDADES}\` vm ON vm.codigo = n.codigo_motivo_dif
       LEFT JOIN MOTIVO_DIFERENCIA md ON CAST(TRIM(md.Codigo) AS UNSIGNED) = n.codigo_motivo_dif
       WHERE n.Transaccionid = ?
       ORDER BY n.NovedadId DESC`,
      [txId]
    );

    const [retRows] = await pool.query(
      `SELECT
         rc.id_etapa AS Id_etapa,
         rc.lugar_entrega AS Lugar_de_Entrega,
         rc.cliente_nombre AS Cliente,
         MAX(CASE WHEN rc.tipo = ? AND rci.Productoid = ? THEN COALESCE(rci.cantidad_check_chofer, 0) ELSE 0 END) AS cajones_entregados,
         MAX(CASE WHEN rc.tipo = ? AND rci.Productoid = ? THEN COALESCE(rci.cantidad_check_chofer, 0) ELSE 0 END) AS cajones_devueltos,
         MAX(CASE WHEN rc.tipo = ? AND rci.Productoid = ? THEN COALESCE(rci.cantidad_check_chofer, 0) ELSE 0 END) AS pallets_entregados,
         MAX(CASE WHEN rc.tipo = ? AND rci.Productoid = ? THEN COALESCE(rci.cantidad_check_chofer, 0) ELSE 0 END) AS pallets_devueltos
       FROM \`${tables.REMITO_CAJONES}\` rc
       LEFT JOIN \`${tables.REMITO_CAJONES_ITEMS}\` rci ON rci.id_remito_cajones = rc.id_remito_cajones
       WHERE rc.transaccion_id = ?
       GROUP BY rc.id_etapa, rc.lugar_entrega, rc.cliente_nombre
       ORDER BY rc.lugar_entrega ASC, rc.cliente_nombre ASC`,
      [
        tipos.ENTREGA, prodIds.CAJONES,
        tipos.DEVOLUCION, prodIds.CAJONES,
        tipos.ENTREGA, prodIds.PALLETS,
        tipos.DEVOLUCION, prodIds.PALLETS,
        txId
      ]
    );

    const [firmaRows] = await pool.query(
      `SELECT
         Id_remito_firmado,
         Id_etapa,
         Lugar_de_Entrega,
         Cliente,
         Fecha_hora,
         Latitud,
         Longitud,
         Firmado_cliente,
         Firmado_distribuidor,
         Id_transaccion_remito,
         Nro_remito,
         usuario_email
       FROM \`${tables.REMITOS_FIRMADOS}\`
       WHERE Transaccionid = ?
       ORDER BY Fecha_hora DESC, Id_remito_firmado DESC`,
      [txId]
    );

    return res.json({
      ok: true,
      hoja_ruta: hrRows[0],
      novedades: novedades || [],
      retornables: (retRows || []).map((c) => {
        const ce = Number(c.cajones_entregados || 0);
        const cd = Number(c.cajones_devueltos || 0);
        const pe = Number(c.pallets_entregados || 0);
        const pd = Number(c.pallets_devueltos || 0);
        return {
          ...c,
          cajones_entregados: ce,
          cajones_devueltos: cd,
          diferencia_cajones: cd - ce,
          pallets_entregados: pe,
          pallets_devueltos: pd,
          diferencia_pallets: pd - pe
        };
      }),
      firmas: (firmaRows || []).map((f) => ({
        ...f,
        Firmado_cliente: Boolean(f.Firmado_cliente),
        Firmado_distribuidor: Boolean(f.Firmado_distribuidor),
        imagen_preview_url: signFirmaImagenUrl(Number(f.Id_remito_firmado))
      }))
    });
  } catch (error) {
    console.error(`[AdminController.getHojaRutaDetalleAdmin] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al consultar el detalle de la hoja de ruta.',
      details: error.message
    });
  }
}

/**
 * Listado global de Novedades (v2_HOJA_RUTA_NOVEDADES) con paginación y filtros.
 */
async function getNovedadesAdmin(req, res) {
  try {
    const tables = getV2Tables();
    const q = (req.query.q || '').trim();
    const tipo = (req.query.tipo || '').trim().toUpperCase();
    const { page, pageSize, offset } = parsePagination(req.query);

    const where = ['1=1'];
    const params = [];
    if (q) {
      where.push('(hr.Numerocomprobante LIKE ? OR o.Nombre LIKE ? OR p.Nombre LIKE ? OR n.Lugar_de_Entrega LIKE ? OR n.Numeroremito LIKE ?)');
      const pat = `%${q}%`;
      params.push(pat, pat, pat, pat, pat);
    }
    if (tipo && ['ENTREGA', 'DEVOLUCION', 'ENTREGA_ACTUAL', 'DEVOLUCION_ANTERIOR'].includes(tipo)) {
      where.push('n.Tipo = ?');
      params.push(tipo);
    }

    const fromJoin = `
      FROM \`${tables.HOJA_RUTA_NOVEDADES}\` n
      LEFT JOIN HOJA_DE_RUTA hr ON hr.Transaccionid = n.Transaccionid
      LEFT JOIN ORGANIZACION o ON o.Organizacionid = n.Id_cliente
      LEFT JOIN PRODUCTO p ON p.Productoid = n.Productoid
      LEFT JOIN \`${tables.MOTIVOS_NOVEDADES}\` vm ON vm.codigo = n.codigo_motivo_dif
      LEFT JOIN MOTIVO_DIFERENCIA md ON CAST(TRIM(md.Codigo) AS UNSIGNED) = n.codigo_motivo_dif
      WHERE ${where.join(' AND ')}
    `;

    const [[countRow]] = await pool.query(`SELECT COUNT(*) AS total ${fromJoin}`, params);
    const [rows] = await pool.query(
      `SELECT
         n.NovedadId,
         n.Transaccionid,
         hr.Numerocomprobante AS Hoja_de_ruta,
         n.Id_etapa,
         n.Lugar_de_Entrega,
         o.Nombre AS Cliente,
         p.Codigo AS ProductoCodigo,
         p.Nombre AS Producto,
         n.Cantidad,
         n.codigo_motivo_dif,
         COALESCE(vm.descripcion, TRIM(md.Descripcion)) AS Motivo,
         n.Tipo,
         n.Numeroremito,
         n.Operacionitemid_remito,
         n.usuario_email,
         n.created_at
       ${fromJoin}
       ORDER BY n.NovedadId DESC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    return res.json({
      ok: true,
      novedades: rows || [],
      pagination: buildPagination(page, pageSize, countRow?.total || 0)
    });
  } catch (error) {
    console.error(`[AdminController.getNovedadesAdmin] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al consultar novedades.',
      details: error.message
    });
  }
}

/**
 * Listar y editar clasificación de motivos en v2_MOTIVOS_NOVEDADES.
 */
async function getMotivosNovedadesAdmin(req, res) {
  try {
    const tables = getV2Tables();
    const [rows] = await pool.query(
      `SELECT
         vm.codigo,
         vm.descripcion,
         vm.tipo_novedad,
         NULLIF(TRIM(md.TipoNovedad), '') AS tipo_novedad_erp,
         vm.activo,
         vm.updated_at
       FROM \`${tables.MOTIVOS_NOVEDADES}\` vm
       LEFT JOIN MOTIVO_DIFERENCIA md ON CAST(TRIM(md.Codigo) AS UNSIGNED) = vm.codigo
       ORDER BY vm.codigo ASC`
    );

    return res.json({
      ok: true,
      motivos: rows || []
    });
  } catch (error) {
    console.error(`[AdminController.getMotivosNovedadesAdmin] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al consultar el catálogo de motivos.',
      details: error.message
    });
  }
}

async function updateMotivoNovedadAdmin(req, res) {
  try {
    const tables = getV2Tables();
    const codigo = Number(req.params.codigo);
    const tipoNovedad = String(req.body?.tipo_novedad || '').trim();
    const activo = req.body?.activo !== undefined ? (req.body.activo ? 1 : 0) : null;

    if (!Number.isInteger(codigo) || codigo <= 0) {
      return res.status(400).json({ ok: false, error: 'Código de motivo inválido.' });
    }
    if (!VALID_TIPO_NOVEDAD.includes(tipoNovedad)) {
      return res.status(400).json({
        ok: false,
        error: `tipo_novedad inválido. Permitidos: ${VALID_TIPO_NOVEDAD.join(', ')}.`
      });
    }

    const updated = await withAuditConnection(req.user, async (conn) => {
      const [existing] = await conn.query(
        `SELECT codigo, activo FROM \`${tables.MOTIVOS_NOVEDADES}\` WHERE codigo = ? LIMIT 1`,
        [codigo]
      );
      if (!existing || existing.length === 0) return null;

      await conn.query(
        `UPDATE \`${tables.MOTIVOS_NOVEDADES}\`
         SET tipo_novedad = ?, activo = COALESCE(?, activo)
         WHERE codigo = ?`,
        [tipoNovedad, activo, codigo]
      );

      const [rows] = await conn.query(
        `SELECT codigo, descripcion, tipo_novedad, activo, updated_at
         FROM \`${tables.MOTIVOS_NOVEDADES}\`
         WHERE codigo = ? LIMIT 1`,
        [codigo]
      );
      return rows[0];
    });

    if (!updated) {
      return res.status(404).json({ ok: false, error: 'Motivo no encontrado.' });
    }

    return res.json({
      ok: true,
      message: 'Clasificación de motivo actualizada correctamente.',
      motivo: updated
    });
  } catch (error) {
    console.error(`[AdminController.updateMotivoNovedadAdmin] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al actualizar el motivo.',
      details: error.message
    });
  }
}

/**
 * Listado global de Retornables (Cajones y Pallets) desde v2_REMITO_CAJONES / v2_REMITO_CAJONES_ITEMS.
 */
async function getRetornablesAdmin(req, res) {
  try {
    const tables = getV2Tables();
    const prodIds = getRetornableProductIds();
    const tipos = getCajonesTipos();
    const q = (req.query.q || '').trim();
    const soloDiferencias = req.query.solo_con_diferencia === 'true';
    const { page, pageSize, offset } = parsePagination(req.query);

    const whereClauses = ['1=1'];
    const params = [];

    if (q) {
      whereClauses.push('(hr.Numerocomprobante LIKE ? OR rc.cliente_nombre LIKE ? OR rc.lugar_entrega LIKE ? OR rc.usuario_email LIKE ?)');
      const pat = `%${q}%`;
      params.push(pat, pat, pat, pat);
    }

    const baseGroupedSql = `
      SELECT
        rc.transaccion_id AS Transaccionid,
        hr.Numerocomprobante AS Hoja_de_ruta,
        MAX(rc.fecha) AS Fecha,
        rc.id_etapa AS Id_etapa,
        rc.lugar_entrega AS Lugar_de_Entrega,
        rc.id_cliente AS Id_cliente,
        rc.cliente_nombre AS Cliente,
        MAX(CASE WHEN rc.tipo = ? AND rci.Productoid = ? THEN COALESCE(rci.cantidad_check_chofer, 0) ELSE 0 END) AS cajones_entregados,
        MAX(CASE WHEN rc.tipo = ? AND rci.Productoid = ? THEN COALESCE(rci.cantidad_check_chofer, 0) ELSE 0 END) AS cajones_devueltos,
        MAX(CASE WHEN rc.tipo = ? AND rci.Productoid = ? THEN COALESCE(rci.cantidad_check_chofer, 0) ELSE 0 END) AS pallets_entregados,
        MAX(CASE WHEN rc.tipo = ? AND rci.Productoid = ? THEN COALESCE(rci.cantidad_check_chofer, 0) ELSE 0 END) AS pallets_devueltos
      FROM \`${tables.REMITO_CAJONES}\` rc
      LEFT JOIN \`${tables.REMITO_CAJONES_ITEMS}\` rci ON rci.id_remito_cajones = rc.id_remito_cajones
      LEFT JOIN HOJA_DE_RUTA hr ON hr.Transaccionid = rc.transaccion_id
      WHERE ${whereClauses.join(' AND ')}
      GROUP BY rc.transaccion_id, hr.Numerocomprobante, rc.id_etapa, rc.lugar_entrega, rc.id_cliente, rc.cliente_nombre
      ${soloDiferencias ? 'HAVING ((cajones_entregados - cajones_devueltos) <> 0 OR (pallets_entregados - pallets_devueltos) <> 0)' : ''}
    `;

    const queryParams = [
      tipos.ENTREGA, prodIds.CAJONES,
      tipos.DEVOLUCION, prodIds.CAJONES,
      tipos.ENTREGA, prodIds.PALLETS,
      tipos.DEVOLUCION, prodIds.PALLETS,
      ...params
    ];

    const [[countRow]] = await pool.query(`SELECT COUNT(*) AS total FROM (${baseGroupedSql}) AS sub_ret`, queryParams);
    const [rows] = await pool.query(
      `${baseGroupedSql} ORDER BY Fecha DESC, Transaccionid DESC, Cliente ASC LIMIT ? OFFSET ?`,
      [...queryParams, pageSize, offset]
    );

    const mapped = (rows || []).map((r) => {
      const ce = Number(r.cajones_entregados || 0);
      const cd = Number(r.cajones_devueltos || 0);
      const pe = Number(r.pallets_entregados || 0);
      const pd = Number(r.pallets_devueltos || 0);
      return {
        ...r,
        cajones_entregados: ce,
        cajones_devueltos: cd,
        diferencia_cajones: cd - ce,
        diferencia: cd - ce,
        pallets_entregados: pe,
        pallets_devueltos: pd,
        diferencia_pallets: pd - pe
      };
    });

    return res.json({
      ok: true,
      retornables: mapped,
      cajones: mapped,
      pagination: buildPagination(page, pageSize, countRow?.total || 0)
    });
  } catch (error) {
    console.error(`[AdminController.getRetornablesAdmin] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al consultar seguimiento de retornables.',
      details: error.message
    });
  }
}

/**
 * Gestión de Usuarios (APP_USUARIOS) con RBAC y paginación server-side.
 */
async function getUsuarios(req, res) {
  try {
    const isSysAdmin = req.user.rol === 'sysadmin';
    const q = (req.query.q || '').trim();
    const { page, pageSize, offset } = parsePagination(req.query);

    const whereClauses = [isSysAdmin ? '1=1' : "u.rol = 'chofer'"];
    const params = [];

    if (q) {
      whereClauses.push('(u.nombre LIKE ? OR u.email LIKE ? OR org.Nombre LIKE ?)');
      const pat = `%${q}%`;
      params.push(pat, pat, pat);
    }

    const fromJoin = `
      FROM APP_USUARIOS u
      LEFT JOIN ORGANIZACION org ON org.Organizacionid = u.organizacion_id
      WHERE ${whereClauses.join(' AND ')}
    `;

    const [[countRow]] = await pool.query(`SELECT COUNT(*) AS total ${fromJoin}`, params);

    const [users] = await pool.query(
      `SELECT
         u.id,
         u.email,
         u.nombre,
         u.rol,
         u.organizacion_id,
         u.codigo_chofer,
         u.activo,
         u.created_by,
         u.created_at,
         u.updated_at,
         org.Nombre AS organizacion_nombre,
         org.Codigo AS organizacion_codigo
       ${fromJoin}
       ORDER BY FIELD(u.rol, 'sysadmin', 'logistica', 'cajones', 'chofer'), u.nombre ASC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    return res.json({
      ok: true,
      usuarios: users || [],
      pagination: buildPagination(page, pageSize, countRow?.total || 0)
    });
  } catch (error) {
    console.error(`[AdminController.getUsuarios] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al obtener usuarios.',
      details: error.message
    });
  }
}

async function getOrganizaciones(req, res) {
  try {
    const q = (req.query.q || '').trim();
    const params = [];
    let where = '1=1';
    if (q) {
      where = '(org.Nombre LIKE ? OR org.Codigo LIKE ? OR CAST(org.Organizacionid AS CHAR) = ?)';
      const pat = `%${q}%`;
      params.push(pat, pat, q);
    }

    const tables = getV2Tables();
    const [rows] = await pool.query(
      `SELECT
         org.Organizacionid,
         org.Codigo,
         org.Nombre,
         org.EMail,
         oe.email AS email_override,
         COALESCE(NULLIF(TRIM(oe.email), ''), NULLIF(TRIM(org.EMail), '')) AS email_resuelto,
         EXISTS(SELECT 1 FROM HOJA_DE_RUTA h WHERE h.Organizacionid_chofer = org.Organizacionid) AS es_chofer_hr,
         EXISTS(SELECT 1 FROM HOJA_DE_RUTA h WHERE h.Organizacionid_transportista = org.Organizacionid) AS es_transportista_hr
       FROM ORGANIZACION org
       LEFT JOIN \`${tables.ORGANIZACION_EMAILS}\` oe ON oe.Organizacionid = org.Organizacionid
       WHERE ${where}
       ORDER BY es_chofer_hr DESC, es_transportista_hr DESC, org.Nombre ASC
       LIMIT 60`,
      params
    );

    return res.json({
      ok: true,
      organizaciones: rows || []
    });
  } catch (error) {
    console.error(`[AdminController.getOrganizaciones] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al consultar organizaciones del ERP.',
      details: error.message
    });
  }
}

async function createUsuario(req, res) {
  try {
    const rawEmail = String(req.body?.email || '').trim().toLowerCase();
    const nombre = String(req.body?.nombre || '').trim();
    const rol = String(req.body?.rol || 'chofer').trim();
    const organizacionId = req.body?.organizacion_id ? Number(req.body.organizacion_id) : null;
    const codigoChofer = req.body?.codigo_chofer ? String(req.body.codigo_chofer).trim() : null;
    const activo = req.body?.activo === 0 || req.body?.activo === false ? 0 : 1;

    if (!EMAIL_REGEX.test(rawEmail)) {
      return res.status(400).json({ ok: false, error: 'Debe ingresar un correo corporativo válido.' });
    }
    if (!nombre) {
      return res.status(400).json({ ok: false, error: 'Debe ingresar el nombre del usuario.' });
    }
    if (!VALID_ROLES.includes(rol)) {
      return res.status(400).json({ ok: false, error: 'Rol inválido. Valores permitidos: sysadmin, logistica, cajones, chofer.' });
    }

    if (req.user.rol === 'logistica' && rol !== 'chofer') {
      return res.status(403).json({
        ok: false,
        error: 'El rol Logística solo puede crear usuarios de tipo chofer.'
      });
    }

    const createdId = await withAuditConnection(req.user, async (conn) => {
      const [existing] = await conn.query('SELECT id FROM APP_USUARIOS WHERE LOWER(email) = ? LIMIT 1', [rawEmail]);
      if (existing && existing.length > 0) {
        const err = new Error(`Ya existe un usuario registrado con el email ${rawEmail}.`);
        err.status = 409;
        throw err;
      }

      let resolvedCodigo = codigoChofer;
      if (organizacionId && !resolvedCodigo) {
        const [orgRows] = await conn.query('SELECT Codigo FROM ORGANIZACION WHERE Organizacionid = ? LIMIT 1', [organizacionId]);
        if (orgRows?.[0]?.Codigo) {
          resolvedCodigo = String(orgRows[0].Codigo).trim();
        }
      }

      const [ins] = await conn.query(
        `INSERT INTO APP_USUARIOS (email, nombre, rol, organizacion_id, codigo_chofer, activo, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [rawEmail, nombre, rol, organizacionId, resolvedCodigo, activo, req.user.email]
      );
      return ins.insertId;
    });

    const [createdRows] = await pool.query('SELECT * FROM APP_USUARIOS WHERE id = ? LIMIT 1', [createdId]);

    return res.status(201).json({
      ok: true,
      message: 'Usuario creado correctamente.',
      usuario: createdRows[0]
    });
  } catch (error) {
    if (error.status === 409) {
      return res.status(409).json({ ok: false, error: error.message });
    }
    console.error(`[AdminController.createUsuario] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al crear el usuario.',
      details: error.message
    });
  }
}

async function updateUsuario(req, res) {
  try {
    const userId = Number(req.params.id);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ ok: false, error: 'ID de usuario inválido.' });
    }

    const [targetRows] = await pool.query('SELECT * FROM APP_USUARIOS WHERE id = ? LIMIT 1', [userId]);
    if (!targetRows || targetRows.length === 0) {
      return res.status(404).json({ ok: false, error: 'Usuario no encontrado.' });
    }
    const target = targetRows[0];

    const nombre = req.body?.nombre !== undefined ? String(req.body.nombre).trim() : target.nombre;
    const rol = req.body?.rol !== undefined ? String(req.body.rol).trim() : target.rol;
    const organizacionId = req.body?.organizacion_id !== undefined
      ? (req.body.organizacion_id ? Number(req.body.organizacion_id) : null)
      : target.organizacion_id;
    const codigoChofer = req.body?.codigo_chofer !== undefined
      ? (req.body.codigo_chofer ? String(req.body.codigo_chofer).trim() : null)
      : target.codigo_chofer;
    const activo = req.body?.activo !== undefined ? (req.body.activo ? 1 : 0) : target.activo;

    if (!VALID_ROLES.includes(rol)) {
      return res.status(400).json({ ok: false, error: 'Rol inválido.' });
    }

    if (req.user.rol === 'logistica' && (target.rol !== 'chofer' || rol !== 'chofer')) {
      return res.status(403).json({
        ok: false,
        error: 'El rol Logística solo puede editar usuarios de tipo chofer.'
      });
    }

    if (target.email.toLowerCase() === req.user.email.toLowerCase() && (activo === 0 || rol !== req.user.rol)) {
      return res.status(400).json({
        ok: false,
        error: 'No puedes desactivar ni cambiar tu propio rol mientras estás conectado.'
      });
    }

    await withAuditConnection(req.user, async (conn) => {
      let resolvedCodigo = codigoChofer;
      if (organizacionId && !resolvedCodigo) {
        const [orgRows] = await conn.query('SELECT Codigo FROM ORGANIZACION WHERE Organizacionid = ? LIMIT 1', [organizacionId]);
        if (orgRows?.[0]?.Codigo) {
          resolvedCodigo = String(orgRows[0].Codigo).trim();
        }
      }

      await conn.query(
        `UPDATE APP_USUARIOS
         SET nombre = ?, rol = ?, organizacion_id = ?, codigo_chofer = ?, activo = ?
         WHERE id = ?`,
        [nombre, rol, organizacionId, resolvedCodigo, activo, userId]
      );
    });

    const [updatedRows] = await pool.query('SELECT * FROM APP_USUARIOS WHERE id = ? LIMIT 1', [userId]);

    return res.json({
      ok: true,
      message: 'Usuario actualizado correctamente.',
      usuario: updatedRows[0]
    });
  } catch (error) {
    console.error(`[AdminController.updateUsuario] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al actualizar el usuario.',
      details: error.message
    });
  }
}

async function deleteUsuario(req, res) {
  try {
    const userId = Number(req.params.id);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ ok: false, error: 'ID de usuario inválido.' });
    }

    const [targetRows] = await pool.query('SELECT * FROM APP_USUARIOS WHERE id = ? LIMIT 1', [userId]);
    if (!targetRows || targetRows.length === 0) {
      return res.status(404).json({ ok: false, error: 'Usuario no encontrado.' });
    }
    const target = targetRows[0];

    if (target.email.toLowerCase() === req.user.email.toLowerCase()) {
      return res.status(400).json({ ok: false, error: 'No puedes eliminar tu propio usuario activo.' });
    }

    if (req.user.rol === 'logistica' && target.rol !== 'chofer') {
      return res.status(403).json({
        ok: false,
        error: 'El rol Logística solo puede dar de baja usuarios de tipo chofer.'
      });
    }

    await withAuditConnection(req.user, async (conn) => {
      if (req.user.rol === 'sysadmin') {
        await conn.query('DELETE FROM APP_USUARIOS WHERE id = ?', [userId]);
      } else {
        await conn.query('UPDATE APP_USUARIOS SET activo = 0 WHERE id = ?', [userId]);
      }
    });

    return res.json({
      ok: true,
      message: req.user.rol === 'sysadmin' ? 'Usuario eliminado correctamente.' : 'Chofer desactivado correctamente.'
    });
  } catch (error) {
    console.error(`[AdminController.deleteUsuario] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al eliminar usuario.',
      details: error.message
    });
  }
}

async function getAuditoria(req, res) {
  try {
    const tabla = (req.query.tabla || '').trim();
    const operacion = (req.query.operacion || '').trim();
    const usuario = (req.query.usuario || '').trim();
    const { page, pageSize, offset } = parsePagination(req.query);

    const whereClauses = ['1=1'];
    const params = [];

    if (tabla) {
      whereClauses.push('tabla_nombre = ?');
      params.push(tabla);
    }
    if (operacion && ['INSERT', 'UPDATE', 'DELETE'].includes(operacion)) {
      whereClauses.push('operacion = ?');
      params.push(operacion);
    }
    if (usuario) {
      whereClauses.push('(usuario_app LIKE ? OR usuario_db LIKE ?)');
      const pat = `%${usuario}%`;
      params.push(pat, pat);
    }

    const whereSql = whereClauses.join(' AND ');
    const [[countRow]] = await pool.query(`SELECT COUNT(*) AS total FROM AUDITORIA WHERE ${whereSql}`, params);

    const [logs] = await pool.query(
      `SELECT
         id_auditoria,
         tabla_nombre,
         operacion,
         registro_pk,
         usuario_app,
         usuario_rol,
         usuario_db,
         fecha_hora,
         datos_anteriores,
         datos_nuevos
       FROM AUDITORIA
       WHERE ${whereSql}
       ORDER BY id_auditoria DESC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    return res.json({
      ok: true,
      auditoria: logs || [],
      pagination: buildPagination(page, pageSize, countRow?.total || 0)
    });
  } catch (error) {
    console.error(`[AdminController.getAuditoria] Error: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error al consultar registros de auditoría.',
      details: error.message
    });
  }
}

/**
 * Módulo Sector Cajones: Listado de viajes pendientes de cierre / cerrados en planta.
 */
async function getRecepcionPlantaList(req, res) {
  try {
    const tables = getV2Tables();
    const tipos = getCajonesTipos();
    const q = (req.query.q || '').trim();
    const estadoFiltro = String(req.query.estado || 'PENDIENTE').trim().toUpperCase();
    const { page, pageSize, offset } = parsePagination(req.query);

    const where = ['1=1'];
    const params = [];
    if (q) {
      where.push('(v.Hoja_de_ruta LIKE ? OR v.Chofer LIKE ? OR tr.Nombre LIKE ? OR hr.Usr_viaje LIKE ?)');
      const pat = `%${q}%`;
      params.push(pat, pat, pat, pat);
    }
    if (estadoFiltro === 'PENDIENTE') {
      where.push("COALESCE(hrc.estado, 'PENDIENTE') <> 'CERRADA'");
    } else if (estadoFiltro === 'CERRADA') {
      where.push("hrc.estado = 'CERRADA'");
    }

    const baseSql = `
      SELECT
        v.Transaccionid,
        v.Hoja_de_ruta,
        v.Fecha,
        hr.Usr_viaje AS Viaje,
        COALESCE(NULLIF(TRIM(v.Chofer), ''), NULLIF(TRIM(tr.Nombre), ''), 'Sin Chofer Asignado') AS Chofer,
        COALESCE(NULLIF(TRIM(tr.Nombre), ''), 'Transporte No Informado') AS Transporte,
        COALESCE(hrc.estado, 'PENDIENTE') AS estado_cierre,
        hrc.fecha_cierre,
        hrc.usuario_cierre,
        COUNT(DISTINCT CASE WHEN ic.estado = 'CERRADO' THEN ic.id END) AS clientes_cerrados,
        COUNT(DISTINCT e.Organizacionidoperador) AS clientes_totales,
        COUNT(DISTINCT CASE WHEN nov.Tipo IN ('DEVOLUCION', 'DEVOLUCION_ANTERIOR') THEN nov.NovedadId END) AS total_devoluciones,
        COUNT(DISTINCT CASE WHEN rc.tipo = ? THEN rci.id_remito_cajones_item END) AS total_items_retornables
      FROM HOJAS_DE_RUTA_A_ENTREGAR v
      LEFT JOIN HOJA_DE_RUTA hr ON hr.Transaccionid = v.Transaccionid
      LEFT JOIN ORGANIZACION tr ON tr.Organizacionid = hr.Organizacionid_transportista
      LEFT JOIN \`${tables.HOJA_RUTA_CIERRE}\` hrc ON hrc.Transaccionid = v.Transaccionid
      LEFT JOIN HOJA_RUTA_ETAPA e ON e.Transaccionid_hoja_de_ruta = v.Transaccionid
      LEFT JOIN \`${tables.INFORMES_CLIENTE}\` ic ON ic.Transaccionid = v.Transaccionid
      LEFT JOIN \`${tables.HOJA_RUTA_NOVEDADES}\` nov ON nov.Transaccionid = v.Transaccionid
      LEFT JOIN \`${tables.REMITO_CAJONES}\` rc ON rc.transaccion_id = v.Transaccionid
      LEFT JOIN \`${tables.REMITO_CAJONES_ITEMS}\` rci ON rci.id_remito_cajones = rc.id_remito_cajones
      WHERE ${where.join(' AND ')}
      GROUP BY v.Transaccionid, v.Hoja_de_ruta, v.Fecha, hr.Usr_viaje, v.Chofer, tr.Nombre, hrc.estado, hrc.fecha_cierre, hrc.usuario_cierre
    `;

    const queryParams = [tipos.DEVOLUCION, ...params];
    const [[countRow]] = await pool.query(`SELECT COUNT(*) AS total FROM (${baseSql}) AS sub_rp`, queryParams);
    const [rows] = await pool.query(
      `${baseSql} ORDER BY v.Fecha DESC, v.Transaccionid DESC LIMIT ? OFFSET ?`,
      [...queryParams, pageSize, offset]
    );

    return res.json({
      ok: true,
      viajes: rows || [],
      pagination: buildPagination(page, pageSize, countRow?.total || 0)
    });
  } catch (error) {
    console.error(`[AdminController.getRecepcionPlantaList] Error: ${error.message}`);
    return res.status(500).json({ ok: false, error: 'Error al listar viajes para recepción en planta.', details: error.message });
  }
}

/**
 * Detalle para corroborar devoluciones de productos y retornables en sector cajones.
 */
async function getRecepcionPlantaDetalle(req, res) {
  try {
    const tables = getV2Tables();
    const tipos = getCajonesTipos();
    const txId = Number(req.params.transaccionId);
    if (!Number.isInteger(txId) || txId <= 0) {
      return res.status(400).json({ ok: false, error: 'Transaccionid inválido.' });
    }

    const [hrRows] = await pool.query(
      `SELECT
         v.Transaccionid,
         v.Hoja_de_ruta,
         v.Fecha,
         hr.Usr_viaje AS Viaje,
         COALESCE(NULLIF(TRIM(v.Chofer), ''), NULLIF(TRIM(tr.Nombre), ''), 'Sin Chofer Asignado') AS Chofer,
         COALESCE(NULLIF(TRIM(tr.Nombre), ''), 'Transporte No Informado') AS Transporte,
         v.Patente_camion,
         v.Patente_acoplado,
         COALESCE(hrc.estado, 'PENDIENTE') AS estado_cierre,
         hrc.fecha_cierre,
         hrc.usuario_cierre,
         hrc.observaciones
       FROM HOJAS_DE_RUTA_A_ENTREGAR v
       LEFT JOIN HOJA_DE_RUTA hr ON hr.Transaccionid = v.Transaccionid
       LEFT JOIN ORGANIZACION tr ON tr.Organizacionid = hr.Organizacionid_transportista
       LEFT JOIN \`${tables.HOJA_RUTA_CIERRE}\` hrc ON hrc.Transaccionid = v.Transaccionid
       WHERE v.Transaccionid = ?
       LIMIT 1`,
      [txId]
    );
    if (!hrRows?.[0]) {
      return res.status(404).json({ ok: false, error: 'Hoja de ruta no encontrada.' });
    }

    const [devoluciones] = await pool.query(
      `SELECT
         n.NovedadId,
         n.Id_etapa,
         n.Id_cliente,
         o.Nombre AS Cliente,
         n.Lugar_de_Entrega,
         n.Productoid,
         p.Codigo AS ProductoCodigo,
         p.Nombre AS Producto,
         n.Cantidad AS cantidad_informada,
         DATE_FORMAT(n.fecha_vencimiento, '%Y-%m-%d') AS fecha_vencimiento_informada,
         COALESCE(vm.descripcion, TRIM(md.Descripcion)) AS Motivo,
         COALESCE(rpd.cantidad_recibida, n.Cantidad) AS cantidad_recibida,
         COALESCE(DATE_FORMAT(rpd.fecha_vencimiento_recibida, '%Y-%m-%d'), DATE_FORMAT(n.fecha_vencimiento, '%Y-%m-%d')) AS fecha_vencimiento_recibida,
         rpd.observaciones
       FROM \`${tables.HOJA_RUTA_NOVEDADES}\` n
       LEFT JOIN ORGANIZACION o ON o.Organizacionid = n.Id_cliente
       LEFT JOIN PRODUCTO p ON p.Productoid = n.Productoid
       LEFT JOIN \`${tables.MOTIVOS_NOVEDADES}\` vm ON vm.codigo = n.codigo_motivo_dif
       LEFT JOIN MOTIVO_DIFERENCIA md ON CAST(TRIM(md.Codigo) AS UNSIGNED) = n.codigo_motivo_dif
       LEFT JOIN \`${tables.RECEPCION_PLANTA_DEVOLUCIONES}\` rpd
         ON rpd.Transaccionid = n.Transaccionid AND rpd.NovedadId = n.NovedadId
       WHERE n.Transaccionid = ?
         AND n.Tipo IN ('DEVOLUCION', 'DEVOLUCION_ANTERIOR')
       ORDER BY o.Nombre ASC, p.Nombre ASC`,
      [txId]
    );

    const [retornables] = await pool.query(
      `SELECT
         rci.id_remito_cajones_item,
         rc.id_remito_cajones,
         rc.id_etapa,
         rc.lugar_entrega AS Lugar_de_Entrega,
         rc.cliente_nombre AS Cliente,
         rci.Productoid,
         p.Nombre AS Producto,
         rci.cantidad_check_chofer AS cantidad_informada,
         COALESCE(rci.cantidad_check_sector_cajones, rci.cantidad_check_chofer) AS cantidad_recibida
       FROM \`${tables.REMITO_CAJONES}\` rc
       INNER JOIN \`${tables.REMITO_CAJONES_ITEMS}\` rci ON rci.id_remito_cajones = rc.id_remito_cajones
       LEFT JOIN PRODUCTO p ON p.Productoid = rci.Productoid
       WHERE rc.transaccion_id = ?
         AND rc.tipo = ?
       ORDER BY rc.cliente_nombre ASC, p.Nombre ASC`,
      [txId, tipos.DEVOLUCION]
    );

    return res.json({
      ok: true,
      hoja_ruta: hrRows[0],
      devoluciones: devoluciones || [],
      retornables: retornables || []
    });
  } catch (error) {
    console.error(`[AdminController.getRecepcionPlantaDetalle] Error: ${error.message}`);
    return res.status(500).json({ ok: false, error: 'Error al cargar el detalle de recepción en planta.', details: error.message });
  }
}

/**
 * Guardar control de recepción en planta (productos devueltos + cajones/pallets)
 * y opcionalmente cerrar definitivamente la Hoja de Ruta.
 */
async function saveRecepcionPlanta(req, res) {
  try {
    const tables = getV2Tables();
    const txId = Number(req.params.transaccionId);
    if (!Number.isInteger(txId) || txId <= 0) {
      return res.status(400).json({ ok: false, error: 'Transaccionid inválido.' });
    }

    const devoluciones = Array.isArray(req.body?.devoluciones) ? req.body.devoluciones : [];
    const retornables = Array.isArray(req.body?.retornables) ? req.body.retornables : [];
    const observaciones = req.body?.observaciones ? String(req.body.observaciones).trim().slice(0, 2000) : null;
    const cerrar = Boolean(req.body?.cerrar_hoja_ruta);

    await withAuditConnection(req.user, async (conn) => {
      await conn.beginTransaction();
      try {
        for (const rt of retornables) {
          const itemId = Number(rt.id_remito_cajones_item);
          const cantRec = Math.max(0, parseInt(rt.cantidad_recibida ?? 0, 10) || 0);
          if (Number.isInteger(itemId) && itemId > 0) {
            await conn.query(
              `UPDATE \`${tables.REMITO_CAJONES_ITEMS}\`
               SET cantidad_check_sector_cajones = ?
               WHERE id_remito_cajones_item = ?`,
              [cantRec, itemId]
            );
          }
        }

        for (const dv of devoluciones) {
          const prodId = Number(dv.Productoid);
          if (!Number.isInteger(prodId) || prodId <= 0) continue;
          const novId = dv.NovedadId ? Number(dv.NovedadId) : null;
          const cantInf = parseInt(dv.cantidad_informada ?? 0, 10) || 0;
          const cantRec = Math.max(0, parseInt(dv.cantidad_recibida ?? 0, 10) || 0);
          const vInf = dv.fecha_vencimiento_informada ? String(dv.fecha_vencimiento_informada).slice(0, 10) : null;
          const vRec = dv.fecha_vencimiento_recibida ? String(dv.fecha_vencimiento_recibida).slice(0, 10) : null;
          const obs = dv.observaciones ? String(dv.observaciones).trim().slice(0, 500) : null;

          await conn.query(
            `INSERT INTO \`${tables.RECEPCION_PLANTA_DEVOLUCIONES}\`
               (Transaccionid, NovedadId, Id_etapa, Id_cliente, Productoid,
                cantidad_informada, cantidad_recibida, fecha_vencimiento_informada, fecha_vencimiento_recibida,
                observaciones, usuario_email)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               cantidad_recibida = VALUES(cantidad_recibida),
               fecha_vencimiento_recibida = VALUES(fecha_vencimiento_recibida),
               observaciones = VALUES(observaciones),
               usuario_email = VALUES(usuario_email)`,
            [
              txId,
              novId,
              dv.Id_etapa || null,
              dv.Id_cliente ? Number(dv.Id_cliente) : null,
              prodId,
              cantInf,
              cantRec,
              vInf,
              vRec,
              obs,
              req.user?.email || null
            ]
          );
        }

        if (cerrar) {
          await conn.query(
            `INSERT INTO \`${tables.HOJA_RUTA_CIERRE}\`
               (Transaccionid, estado, fecha_cierre, usuario_cierre, observaciones)
             VALUES (?, 'CERRADA', NOW(), ?, ?)
             ON DUPLICATE KEY UPDATE
               estado = 'CERRADA',
               fecha_cierre = NOW(),
               usuario_cierre = VALUES(usuario_cierre),
               observaciones = VALUES(observaciones)`,
            [txId, req.user?.email || null, observaciones]
          );
        } else if (observaciones !== null) {
          await conn.query(
            `INSERT INTO \`${tables.HOJA_RUTA_CIERRE}\`
               (Transaccionid, estado, observaciones)
             VALUES (?, 'PENDIENTE', ?)
             ON DUPLICATE KEY UPDATE observaciones = VALUES(observaciones)`,
            [txId, observaciones]
          );
        }

        await conn.commit();
      } catch (txErr) {
        await conn.rollback();
        throw txErr;
      }
    });

    return res.json({
      ok: true,
      message: cerrar
        ? 'Hoja de ruta verificada y cerrada definitivamente en planta.'
        : 'Control de recepción guardado correctamente.'
    });
  } catch (error) {
    console.error(`[AdminController.saveRecepcionPlanta] Error: ${error.message}`);
    return res.status(500).json({ ok: false, error: 'Error al guardar la recepción en planta.', details: error.message });
  }
}

/**
 * Configuración global editable (ej. INFORME_EMAIL_BCC).
 */
async function getConfiguracionAdmin(req, res) {
  try {
    const tables = getV2Tables();
    const [rows] = await pool.query(
      `SELECT clave, valor, descripcion, updated_by, updated_at
       FROM \`${tables.CONFIGURACION}\`
       ORDER BY clave ASC`
    );
    return res.json({ ok: true, configuracion: rows || [] });
  } catch (error) {
    console.error(`[AdminController.getConfiguracionAdmin] Error: ${error.message}`);
    return res.status(500).json({ ok: false, error: 'Error al consultar la configuración.', details: error.message });
  }
}

async function updateConfiguracionAdmin(req, res) {
  try {
    const tables = getV2Tables();
    const clave = String(req.params.clave || '').trim().toUpperCase();
    const valor = String(req.body?.valor ?? '').trim();
    if (!clave || !/^[A-Z0-9_]{3,80}$/.test(clave)) {
      return res.status(400).json({ ok: false, error: 'Clave de configuración inválida.' });
    }

    await withAuditConnection(req.user, async (conn) => {
      await conn.query(
        `INSERT INTO \`${tables.CONFIGURACION}\` (clave, valor, updated_by)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE valor = VALUES(valor), updated_by = VALUES(updated_by)`,
        [clave, valor, req.user?.email || null]
      );
    });

    return res.json({ ok: true, message: `Configuración ${clave} actualizada.`, clave, valor });
  } catch (error) {
    console.error(`[AdminController.updateConfiguracionAdmin] Error: ${error.message}`);
    return res.status(500).json({ ok: false, error: 'Error al actualizar configuración.', details: error.message });
  }
}

async function updateOrganizacionEmailAdmin(req, res) {
  try {
    const tables = getV2Tables();
    const orgId = Number(req.params.organizacionId);
    const rawEmail = String(req.body?.email || '').trim();
    if (!Number.isInteger(orgId) || orgId <= 0) {
      return res.status(400).json({ ok: false, error: 'Organizacionid inválido.' });
    }
    if (rawEmail) {
      const parts = rawEmail.split(/[;,]/).map((s) => s.trim()).filter(Boolean);
      const invalid = parts.find((p) => !EMAIL_REGEX.test(p));
      if (invalid) {
        return res.status(400).json({ ok: false, error: `Correo inválido: "${invalid}".` });
      }
    }

    await withAuditConnection(req.user, async (conn) => {
      if (!rawEmail) {
        await conn.query(`DELETE FROM \`${tables.ORGANIZACION_EMAILS}\` WHERE Organizacionid = ?`, [orgId]);
      } else {
        await conn.query(
          `INSERT INTO \`${tables.ORGANIZACION_EMAILS}\` (Organizacionid, email, updated_by)
           VALUES (?, ?, ?)
           ON DUPLICATE KEY UPDATE email = VALUES(email), updated_by = VALUES(updated_by)`,
          [orgId, rawEmail, req.user?.email || null]
        );
      }
    });

    return res.json({
      ok: true,
      message: rawEmail ? 'Correo de notificación actualizado.' : 'Correo personalizado eliminado.',
      Organizacionid: orgId,
      email: rawEmail
    });
  } catch (error) {
    console.error(`[AdminController.updateOrganizacionEmailAdmin] Error: ${error.message}`);
    return res.status(500).json({ ok: false, error: 'Error al guardar correo de la organización.', details: error.message });
  }
}

module.exports = {
  getDashboard,
  getHojasRutaAdmin,
  getHojaRutaDetalleAdmin,
  getNovedadesAdmin,
  getDevolucionesAdmin: getNovedadesAdmin,
  getMotivosNovedadesAdmin,
  updateMotivoNovedadAdmin,
  getRetornablesAdmin,
  getCajonesAdmin: getRetornablesAdmin,
  getUsuarios,
  getOrganizaciones,
  createUsuario,
  updateUsuario,
  deleteUsuario,
  getAuditoria,
  getRecepcionPlantaList,
  getRecepcionPlantaDetalle,
  saveRecepcionPlanta,
  getConfiguracionAdmin,
  updateConfiguracionAdmin,
  updateOrganizacionEmailAdmin
};
