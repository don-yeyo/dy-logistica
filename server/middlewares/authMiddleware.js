const { pool } = require('../config/db');
const { createEntraAuthMiddleware, requireRole } = require('@don-yeyo/security-kit');

/**
 * Resuelve el usuario autenticado exclusivamente en Gestion_Logistica.APP_USUARIOS
 * (y opcionalmente en ORGANIZACION si existe un registro con ese EMail).
 */
async function resolveUserByEmail(cleanEmail) {
  let user = null;

  try {
    const [rows] = await pool.query(
      `SELECT
         u.id,
         u.email,
         u.nombre,
         u.rol,
         u.organizacion_id,
         u.codigo_chofer,
         u.activo,
         org.Nombre AS organizacion_nombre,
         org.Codigo AS organizacion_codigo
       FROM APP_USUARIOS u
       LEFT JOIN ORGANIZACION org ON org.Organizacionid = u.organizacion_id
       WHERE LOWER(u.email) = ?
       LIMIT 1`,
      [cleanEmail]
    );

    if (rows && rows.length > 0) {
      user = rows[0];
    }
  } catch (dbErr) {
    console.warn(`[AuthMiddleware] Error al consultar APP_USUARIOS: ${dbErr.message}`);
  }

  // Respaldo: si el email existe en ORGANIZACION.EMail pero aún no fue dado de alta en APP_USUARIOS
  if (!user) {
    try {
      const [orgRows] = await pool.query(
        `SELECT Organizacionid, Codigo, Nombre, EMail, Activo
         FROM ORGANIZACION
         WHERE LOWER(EMail) = ?
         LIMIT 1`,
        [cleanEmail]
      );
      if (orgRows && orgRows.length > 0) {
        const org = orgRows[0];
        const isActive =
          org.Activo === null ||
          org.Activo === undefined ||
          org.Activo === 1 ||
          String(org.Activo) === '1';
        user = {
          id: org.Organizacionid,
          email: org.EMail || cleanEmail,
          nombre: org.Nombre || cleanEmail.split('@')[0],
          rol: 'chofer',
          organizacion_id: org.Organizacionid,
          codigo_chofer: org.Codigo || String(org.Organizacionid),
          organizacion_nombre: org.Nombre,
          organizacion_codigo: org.Codigo,
          activo: isActive ? 1 : 0
        };
      }
    } catch (orgErr) {
      console.warn(`[AuthMiddleware] Error al consultar ORGANIZACION: ${orgErr.message}`);
    }
  }

  return user;
}

function buildAuthError(message, statusCode = 403) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function isDevMockAllowed() {
  return (
    process.env.NODE_ENV === 'test' ||
    (process.env.NODE_ENV !== 'production' && process.env.ALLOW_DEV_MOCK_AUTH === 'true')
  );
}

/**
 * Resuelve identidad real verificada por Microsoft Entra ID y aplica simulación
 * controlada en servidor únicamente cuando el usuario real es sysadmin y
 * ALLOW_SYSADMIN_IMPERSONATION === 'true'.
 */
async function resolveEntraOrImpersonatedUser(identity, req) {
  const cleanEmail = String(identity.email || '').toLowerCase().trim();
  const realUser = await resolveUserByEmail(cleanEmail);

  if (!realUser) {
    throw buildAuthError(
      `El correo corporativo [${cleanEmail}] no se encuentra habilitado en el sistema. Solicite el alta a SysAdmin o Logística.`,
      403
    );
  }

  if (!realUser.activo) {
    throw buildAuthError(
      `El usuario asociado a [${cleanEmail}] se encuentra desactivado.`,
      403
    );
  }

  const rawImpHeader = req?.headers?.['x-impersonate-email'];
  const impEmail = rawImpHeader ? String(rawImpHeader).toLowerCase().trim() : '';

  if (
    impEmail &&
    impEmail !== cleanEmail &&
    realUser.rol === 'sysadmin' &&
    process.env.ALLOW_SYSADMIN_IMPERSONATION === 'true'
  ) {
    const targetUser = await resolveUserByEmail(impEmail);
    if (!targetUser || !targetUser.activo) {
      throw buildAuthError(
        `El usuario a simular [${impEmail}] no existe o se encuentra desactivado.`,
        403
      );
    }
    req.realUser = realUser;
    return targetUser;
  }

  req.realUser = realUser;
  return realUser;
}

