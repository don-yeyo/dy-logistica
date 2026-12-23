/**
 * Middleware genérico de validación de payloads HTTP con Zod.
 */
function validateBody(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message
      }));
      return res.status(400).json({
        ok: false,
        error: details[0]?.message || 'Datos de entrada inválidos.',
        details
      });
    }
    req.body = parsed.data;
    return next();
  };
}

module.exports = {
  validateBody
};
