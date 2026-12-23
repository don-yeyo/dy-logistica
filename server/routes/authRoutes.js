const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { authMiddleware, requireRealRole } = require('../middlewares/authMiddleware');

// Obtener datos del usuario autenticado (Microsoft SSO)
router.get('/me', authMiddleware, authController.getMe);

// Listar usuarios activos:
// - En producción requiere token Bearer real con rol sysadmin (evaluando req.realUser para permitir volver desde simulación).
// - En desarrollo/test con ALLOW_DEV_MOCK_AUTH=true permite poblar el selector local.
function listUsersGuard(req, res, next) {
  const isDevListOpen =
    process.env.NODE_ENV === 'test' ||
    (process.env.NODE_ENV !== 'production' && process.env.ALLOW_DEV_MOCK_AUTH === 'true');
  if (isDevListOpen) {
    return next();
  }
  return authMiddleware(req, res, (err) => {
    if (err) return next(err);
    return requireRealRole('sysadmin')(req, res, next);
  });
}

router.get('/users', listUsersGuard, authController.listUsers);

module.exports = router;
