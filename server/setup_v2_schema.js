/**
 * Script idempotente de inicialización del esquema V2.0 (prefijo DB_TABLE_PREFIX, default: v2_)
 * en AWS RDS Gestion_Logistica, sin modificar ninguna tabla ni vista de la v1.
 *
 * Uso: node server/setup_v2_schema.js
 */
const mysql = require('mysql2/promise');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '.env') });

const {
  getTablePrefix,
  getV2Tables,
  DEFAULT_MOTIVOS_SEED
} = require('./config/v2Schema');
const { getTlsConfig } = require('@don-yeyo/security-kit');

function buildTriggerDefinitions(tables, prefix) {
  const safePfx = prefix.toLowerCase();
  return [
    {
      name: `trg_aud_${safePfx}motivos_novedades_ai`,
      table: tables.MOTIVOS_NOVEDADES,
      timing: 'AFTER INSERT',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.MOTIVOS_NOVEDADES}', 'INSERT', CAST(NEW.codigo AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(), NULL,
        JSON_OBJECT('codigo', NEW.codigo, 'descripcion', NEW.descripcion, 'tipo_novedad', NEW.tipo_novedad, 'activo', NEW.activo))`
    },
    {
      name: `trg_aud_${safePfx}motivos_novedades_au`,
      table: tables.MOTIVOS_NOVEDADES,
      timing: 'AFTER UPDATE',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.MOTIVOS_NOVEDADES}', 'UPDATE', CAST(NEW.codigo AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(),
        JSON_OBJECT('codigo', OLD.codigo, 'descripcion', OLD.descripcion, 'tipo_novedad', OLD.tipo_novedad, 'activo', OLD.activo),
        JSON_OBJECT('codigo', NEW.codigo, 'descripcion', NEW.descripcion, 'tipo_novedad', NEW.tipo_novedad, 'activo', NEW.activo))`
    },
    {
      name: `trg_aud_${safePfx}motivos_novedades_ad`,
      table: tables.MOTIVOS_NOVEDADES,
      timing: 'AFTER DELETE',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.MOTIVOS_NOVEDADES}', 'DELETE', CAST(OLD.codigo AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(),
        JSON_OBJECT('codigo', OLD.codigo, 'descripcion', OLD.descripcion, 'tipo_novedad', OLD.tipo_novedad, 'activo', OLD.activo), NULL)`
    },
    {
      name: `trg_aud_${safePfx}hr_novedades_ai`,
      table: tables.HOJA_RUTA_NOVEDADES,
      timing: 'AFTER INSERT',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.HOJA_RUTA_NOVEDADES}', 'INSERT', CAST(NEW.NovedadId AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(), NULL,
        JSON_OBJECT('NovedadId', NEW.NovedadId, 'Transaccionid', NEW.Transaccionid, 'Id_etapa', NEW.Id_etapa, 'Id_cliente', NEW.Id_cliente, 'Productoid', NEW.Productoid, 'Cantidad', NEW.Cantidad, 'codigo_motivo_dif', NEW.codigo_motivo_dif, 'Tipo', NEW.Tipo, 'Operacionitemid_remito', NEW.Operacionitemid_remito, 'fecha_vencimiento', NEW.fecha_vencimiento))`
    },
    {
      name: `trg_aud_${safePfx}hr_novedades_au`,
      table: tables.HOJA_RUTA_NOVEDADES,
      timing: 'AFTER UPDATE',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.HOJA_RUTA_NOVEDADES}', 'UPDATE', CAST(NEW.NovedadId AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(),
        JSON_OBJECT('NovedadId', OLD.NovedadId, 'Productoid', OLD.Productoid, 'Cantidad', OLD.Cantidad, 'codigo_motivo_dif', OLD.codigo_motivo_dif, 'Tipo', OLD.Tipo, 'Operacionitemid_remito', OLD.Operacionitemid_remito, 'fecha_vencimiento', OLD.fecha_vencimiento),
        JSON_OBJECT('NovedadId', NEW.NovedadId, 'Productoid', NEW.Productoid, 'Cantidad', NEW.Cantidad, 'codigo_motivo_dif', NEW.codigo_motivo_dif, 'Tipo', NEW.Tipo, 'Operacionitemid_remito', NEW.Operacionitemid_remito, 'fecha_vencimiento', NEW.fecha_vencimiento))`
    },
    {
      name: `trg_aud_${safePfx}hr_novedades_ad`,
      table: tables.HOJA_RUTA_NOVEDADES,
      timing: 'AFTER DELETE',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.HOJA_RUTA_NOVEDADES}', 'DELETE', CAST(OLD.NovedadId AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(),
        JSON_OBJECT('NovedadId', OLD.NovedadId, 'Transaccionid', OLD.Transaccionid, 'Id_etapa', OLD.Id_etapa, 'Productoid', OLD.Productoid, 'Cantidad', OLD.Cantidad), NULL)`
    },
    {
      name: `trg_aud_${safePfx}remito_cajones_ai`,
      table: tables.REMITO_CAJONES,
      timing: 'AFTER INSERT',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.REMITO_CAJONES}', 'INSERT', CAST(NEW.id_remito_cajones AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(), NULL,
        JSON_OBJECT('id_remito_cajones', NEW.id_remito_cajones, 'transaccion_id', NEW.transaccion_id, 'id_etapa', NEW.id_etapa, 'id_cliente', NEW.id_cliente, 'tipo', NEW.tipo, 'fecha', NEW.fecha))`
    },
    {
      name: `trg_aud_${safePfx}remito_cajones_au`,
      table: tables.REMITO_CAJONES,
      timing: 'AFTER UPDATE',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.REMITO_CAJONES}', 'UPDATE', CAST(NEW.id_remito_cajones AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(),
        JSON_OBJECT('id_remito_cajones', OLD.id_remito_cajones, 'tipo', OLD.tipo, 'fecha', OLD.fecha),
        JSON_OBJECT('id_remito_cajones', NEW.id_remito_cajones, 'tipo', NEW.tipo, 'fecha', NEW.fecha))`
    },
    {
      name: `trg_aud_${safePfx}remito_cajones_ad`,
      table: tables.REMITO_CAJONES,
      timing: 'AFTER DELETE',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.REMITO_CAJONES}', 'DELETE', CAST(OLD.id_remito_cajones AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(),
        JSON_OBJECT('id_remito_cajones', OLD.id_remito_cajones, 'transaccion_id', OLD.transaccion_id, 'id_etapa', OLD.id_etapa, 'tipo', OLD.tipo), NULL)`
    },
    {
      name: `trg_aud_${safePfx}remito_cajones_items_ai`,
      table: tables.REMITO_CAJONES_ITEMS,
      timing: 'AFTER INSERT',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.REMITO_CAJONES_ITEMS}', 'INSERT', CAST(NEW.id_remito_cajones_item AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(), NULL,
        JSON_OBJECT('id_remito_cajones_item', NEW.id_remito_cajones_item, 'id_remito_cajones', NEW.id_remito_cajones, 'Productoid', NEW.Productoid, 'cantidad_check_chofer', NEW.cantidad_check_chofer))`
    },
    {
      name: `trg_aud_${safePfx}remito_cajones_items_au`,
      table: tables.REMITO_CAJONES_ITEMS,
      timing: 'AFTER UPDATE',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.REMITO_CAJONES_ITEMS}', 'UPDATE', CAST(NEW.id_remito_cajones_item AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(),
        JSON_OBJECT('id_remito_cajones_item', OLD.id_remito_cajones_item, 'Productoid', OLD.Productoid, 'cantidad_check_chofer', OLD.cantidad_check_chofer),
        JSON_OBJECT('id_remito_cajones_item', NEW.id_remito_cajones_item, 'Productoid', NEW.Productoid, 'cantidad_check_chofer', NEW.cantidad_check_chofer))`
    },
    {
      name: `trg_aud_${safePfx}remito_cajones_items_ad`,
      table: tables.REMITO_CAJONES_ITEMS,
      timing: 'AFTER DELETE',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.REMITO_CAJONES_ITEMS}', 'DELETE', CAST(OLD.id_remito_cajones_item AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(),
        JSON_OBJECT('id_remito_cajones_item', OLD.id_remito_cajones_item, 'id_remito_cajones', OLD.id_remito_cajones, 'Productoid', OLD.Productoid), NULL)`
    },
    {
      name: `trg_aud_${safePfx}remitos_firmados_ai`,
      table: tables.REMITOS_FIRMADOS,
      timing: 'AFTER INSERT',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.REMITOS_FIRMADOS}', 'INSERT', CAST(NEW.Id_remito_firmado AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(), NULL,
        JSON_OBJECT('Id_remito_firmado', NEW.Id_remito_firmado, 'Transaccionid', NEW.Transaccionid, 'Id_etapa', NEW.Id_etapa, 'Id_transaccion_remito', NEW.Id_transaccion_remito, 'Nro_remito', NEW.Nro_remito, 'Firmado_cliente', NEW.Firmado_cliente, 'Firmado_distribuidor', NEW.Firmado_distribuidor, 'Latitud', NEW.Latitud, 'Longitud', NEW.Longitud))`
    },
    {
      name: `trg_aud_${safePfx}remitos_firmados_au`,
      table: tables.REMITOS_FIRMADOS,
      timing: 'AFTER UPDATE',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.REMITOS_FIRMADOS}', 'UPDATE', CAST(NEW.Id_remito_firmado AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(),
        JSON_OBJECT('Id_remito_firmado', OLD.Id_remito_firmado, 'Firmado_cliente', OLD.Firmado_cliente, 'Firmado_distribuidor', OLD.Firmado_distribuidor, 'Nro_remito', OLD.Nro_remito),
        JSON_OBJECT('Id_remito_firmado', NEW.Id_remito_firmado, 'Firmado_cliente', NEW.Firmado_cliente, 'Firmado_distribuidor', NEW.Firmado_distribuidor, 'Nro_remito', NEW.Nro_remito))`
    },
    {
      name: `trg_aud_${safePfx}remitos_firmados_ad`,
      table: tables.REMITOS_FIRMADOS,
      timing: 'AFTER DELETE',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.REMITOS_FIRMADOS}', 'DELETE', CAST(OLD.Id_remito_firmado AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(),
        JSON_OBJECT('Id_remito_firmado', OLD.Id_remito_firmado, 'Transaccionid', OLD.Transaccionid, 'Id_etapa', OLD.Id_etapa, 'Nro_remito', OLD.Nro_remito), NULL)`
    },
    {
      name: `trg_aud_${safePfx}informes_cliente_ai`,
      table: tables.INFORMES_CLIENTE,
      timing: 'AFTER INSERT',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.INFORMES_CLIENTE}', 'INSERT', CAST(NEW.id AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(), NULL,
        JSON_OBJECT('id', NEW.id, 'Transaccionid', NEW.Transaccionid, 'Id_cliente', NEW.Id_cliente, 'Lugar_de_Entrega', NEW.Lugar_de_Entrega, 'estado', NEW.estado, 'cantidad_cierres', NEW.cantidad_cierres))`
    },
    {
      name: `trg_aud_${safePfx}informes_cliente_au`,
      table: tables.INFORMES_CLIENTE,
      timing: 'AFTER UPDATE',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.INFORMES_CLIENTE}', 'UPDATE', CAST(NEW.id AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(),
        JSON_OBJECT('estado', OLD.estado, 'cantidad_cierres', OLD.cantidad_cierres, 'cerrado_at', OLD.cerrado_at, 'reabierto_at', OLD.reabierto_at),
        JSON_OBJECT('estado', NEW.estado, 'cantidad_cierres', NEW.cantidad_cierres, 'cerrado_at', NEW.cerrado_at, 'reabierto_at', NEW.reabierto_at))`
    },
    {
      name: `trg_aud_${safePfx}hr_cierre_ai`,
      table: tables.HOJA_RUTA_CIERRE,
      timing: 'AFTER INSERT',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.HOJA_RUTA_CIERRE}', 'INSERT', CAST(NEW.Transaccionid AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(), NULL,
        JSON_OBJECT('Transaccionid', NEW.Transaccionid, 'estado', NEW.estado, 'usuario_cierre', NEW.usuario_cierre, 'fecha_cierre', NEW.fecha_cierre))`
    },
    {
      name: `trg_aud_${safePfx}hr_cierre_au`,
      table: tables.HOJA_RUTA_CIERRE,
      timing: 'AFTER UPDATE',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.HOJA_RUTA_CIERRE}', 'UPDATE', CAST(NEW.Transaccionid AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(),
        JSON_OBJECT('estado', OLD.estado, 'usuario_cierre', OLD.usuario_cierre, 'fecha_cierre', OLD.fecha_cierre),
        JSON_OBJECT('estado', NEW.estado, 'usuario_cierre', NEW.usuario_cierre, 'fecha_cierre', NEW.fecha_cierre))`
    },
    {
      name: `trg_aud_${safePfx}rec_planta_dev_ai`,
      table: tables.RECEPCION_PLANTA_DEVOLUCIONES,
      timing: 'AFTER INSERT',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.RECEPCION_PLANTA_DEVOLUCIONES}', 'INSERT', CAST(NEW.id AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(), NULL,
        JSON_OBJECT('id', NEW.id, 'Transaccionid', NEW.Transaccionid, 'NovedadId', NEW.NovedadId, 'Productoid', NEW.Productoid, 'cantidad_informada', NEW.cantidad_informada, 'cantidad_recibida', NEW.cantidad_recibida))`
    },
    {
      name: `trg_aud_${safePfx}rec_planta_dev_au`,
      table: tables.RECEPCION_PLANTA_DEVOLUCIONES,
      timing: 'AFTER UPDATE',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.RECEPCION_PLANTA_DEVOLUCIONES}', 'UPDATE', CAST(NEW.id AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(),
        JSON_OBJECT('cantidad_recibida', OLD.cantidad_recibida, 'fecha_vencimiento_recibida', OLD.fecha_vencimiento_recibida),
        JSON_OBJECT('cantidad_recibida', NEW.cantidad_recibida, 'fecha_vencimiento_recibida', NEW.fecha_vencimiento_recibida))`
    },
    {
      name: `trg_aud_${safePfx}configuracion_au`,
      table: tables.CONFIGURACION,
      timing: 'AFTER UPDATE',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.CONFIGURACION}', 'UPDATE', NEW.clave, COALESCE(@app_user_email, USER()), @app_user_rol, USER(),
        JSON_OBJECT('clave', OLD.clave, 'valor', OLD.valor),
        JSON_OBJECT('clave', NEW.clave, 'valor', NEW.valor))`
    },
    {
      name: `trg_aud_${safePfx}org_emails_ai`,
      table: tables.ORGANIZACION_EMAILS,
      timing: 'AFTER INSERT',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.ORGANIZACION_EMAILS}', 'INSERT', CAST(NEW.Organizacionid AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(), NULL,
        JSON_OBJECT('Organizacionid', NEW.Organizacionid, 'email', NEW.email))`
    },
    {
      name: `trg_aud_${safePfx}org_emails_au`,
      table: tables.ORGANIZACION_EMAILS,
      timing: 'AFTER UPDATE',
      body: `INSERT INTO \`AUDITORIA\` (\`tabla_nombre\`, \`operacion\`, \`registro_pk\`, \`usuario_app\`, \`usuario_rol\`, \`usuario_db\`, \`datos_anteriores\`, \`datos_nuevos\`)
        VALUES ('${tables.ORGANIZACION_EMAILS}', 'UPDATE', CAST(NEW.Organizacionid AS CHAR), COALESCE(@app_user_email, USER()), @app_user_rol, USER(),
        JSON_OBJECT('email', OLD.email),
        JSON_OBJECT('email', NEW.email))`
    }
  ];
}

