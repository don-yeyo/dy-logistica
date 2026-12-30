const { z } = require('zod');

const sugerenciaSchema = z.object({
  categoria: z.string().trim().optional(),
  modulo: z.string().trim().max(120).optional().nullable(),
  asunto: z.string({ required_error: 'El asunto debe tener entre 3 y 200 caracteres.' })
    .trim()
    .min(3, 'El asunto debe tener entre 3 y 200 caracteres.')
    .max(200, 'El asunto debe tener entre 3 y 200 caracteres.'),
  mensaje: z.string({ required_error: 'El detalle de la sugerencia debe tener entre 5 y 4000 caracteres.' })
    .trim()
    .min(5, 'El detalle de la sugerencia debe tener entre 5 y 4000 caracteres.')
    .max(4000, 'El detalle de la sugerencia debe tener entre 5 y 4000 caracteres.')
}).passthrough();

const motivoNovedadUpdateSchema = z.object({
  tipo_novedad: z.string({ required_error: 'tipo_novedad es requerido.' }).trim().min(1),
  activo: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional()
}).passthrough();

const usuarioCreateSchema = z.object({
  email: z.string({ required_error: 'Email inválido.' }).trim(),
  nombre: z.string({ required_error: 'El nombre es obligatorio.' }).trim(),
  rol: z.string().trim().optional(),
  organizacion_id: z.union([z.number(), z.string(), z.null()]).optional(),
  codigo_chofer: z.union([z.string(), z.null()]).optional(),
  activo: z.union([z.boolean(), z.number()]).optional()
}).passthrough();

const usuarioUpdateSchema = z.object({
  nombre: z.string().trim().optional(),
  rol: z.string().trim().optional(),
  organizacion_id: z.union([z.number(), z.string(), z.null()]).optional(),
  codigo_chofer: z.union([z.string(), z.null()]).optional(),
  activo: z.union([z.boolean(), z.number()]).optional()
}).passthrough();

const novedadesSaveSchema = z.object({
  lugar: z.string().optional().nullable(),
  novedades: z.array(z.record(z.any())).default([]),
  deleted_ids: z.array(z.union([z.number(), z.string()])).default([])
}).passthrough();

const retornablesSaveSchema = z.object({
  lugar: z.string().optional().nullable(),
  items: z.array(z.record(z.any())).default([])
}).passthrough();

const firmaCreateSchema = z.object({
  Id_etapa: z.union([z.string(), z.number()]).optional(),
  Transaccionid: z.union([z.string(), z.number()]).optional()
}).passthrough();

const firmaUpdateSchema = z.object({
  Firmado_cliente: z.union([z.boolean(), z.number()]).optional(),
  Firmado_distribuidor: z.union([z.boolean(), z.number()]).optional()
}).passthrough();

const syncOfflineSchema = z.object({
  items: z.array(z.record(z.any())).optional(),
  remitos: z.array(z.record(z.any())).optional()
}).passthrough();

const cerrarInformeSchema = z.object({
  lugar: z.string({ required_error: 'El lugar de entrega es requerido.' }).trim().min(1),
  clientes_ids: z.array(z.union([z.number(), z.string()])).optional()
}).passthrough();

const reabrirClienteSchema = z.object({
  lugar: z.string({ required_error: 'El lugar de entrega es requerido.' }).trim().min(1),
  id_cliente: z.union([z.number(), z.string()])
}).passthrough();

const recepcionPlantaSaveSchema = z.object({
  devoluciones: z.array(z.record(z.any())).optional().default([]),
  retornables: z.array(z.record(z.any())).optional().default([]),
  observaciones: z.string().max(2000).optional().nullable(),
  cerrar_hoja_ruta: z.boolean().optional().default(false)
}).passthrough();

const configuracionUpdateSchema = z.object({
  valor: z.string().max(2000).optional().nullable()
}).passthrough();

const organizacionEmailSchema = z.object({
  email: z.string().trim().max(255)
}).passthrough();

module.exports = {
  sugerenciaSchema,
  motivoNovedadUpdateSchema,
  usuarioCreateSchema,
  usuarioUpdateSchema,
  novedadesSaveSchema,
  retornablesSaveSchema,
  firmaCreateSchema,
  firmaUpdateSchema,
  syncOfflineSchema,
  cerrarInformeSchema,
  reabrirClienteSchema,
  recepcionPlantaSaveSchema,
  configuracionUpdateSchema,
  organizacionEmailSchema
};
