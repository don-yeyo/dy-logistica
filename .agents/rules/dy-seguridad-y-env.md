---
trigger: always_on
description: Invariantes corporativas obligatorias de seguridad, variables de entorno, Git y documentación para proyectos Don Yeyo S.A.
---

# Reglas Globales de Seguridad, Entorno y Repositorio

1. **Kit de Seguridad Centralizado**:
   - Usar `@don-yeyo/security-kit` (`github:don-yeyo/dy-security-kit#v1.1.0`) en Node/React o `dy_security` en Python. No duplicar verificación JWKS, JWT ni sanitización manualmente.
2. **Cero Hardcodeo y Gestión de `.env`**:
   - Todo secreto, URL, puerto, host SMTP, origen CORS y parámetro de BD debe venir de variables de entorno.
   - Mantener siempre actualizados `.env.template` (raíz, `client/`, `server/`) con comentarios y ejemplos seguros, y nunca commitear `.env`, llaves `.pem`/`.pfx` ni credenciales reales.
   - Nunca almacenar secretos en variables `VITE_*` del frontend.
3. **Prohibiciones de Seguridad**:
   - Prohibido autenticar leyendo cabeceras `X-User-Email` / `X-Auth-Email` o query params.
   - Prohibido usar fallbacks en secretos (`process.env.APP_SECRET || '...'`).
   - Prohibido usar `cors()` abierto (`origin: '*'`) o `rejectUnauthorized: false` en producción.
   - Prohibido loguear tokens, passwords o `req.body` sin `redactSensitiveData()`.
4. **Git y Documentación**:
   - Todo proyecto debe iniciar preparado para Git (`.gitignore` completo) y contar con `README.md` actualizado en la raíz ante cada nueva funcionalidad o variable de entorno.
   - Responder siempre en castellano.
