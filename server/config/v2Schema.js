/**
 * Helper centralizado de nombres de tablas/vistas V2.0 y constantes de retornables.
 * Permite aislar la estructura V2.0 dentro de la misma base Gestion_Logistica
 * mediante la variable de entorno DB_TABLE_PREFIX (default: 'v2_').
 */

const PREFIX_SAFE_REGEX = /^[a-zA-Z0-9_]*$/;

function getTablePrefix() {
  const raw = process.env.DB_TABLE_PREFIX !== undefined ? String(process.env.DB_TABLE_PREFIX) : 'v2_';
  const trimmed = raw.trim();
  if (!PREFIX_SAFE_REGEX.test(trimmed)) {
    throw new Error(`DB_TABLE_PREFIX inválido: "${raw}". Solo se permiten letras, números y guion bajo.`);
  }
  return trimmed;
}

function v2Name(baseName) {
  return `${getTablePrefix()}${baseName}`;
}

function getV2Tables() {
  return {
    MOTIVOS_NOVEDADES: v2Name('MOTIVOS_NOVEDADES'),
    HOJA_RUTA_NOVEDADES: v2Name('HOJA_RUTA_NOVEDADES'),
    REMITO_CAJONES: v2Name('REMITO_CAJONES'),
    REMITO_CAJONES_ITEMS: v2Name('REMITO_CAJONES_ITEMS'),
    REMITOS_FIRMADOS: v2Name('REMITOS_FIRMADOS'),
    INFORMES_CLIENTE: v2Name('INFORMES_CLIENTE'),
    HOJA_RUTA_CIERRE: v2Name('HOJA_RUTA_CIERRE'),
    RECEPCION_PLANTA_DEVOLUCIONES: v2Name('RECEPCION_PLANTA_DEVOLUCIONES'),
    CONFIGURACION: v2Name('CONFIGURACION'),
    ORGANIZACION_EMAILS: v2Name('ORGANIZACION_EMAILS'),
    FINNEGANS_TOKEN: v2Name('FINNEGANS_TOKEN'),
    VIEW_NOVEDADES_X_ETAPA: v2Name('NOVEDADES_X_ETAPA'),
    VIEW_REMITOS_CAJONES_X_ETAPA: v2Name('REMITOS_CAJONES_X_ETAPA'),
    VIEW_REMITOS_FIRMADOS_X_ETAPA: v2Name('REMITOS_FIRMADOS_X_ETAPA')
  };
}

function getRetornableProductIds() {
  const cajones = parseInt(process.env.RETORNABLE_PRODUCT_ID_CAJONES || '2026', 10);
  const pallets = parseInt(process.env.RETORNABLE_PRODUCT_ID_PALLETS || '3871', 10);
  return {
    CAJONES: Number.isInteger(cajones) && cajones > 0 ? cajones : 2026,
    PALLETS: Number.isInteger(pallets) && pallets > 0 ? pallets : 3871
  };
}

function getCajonesTipos() {
  const entrega = parseInt(process.env.CAJONES_TIPO_ENTREGA || '1', 10);
  const devolucion = parseInt(process.env.CAJONES_TIPO_DEVOLUCION || '2', 10);
  return {
    ENTREGA: Number.isInteger(entrega) && entrega > 0 ? entrega : 1,
    DEVOLUCION: Number.isInteger(devolucion) && devolucion > 0 ? devolucion : 2
  };
}

const DEFAULT_MOTIVOS_SEED = [
  { codigo: 1, descripcion: 'VERDE ANTES DE FECHA', tipo_novedad: 'DEVOLUCION' },
  { codigo: 2, descripcion: 'FALTANTE DE ORIGEN', tipo_novedad: 'ENTREGA' },
  { codigo: 3, descripcion: 'ERROR EN DESCARGA', tipo_novedad: 'ENTREGA' },
  { codigo: 4, descripcion: 'ROTO', tipo_novedad: 'ENTREGA o DEVOLUCION' },
  { codigo: 5, descripcion: 'PROBLEMA DE ENVASE', tipo_novedad: 'ENTREGA o DEVOLUCION' },
  { codigo: 6, descripcion: 'FECHA CORTA', tipo_novedad: 'DEVOLUCION' },
  { codigo: 8, descripcion: 'PRODUCTO NO PEDIDO', tipo_novedad: 'ENTREGA o DEVOLUCION' },
  { codigo: 9, descripcion: 'MOVIMIENTO DE CAJONES', tipo_novedad: 'ENTREGA o DEVOLUCION' },
  { codigo: 11, descripcion: 'DEVOLUCIONES LIBRES', tipo_novedad: 'DEVOLUCION' },
  { codigo: 12, descripcion: 'DESCUENTO FINANCIERO', tipo_novedad: 'ENTREGA o DEVOLUCION' },
  { codigo: 13, descripcion: 'ENTREGA A SUPERMERCADOS', tipo_novedad: 'ENTREGA' },
  { codigo: 14, descripcion: 'FALTANTE A SUPERMERCADOS', tipo_novedad: 'ENTREGA' },
  { codigo: 15, descripcion: 'SIN MOTIVO DISTRIBUIDOR', tipo_novedad: 'ENTREGA o DEVOLUCION' },
  { codigo: 16, descripcion: 'DEVOLUCIONES DE SUPERMERCADOS', tipo_novedad: 'DEVOLUCION' },
  { codigo: 17, descripcion: 'ORDEN VENCIDA', tipo_novedad: 'DEVOLUCION' },
  { codigo: 18, descripcion: 'RECHAZO DE PEDIDO', tipo_novedad: 'DEVOLUCION' },
  { codigo: 19, descripcion: 'NO ENTREGADO', tipo_novedad: 'ENTREGA' },
  { codigo: 20, descripcion: 'FALTANTE EN CAJONES', tipo_novedad: 'ENTREGA' },
  { codigo: 21, descripcion: 'CRUCE DE CODIGO', tipo_novedad: 'ENTREGA' },
  { codigo: 22, descripcion: 'Acuerdos Comerciales', tipo_novedad: 'ENTREGA o DEVOLUCION' },
  { codigo: 23, descripcion: 'DESCUENTOS VARIOS', tipo_novedad: 'ENTREGA o DEVOLUCION' },
  { codigo: 24, descripcion: 'Bonificaciones a distribuidor', tipo_novedad: 'ENTREGA o DEVOLUCION' }
];

module.exports = {
  getTablePrefix,
  v2Name,
  getV2Tables,
  getRetornableProductIds,
  getCajonesTipos,
  DEFAULT_MOTIVOS_SEED
};
