const express = require('express');
const router = express.Router();
const hojasRutaController = require('../controllers/hojasRutaController');
const { authMiddleware, requireRole } = require('../middlewares/authMiddleware');
const { validateBody } = require('../middlewares/validate');
const {
  novedadesSaveSchema,
  retornablesSaveSchema,
  cerrarInformeSchema,
  reabrirClienteSchema
} = require('../validations/schemas');

// Todas las rutas operativas de la App Mobile son exclusivas del rol chofer
router.use(authMiddleware, requireRole('chofer'));

// Sección 4.2: Listado de hojas de ruta desde HOJAS_DE_RUTA_A_ENTREGAR filtrando EMail
router.get('/', hojasRutaController.getHojasDeRuta);

// Paso 2 del wizard: Lugares de entrega únicos con métricas V2.0
router.get('/:transaccionId/lugares', hojasRutaController.getLugaresByTransaccion);

// Sección 4.2.1 V2.0: Novedades (unifica entregas y devoluciones)
router.get('/:transaccionId/novedades', hojasRutaController.getNovedadesByTransaccion);
router.get('/:transaccionId/productos-cliente', hojasRutaController.getProductosCliente);
router.post('/:transaccionId/novedades', validateBody(novedadesSaveSchema), hojasRutaController.guardarNovedades);

// Sección 4.2.3 V2.0: Retornables (Cajones y Pallets) + alias /cajones
router.get('/:transaccionId/retornables', hojasRutaController.getRetornablesByTransaccion);
router.post('/:transaccionId/retornables', validateBody(retornablesSaveSchema), hojasRutaController.guardarRetornables);
router.get('/:transaccionId/cajones', hojasRutaController.getCajonesByTransaccion);
router.post('/:transaccionId/cajones', validateBody(retornablesSaveSchema), hojasRutaController.guardarCajones);

// Estado, cierre y reapertura de informe por lugar/cliente
router.get('/:transaccionId/estado-lugar', hojasRutaController.getEstadoLugar);
router.post('/:transaccionId/cerrar-informe', validateBody(cerrarInformeSchema), hojasRutaController.cerrarInformeLugar);
router.post('/:transaccionId/reabrir-cliente', validateBody(reabrirClienteSchema), hojasRutaController.reabrirClienteInforme);

module.exports = router;