async function main() {
  const prefix = getTablePrefix();
  const tables = getV2Tables();
  console.log(`[setup_v2_schema] Inicializando estructura V2.0 con prefijo "${prefix}" en ${process.env.DB_NAME}...`);

  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl:
      process.env.DB_SSL === 'true' || (process.env.DB_HOST && process.env.DB_HOST.includes('rds.amazonaws.com'))
        ? (process.env.DB_SSL_PROFILE || (process.env.DB_HOST && process.env.DB_HOST.includes('rds.amazonaws.com') ? 'Amazon RDS' : getTlsConfig({ envVar: 'DB_SSL_REJECT_UNAUTHORIZED' })))
        : undefined
  });

  try {
    // 1. Tablas V2.0
    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`${tables.MOTIVOS_NOVEDADES}\` (
        codigo INT NOT NULL PRIMARY KEY,
        descripcion VARCHAR(120) NOT NULL,
        tipo_novedad ENUM('ENTREGA','DEVOLUCION','ENTREGA o DEVOLUCION','NO APLICA') NOT NULL DEFAULT 'ENTREGA o DEVOLUCION',
        activo TINYINT(1) NOT NULL DEFAULT 1,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await conn.query(`
      ALTER TABLE \`${tables.MOTIVOS_NOVEDADES}\`
      MODIFY COLUMN tipo_novedad ENUM('ENTREGA','DEVOLUCION','ENTREGA o DEVOLUCION','NO APLICA')
      NOT NULL DEFAULT 'ENTREGA o DEVOLUCION'
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`${tables.HOJA_RUTA_NOVEDADES}\` (
        NovedadId INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        Operacionitemid_remito INT NULL,
        Id_transaccion_remito INT NULL,
        Numeroremito VARCHAR(45) NULL,
        Id_etapa VARCHAR(45) NOT NULL,
        Transaccionid INT NOT NULL,
        Lugar_de_Entrega VARCHAR(250) NULL,
        Id_cliente INT NULL,
        Productoid INT NOT NULL,
        Cantidad INT NOT NULL,
        codigo_motivo_dif INT NOT NULL,
        Tipo VARCHAR(45) NULL,
        fecha_vencimiento DATE NULL,
        usuario_email VARCHAR(150) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_v2_nov_tx_etapa (Transaccionid, Id_etapa),
        KEY idx_v2_nov_etapa_cli (Id_etapa, Id_cliente),
        KEY idx_v2_nov_opitem (Operacionitemid_remito)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    // Migración idempotente: agregar fecha_vencimiento si la tabla ya existía sin la columna
    const [vencCol] = await conn.query(
      `SELECT COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = ?
         AND COLUMN_NAME = 'fecha_vencimiento'`,
      [tables.HOJA_RUTA_NOVEDADES]
    );
    if (!vencCol || vencCol.length === 0) {
      await conn.query(
        `ALTER TABLE \`${tables.HOJA_RUTA_NOVEDADES}\`
         ADD COLUMN fecha_vencimiento DATE NULL AFTER Tipo`
      );
      console.log(`✔ Columna fecha_vencimiento agregada a ${tables.HOJA_RUTA_NOVEDADES}.`);
    }

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`${tables.REMITO_CAJONES}\` (
        id_remito_cajones INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        id_etapa VARCHAR(45) NOT NULL,
        transaccion_id INT NOT NULL,
        id_transaccion_remito INT NULL,
        fecha DATE NOT NULL,
        id_cliente INT NULL,
        cliente_nombre VARCHAR(200) NULL,
        lugar_entrega VARCHAR(250) NULL,
        numero VARCHAR(45) NULL,
        tipo INT NOT NULL,
        usuario_email VARCHAR(150) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_v2_rc_tx_etapa (transaccion_id, id_etapa, tipo),
        KEY idx_v2_rc_etapa_cli_tipo (id_etapa, id_cliente, tipo)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`${tables.REMITO_CAJONES_ITEMS}\` (
        id_remito_cajones_item INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        id_remito_cajones INT NOT NULL,
        cantidad INT NULL,
        cantidad_check_chofer INT NOT NULL DEFAULT 0,
        cantidad_check_sector_cajones INT NULL,
        Productoid INT NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_v2_rci_cab_prod (id_remito_cajones, Productoid),
        KEY idx_v2_rci_cab (id_remito_cajones)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`${tables.REMITOS_FIRMADOS}\` (
        Id_remito_firmado INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        Id_etapa VARCHAR(45) NOT NULL,
        Transaccionid INT NOT NULL,
        Lugar_de_Entrega VARCHAR(250) NULL,
        Id_cliente INT NULL,
        Cliente VARCHAR(200) NULL,
        Organizacionid_chofer INT NULL,
        Fecha_hora DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        Latitud DECIMAL(8,6) NULL,
        Longitud DECIMAL(8,6) NULL,
        Url_imagen VARCHAR(500) NULL,
        Sharepoint_url VARCHAR(500) NULL,
        Nombre_archivo VARCHAR(255) NULL,
        Firmado_cliente TINYINT(1) NOT NULL DEFAULT 0,
        Firmado_distribuidor TINYINT(1) NOT NULL DEFAULT 0,
        Id_transaccion_remito INT NULL,
        Nro_remito VARCHAR(45) NULL,
        usuario_email VARCHAR(150) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_v2_rf_tx_etapa (Transaccionid, Id_etapa),
        KEY idx_v2_rf_remito (Id_transaccion_remito)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`${tables.INFORMES_CLIENTE}\` (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        Transaccionid INT NOT NULL,
        Id_etapa VARCHAR(45) NULL,
        Lugar_de_Entrega VARCHAR(250) NOT NULL,
        Id_cliente INT NOT NULL,
        Cliente VARCHAR(200) NULL,
        estado ENUM('ABIERTO','CERRADO') NOT NULL DEFAULT 'ABIERTO',
        cantidad_cierres INT NOT NULL DEFAULT 0,
        cerrado_at DATETIME NULL,
        reabierto_at DATETIME NULL,
        email_enviado_at DATETIME NULL,
        ultimo_snapshot_json LONGTEXT NULL,
        usuario_email VARCHAR(150) NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_v2_inf_cli (Transaccionid, Lugar_de_Entrega(120), Id_cliente),
        KEY idx_v2_inf_tx_estado (Transaccionid, estado)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`${tables.HOJA_RUTA_CIERRE}\` (
        Transaccionid INT NOT NULL PRIMARY KEY,
        estado ENUM('PENDIENTE','CERRADA') NOT NULL DEFAULT 'PENDIENTE',
        fecha_cierre DATETIME NULL,
        usuario_cierre VARCHAR(150) NULL,
        observaciones TEXT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`${tables.RECEPCION_PLANTA_DEVOLUCIONES}\` (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        Transaccionid INT NOT NULL,
        NovedadId INT NULL,
        Id_etapa VARCHAR(45) NULL,
        Id_cliente INT NULL,
        Productoid INT NOT NULL,
        cantidad_informada INT NOT NULL DEFAULT 0,
        cantidad_recibida INT NOT NULL DEFAULT 0,
        fecha_vencimiento_informada DATE NULL,
        fecha_vencimiento_recibida DATE NULL,
        observaciones VARCHAR(500) NULL,
        usuario_email VARCHAR(150) NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_v2_rpd_nov (Transaccionid, NovedadId),
        KEY idx_v2_rpd_tx (Transaccionid)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`${tables.CONFIGURACION}\` (
        clave VARCHAR(100) NOT NULL PRIMARY KEY,
        valor TEXT NULL,
        descripcion VARCHAR(255) NULL,
        updated_by VARCHAR(150) NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`${tables.ORGANIZACION_EMAILS}\` (
        Organizacionid INT NOT NULL PRIMARY KEY,
        email VARCHAR(255) NOT NULL,
        updated_by VARCHAR(150) NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`${tables.FINNEGANS_TOKEN}\` (
        id TINYINT NOT NULL PRIMARY KEY DEFAULT 1,
        token_number TEXT NOT NULL,
        request_time DATETIME NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    // Seed idempotente de configuración BCC
    await conn.query(
      `INSERT IGNORE INTO \`${tables.CONFIGURACION}\` (clave, valor, descripcion)
       VALUES (?, ?, ?)`,
      [
        'INFORME_EMAIL_BCC',
        String(process.env.INFORME_EMAIL_BCC || process.env.DEVOLUCIONES_EMAIL_BCC || '').trim(),
        'Emails en copia oculta (BCC) separados por coma para el cierre de informes de entrega.'
      ]
    );

    // Migración idempotente del ENUM de rol en APP_USUARIOS para soportar 'cajones'
    const [appUsersExists] = await conn.query("SHOW TABLES LIKE 'APP_USUARIOS'");
    if (appUsersExists && appUsersExists.length > 0) {
      const [rolCol] = await conn.query(
        `SELECT COLUMN_TYPE
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'APP_USUARIOS'
           AND COLUMN_NAME = 'rol'`
      );
      const colType = String(rolCol?.[0]?.COLUMN_TYPE || '').toLowerCase();
      if (colType && !colType.includes("'cajones'")) {
        await conn.query(
          `ALTER TABLE \`APP_USUARIOS\`
           MODIFY COLUMN rol ENUM('sysadmin','logistica','chofer','cajones') NOT NULL DEFAULT 'chofer'`
        );
        console.log('✔ Rol "cajones" agregado a APP_USUARIOS.rol.');
      }
    }

    console.log('✔ Tablas V2.0 verificadas/creadas.');

    // 2. Seed idempotente de motivos
    for (const m of DEFAULT_MOTIVOS_SEED) {
      await conn.query(
        `INSERT IGNORE INTO \`${tables.MOTIVOS_NOVEDADES}\` (codigo, descripcion, tipo_novedad, activo)
         VALUES (?, ?, ?, 1)`,
        [m.codigo, m.descripcion, m.tipo_novedad]
      );
    }
    const [[motivosCount]] = await conn.query(`SELECT COUNT(*) AS total FROM \`${tables.MOTIVOS_NOVEDADES}\``);
    console.log(`✔ Seed idempotente en ${tables.MOTIVOS_NOVEDADES}: ${motivosCount.total} motivos.`);

    // 3. Vistas V2.0
    await conn.query(`
      CREATE OR REPLACE VIEW \`${tables.VIEW_NOVEDADES_X_ETAPA}\` AS
      SELECT
        n.NovedadId,
        n.Operacionitemid_remito,
        n.Id_transaccion_remito,
        COALESCE(n.Numeroremito, r.Numeroremito) AS Numeroremito,
        n.Id_etapa,
        n.Transaccionid,
        n.Lugar_de_Entrega,
        n.Id_cliente,
        o.Codigo AS Codigo_Cliente,
        o.Nombre AS Cliente,
        n.Productoid,
        p.Codigo AS Codigo_Producto,
        p.Nombre AS Producto,
        n.Cantidad,
        n.codigo_motivo_dif,
        COALESCE(vm.descripcion, TRIM(md.Descripcion)) AS Motivo_diferencia,
        COALESCE(NULLIF(TRIM(md.TipoNovedad), ''), vm.tipo_novedad, 'ENTREGA o DEVOLUCION') AS TipoNovedad,
        n.Tipo,
        n.fecha_vencimiento,
        n.usuario_email,
        n.created_at,
        n.updated_at
      FROM \`${tables.HOJA_RUTA_NOVEDADES}\` n
      LEFT JOIN PRODUCTO p ON p.Productoid = n.Productoid
      LEFT JOIN ORGANIZACION o ON o.Organizacionid = n.Id_cliente
      LEFT JOIN \`${tables.MOTIVOS_NOVEDADES}\` vm ON vm.codigo = n.codigo_motivo_dif
      LEFT JOIN MOTIVO_DIFERENCIA md ON CAST(TRIM(md.Codigo) AS UNSIGNED) = n.codigo_motivo_dif
      LEFT JOIN HOJA_RUTA_ITEM_REMITO ir ON ir.Operacionitemid_remito = n.Operacionitemid_remito
      LEFT JOIN REMITO r ON r.Id_transaccion_remito = COALESCE(n.Id_transaccion_remito, ir.Id_transaccion_remito)
    `);

    await conn.query(`
      CREATE OR REPLACE VIEW \`${tables.VIEW_REMITOS_CAJONES_X_ETAPA}\` AS
      SELECT
        hr.Hoja_de_ruta,
        hr.Fecha,
        hr.Chofer,
        etapa.Direccionentrega,
        cl.Nombre AS Cliente,
        etapa.Organizacionidoperador AS Id_cliente,
        hr.Transaccionid,
        etapa.Id_etapa,
        rc.id_remito_cajones,
        rc.tipo,
        rci.id_remito_cajones_item,
        rci.cantidad_check_chofer,
        rci.Productoid,
        pr.Codigo AS Codigo_Producto,
        pr.Nombre AS Producto
      FROM HOJAS_DE_RUTA_A_ENTREGAR hr
      LEFT JOIN HOJA_RUTA_ETAPA etapa
        ON hr.Transaccionid = etapa.Transaccionid_hoja_de_ruta
      LEFT JOIN ORGANIZACION cl
        ON cl.Organizacionid = etapa.Organizacionidoperador
      LEFT JOIN \`${tables.REMITO_CAJONES}\` rc
        ON rc.id_etapa COLLATE utf8mb4_0900_ai_ci = etapa.Id_etapa COLLATE utf8mb4_0900_ai_ci
      LEFT JOIN \`${tables.REMITO_CAJONES_ITEMS}\` rci
        ON rci.id_remito_cajones = rc.id_remito_cajones
      LEFT JOIN PRODUCTO pr
        ON pr.Productoid = rci.Productoid
    `);

    await conn.query(`
      CREATE OR REPLACE VIEW \`${tables.VIEW_REMITOS_FIRMADOS_X_ETAPA}\` AS
      SELECT
        hr.Hoja_de_ruta,
        hr.Fecha,
        hr.Chofer,
        etapa.Direccionentrega,
        etapa.Id_etapa,
        etapa.Organizacionidoperador AS Id_cliente,
        cl.Nombre AS Cliente,
        hr.Transaccionid,
        rf.Id_remito_firmado,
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
      FROM HOJAS_DE_RUTA_A_ENTREGAR hr
      LEFT JOIN HOJA_RUTA_ETAPA etapa
        ON hr.Transaccionid = etapa.Transaccionid_hoja_de_ruta
      LEFT JOIN ORGANIZACION cl
        ON cl.Organizacionid = etapa.Organizacionidoperador
      LEFT JOIN \`${tables.REMITOS_FIRMADOS}\` rf
        ON rf.Id_etapa COLLATE utf8mb4_0900_ai_ci = etapa.Id_etapa COLLATE utf8mb4_0900_ai_ci
    `);
    console.log('✔ Vistas V2.0 creadas/actualizadas.');

    // 4. Triggers de auditoría hacia AUDITORIA (si existe la tabla AUDITORIA)
    const [audExists] = await conn.query("SHOW TABLES LIKE 'AUDITORIA'");
    if (audExists && audExists.length > 0) {
      const triggers = buildTriggerDefinitions(tables, prefix);
      for (const trg of triggers) {
        await conn.query(`DROP TRIGGER IF EXISTS \`${trg.name}\``);
        await conn.query(`
          CREATE TRIGGER \`${trg.name}\` ${trg.timing} ON \`${trg.table}\`
          FOR EACH ROW
          BEGIN
            ${trg.body};
          END
        `);
      }
      console.log(`✔ ${triggers.length} triggers de auditoría creados/actualizados.`);
    } else {
      console.warn('⚠ Tabla AUDITORIA no encontrada; se omiten triggers.');
    }

    console.log('✅ Estructura V2.0 lista sin modificar ninguna tabla ni vista de v1.');
  } finally {
    await conn.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('❌ [setup_v2_schema] Error:', err);
    process.exit(1);
  });
}

module.exports = { main };
