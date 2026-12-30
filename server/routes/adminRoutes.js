const express = require('express');
const router = express.Router();
const adminController = require('../controllers/adminController');
const { authMiddleware, requireRole } = require('../middlewares/authMiddleware');
const { validateBody } = require('../middlewares/validate');
const {
  motivoNovedadUpdateSchema,
  usuarioCreateSchema,
  usuarioUpdateSchema,
  recepcionPlantaSaveSchema,
  configuracionUpdateSchema,
  organizacionEmailSchema
} = require('../validations/schemas');

// Autenticación obligatoria para todo el Gestor de Escritorio
router.use(authMiddleware);
router.use(requireRole('sysadmin', 'logistica', 'cajones'));

// Sector Cajones: Recepción y Cierre de Viajes en Planta (sysadmin, logistica y cajones)
router.get('/recepcion-planta', adminController.getRecepcionPlantaList);
router.get('/recepcion-planta/:transaccionId', adminController.getRecepcionPlantaDetalle);
router.post('/recepcion-planta/:transaccionId', validateBody(recepcionPlantaSaveSchema), adminController.saveRecepcionPlanta);

// Todo el resto del gestor requiere rol sysadmin o logistica
router.use(requireRole('sysadmin', 'logistica'));

// Dashboard de seguimiento V2.0
router.get('/dashboard', adminController.getDashboard);

// Seguimiento de Hojas de Ruta, Novedades, Motivos, Retornables y Firmas
router.get('/hojas-ruta', adminController.getHojasRutaAdmin);
router.get('/hojas-ruta/:transaccionId', adminController.getHojaRutaDetalleAdmin);

router.get('/novedades', adminController.getNovedadesAdmin);
router.get('/devoluciones', adminController.getDevolucionesAdmin);

router.get('/motivos-novedades', adminController.getMotivosNovedadesAdmin);
router.put('/motivos-novedades/:codigo', validateBody(motivoNovedadUpdateSchema), adminController.updateMotivoNovedadAdmin);

router.get('/retornables', adminController.getRetornablesAdmin);
router.get('/cajones', adminController.getCajonesAdmin);

// Gestión de usuarios y mapeo con ORGANIZACION (ERP)
router.get('/usuarios', adminController.getUsuarios);
router.get('/organizaciones', adminController.getOrganizaciones);
router.put('/organizaciones/:organizacionId/email', validateBody(organizacionEmailSchema), adminController.updateOrganizacionEmailAdmin);
router.post('/usuarios', validateBody(usuarioCreateSchema), adminController.createUsuario);
router.put('/usuarios/:id', validateBody(usuarioUpdateSchema), adminController.updateUsuario);
router.delete('/usuarios/:id', adminController.deleteUsuario);

// Configuración editable de correos (BCC, etc.)
router.get('/configuracion', adminController.getConfiguracionAdmin);
router.put('/configuracion/:clave', validateBody(configuracionUpdateSchema), adminController.updateConfiguracionAdmin);

// Auditoría completa (exclusivo sysadmin)
router.get('/auditoria', requireRole('sysadmin'), adminController.getAuditoria);

module.exports = router;