function createMiddleware() {
  const allowedDomainEnv = process.env.ALLOWED_EMAIL_DOMAIN;
  const allowedDomain =
    allowedDomainEnv !== undefined ? (String(allowedDomainEnv).trim() || null) : 'donyeyo.com.ar';

  return createEntraAuthMiddleware({
    tenantId: process.env.AZURE_AD_TENANT_ID || process.env.AZURE_TENANT_ID,
    clientIds: process.env.AZURE_AD_CLIENT_ID || process.env.AZURE_CLIENT_ID,
    allowedDomain,
    resolveUser: resolveEntraOrImpersonatedUser
  });
}

/**
 * Middleware de autenticación corporativa Microsoft Entra ID (JWKS RS256).
 * En producción prohíbe completamente X-User-Email y ?mock_email=.
 * Solo en desarrollo/test (ALLOW_DEV_MOCK_AUTH=true) permite resolución local
 * por x-user-email cuando no se envía token Bearer.
 */
async function authMiddleware(req, res, next) {
  try {
    const authHeader = (req.headers && (req.headers.authorization || req.headers.Authorization)) || '';
    const hasBearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ');

    if (hasBearer) {
      const token = authHeader.slice(7).trim();
      if (!(isDevMockAllowed() && token === 'DEV_LOCAL_TOKEN')) {
        const entraMw = createMiddleware();
        return entraMw(req, res, next);
      }
    }

    if (isDevMockAllowed()) {
      const userEmail = req.headers?.['x-user-email'];
      if (!userEmail) {
        return res.status(401).json({
          ok: false,
          error: 'No se ha provisto identificación de usuario (Bearer token o x-user-email en dev).'
        });
      }

      const cleanEmail = String(userEmail).toLowerCase().trim();
      const realUser = await resolveUserByEmail(cleanEmail);

      if (!realUser) {
        return res.status(403).json({
          ok: false,
          error: `El correo corporativo [${cleanEmail}] no se encuentra habilitado en el sistema. Solicite el alta a SysAdmin o Logística.`
        });
      }

      if (!realUser.activo) {
        return res.status(403).json({
          ok: false,
          error: `El usuario asociado a [${cleanEmail}] se encuentra desactivado.`
        });
      }

      const rawImpHeader = req.headers?.['x-impersonate-email'];
      const impEmail = rawImpHeader ? String(rawImpHeader).toLowerCase().trim() : '';

      if (
        impEmail &&
        impEmail !== cleanEmail &&
        realUser.rol === 'sysadmin' &&
        process.env.ALLOW_SYSADMIN_IMPERSONATION !== 'false'
      ) {
        const targetUser = await resolveUserByEmail(impEmail);
        if (!targetUser || !targetUser.activo) {
          return res.status(403).json({
            ok: false,
            error: `El usuario a simular [${impEmail}] no existe o se encuentra desactivado.`
          });
        }
        req.realUser = realUser;
        req.user = targetUser;
        return next();
      }

      req.realUser = realUser;
      req.user = realUser;
      return next();
    }

    return res.status(401).json({
      ok: false,
      error: 'Sesión no autenticada. Se requiere token Bearer válido de Microsoft Entra ID.'
    });
  } catch (error) {
    console.error(`[AuthMiddleware] Error inesperado: ${error.message}`);
    return res.status(500).json({
      ok: false,
      error: 'Error interno de autenticación de usuario.'
    });
  }
}

/**
 * Guard RBAC para endpoints de administración/simulación: evalúa el usuario real
 * verificado por Entra ID cuando existe req.realUser (ej. sysadmin simulando otro rol).
 */
function requireRealRole(...allowedRoles) {
  return (req, res, next) => {
    const actor = req.realUser || req.user;
    if (!actor || !allowedRoles.includes(actor.rol)) {
      return res.status(403).json({
        ok: false,
        error: `Acceso denegado. Se requiere alguno de los siguientes roles: ${allowedRoles.join(', ')}.`
      });
    }
    return next();
  };
}

function apiKeyGuard(req, res, next) {
  const configuredSecret = process.env.API_SECRET_KEY;
  if (!configuredSecret) {
    return next();
  }

  const clientKey = req.headers['x-api-key'] || req.query.api_key;
  if (!clientKey || clientKey !== configuredSecret) {
    return res.status(403).json({
      ok: false,
      error: 'Acceso no autorizado. Clave de API inválida o faltante.'
    });
  }

  next();
}

module.exports = {
  authMiddleware,
  requireRole,
  requireRealRole,
  apiKeyGuard,
  resolveUserByEmail,
  resolveEntraOrImpersonatedUser
};
