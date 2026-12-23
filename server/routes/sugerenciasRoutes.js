const express = require('express');
const router = express.Router();
const sugerenciasController = require('../controllers/sugerenciasController');
const { authMiddleware } = require('../middlewares/authMiddleware');
const { validateBody } = require('../middlewares/validate');
const { sugerenciaSchema } = require('../validations/schemas');

// Cualquier usuario autenticado (chofer, logistica, sysadmin) puede enviar sugerencias
router.use(authMiddleware);

router.post('/', validateBody(sugerenciaSchema), sugerenciasController.crearSugerencia);

module.exports = router;
