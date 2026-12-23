-- ==============================================================================
-- ESQUEMA V2.0 (PREFIJO v2_) — APP MÓVIL CHOFERES DON YEYO S.A.
-- Coexiste en Gestion_Logistica sin modificar ni borrar tablas/vistas de la v1.
-- Ejecutable de forma idempotente mediante: node server/setup_v2_schema.js
-- ==============================================================================

CREATE TABLE IF NOT EXISTS `v2_MOTIVOS_NOVEDADES` (
  codigo INT NOT NULL PRIMARY KEY,
  descripcion VARCHAR(120) NOT NULL,
  tipo_novedad ENUM('ENTREGA','DEVOLUCION','ENTREGA o DEVOLUCION','NO APLICA') NOT NULL DEFAULT 'ENTREGA o DEVOLUCION',
  activo TINYINT(1) NOT NULL DEFAULT 1,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT IGNORE INTO `v2_MOTIVOS_NOVEDADES` (codigo, descripcion, tipo_novedad, activo) VALUES
  (1, 'VERDE ANTES DE FECHA', 'DEVOLUCION', 1),
  (2, 'FALTANTE DE ORIGEN', 'ENTREGA', 1),
  (3, 'ERROR EN DESCARGA', 'ENTREGA', 1),
  (4, 'ROTO', 'ENTREGA o DEVOLUCION', 1),
  (5, 'PROBLEMA DE ENVASE', 'ENTREGA o DEVOLUCION', 1),
  (6, 'FECHA CORTA', 'DEVOLUCION', 1),
  (8, 'PRODUCTO NO PEDIDO', 'ENTREGA o DEVOLUCION', 1),
  (9, 'MOVIMIENTO DE CAJONES', 'ENTREGA o DEVOLUCION', 1),
  (11, 'DEVOLUCIONES LIBRES', 'DEVOLUCION', 1),
  (12, 'DESCUENTO FINANCIERO', 'ENTREGA o DEVOLUCION', 1),
  (13, 'ENTREGA A SUPERMERCADOS', 'ENTREGA', 1),
  (14, 'FALTANTE A SUPERMERCADOS', 'ENTREGA', 1),
  (15, 'SIN MOTIVO DISTRIBUIDOR', 'ENTREGA o DEVOLUCION', 1),
  (16, 'DEVOLUCIONES DE SUPERMERCADOS', 'DEVOLUCION', 1),
  (17, 'ORDEN VENCIDA', 'DEVOLUCION', 1),
  (18, 'RECHAZO DE PEDIDO', 'DEVOLUCION', 1),
  (19, 'NO ENTREGADO', 'ENTREGA', 1),
  (20, 'FALTANTE EN CAJONES', 'ENTREGA', 1),
  (21, 'CRUCE DE CODIGO', 'ENTREGA', 1),
  (22, 'Acuerdos Comerciales', 'ENTREGA o DEVOLUCION', 1),
  (23, 'DESCUENTOS VARIOS', 'ENTREGA o DEVOLUCION', 1),
  (24, 'Bonificaciones a distribuidor', 'ENTREGA o DEVOLUCION', 1);

CREATE TABLE IF NOT EXISTS `v2_HOJA_RUTA_NOVEDADES` (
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
  usuario_email VARCHAR(150) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_v2_nov_tx_etapa (Transaccionid, Id_etapa),
  KEY idx_v2_nov_etapa_cli (Id_etapa, Id_cliente),
  KEY idx_v2_nov_opitem (Operacionitemid_remito)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `v2_REMITO_CAJONES` (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `v2_REMITO_CAJONES_ITEMS` (
  id_remito_cajones_item INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  id_remito_cajones INT NOT NULL,
  cantidad INT NULL,
  cantidad_check_chofer INT NOT NULL DEFAULT 0,
  cantidad_check_sector_cajones INT NULL,
  Productoid INT NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_v2_rci_cab_prod (id_remito_cajones, Productoid),
  KEY idx_v2_rci_cab (id_remito_cajones)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `v2_REMITOS_FIRMADOS` (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE OR REPLACE VIEW `v2_NOVEDADES_X_ETAPA` AS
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
  n.usuario_email,
  n.created_at,
  n.updated_at
FROM `v2_HOJA_RUTA_NOVEDADES` n
LEFT JOIN PRODUCTO p ON p.Productoid = n.Productoid
LEFT JOIN ORGANIZACION o ON o.Organizacionid = n.Id_cliente
LEFT JOIN `v2_MOTIVOS_NOVEDADES` vm ON vm.codigo = n.codigo_motivo_dif
LEFT JOIN MOTIVO_DIFERENCIA md ON CAST(TRIM(md.Codigo) AS UNSIGNED) = n.codigo_motivo_dif
LEFT JOIN HOJA_RUTA_ITEM_REMITO ir ON ir.Operacionitemid_remito = n.Operacionitemid_remito
LEFT JOIN REMITO r ON r.Id_transaccion_remito = COALESCE(n.Id_transaccion_remito, ir.Id_transaccion_remito);

CREATE OR REPLACE VIEW `v2_REMITOS_CAJONES_X_ETAPA` AS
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
LEFT JOIN `v2_REMITO_CAJONES` rc
  ON rc.id_etapa COLLATE utf8mb4_0900_ai_ci = etapa.Id_etapa COLLATE utf8mb4_0900_ai_ci
LEFT JOIN `v2_REMITO_CAJONES_ITEMS` rci
  ON rci.id_remito_cajones = rc.id_remito_cajones
LEFT JOIN PRODUCTO pr
  ON pr.Productoid = rci.Productoid;

CREATE OR REPLACE VIEW `v2_REMITOS_FIRMADOS_X_ETAPA` AS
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
LEFT JOIN `v2_REMITOS_FIRMADOS` rf
  ON rf.Id_etapa COLLATE utf8mb4_0900_ai_ci = etapa.Id_etapa COLLATE utf8mb4_0900_ai_ci;
