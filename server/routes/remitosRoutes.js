const express = require('express');
const router = express.Router();
const remitosController = require('../controllers/remitosController');
const { authMiddleware, requireRole } = require('../middlewares/authMiddleware');
const { upload } = require('../middlewares/uploadMiddleware');
const { validateBody } = require('../middlewares/validate');
const { firmaCreateSchema, firmaUpdateSchema, syncOfflineSchema } = require('../validations/schemas');

// Descarga de fotografía de remito firmado con enlace firmado HMAC + TTL (para <img> sin header custom)
router.get('/firmas/:firmaId/imagen', remitosController.getFirmaImagen);

// Todas las demás rutas de remitos/firmas en App Mobile son exclusivas del rol chofer
router.use(authMiddleware, requireRole('chofer'));

// Buscar remito por código de barras (Id_transaccion_remito o Numeroremito)
router.get('/buscar', remitosController.buscarRemito);

// Subida de fotografía capturada por cámara del chofer (SharePoint + copia local)
router.post('/upload-foto', upload.single('foto'), remitosController.uploadFoto);

// Módulo 4.2.4 V2.0: Firmas de remitos por etapa
router.get('/firmas-etapa/:transaccionId', remitosController.getFirmasByEtapa);
router.post('/firmas', validateBody(firmaCreateSchema), remitosController.createFirma);
router.patch('/firmas/:firmaId', validateBody(firmaUpdateSchema), remitosController.updateFirma);
router.delete('/firmas/:firmaId', remitosController.deleteFirma);

// Sincronización de lote de firmas generadas offline
router.post('/sync-offline', validateBody(syncOfflineSchema), remitosController.syncOffline);

module.exports = router;
