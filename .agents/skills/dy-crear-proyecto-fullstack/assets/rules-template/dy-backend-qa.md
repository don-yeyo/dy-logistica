---
trigger: glob
glob: "{server,netlify}/**/*.{js,cjs,mjs,ts,py}"
description: Reglas de arquitectura backend Express/Netlify Functions/Python, middlewares de seguridad, acceso a datos y QA.
---

# Reglas de Backend, Serverless y QA

1. **Middlewares de Seguridad Obligatorios (`@don-yeyo/security-kit`)**:
   - En Express: `app.set('trust proxy', 1)`, `app.disable('x-powered-by')`, `helmet()`, `cors(createStrictCorsOptions())`, `express-rate-limit` y `express.json({ limit: '2mb' })`.
   - Autenticar con `createEntraAuthMiddleware` (o `createSessionAuthMiddleware` si es local HS256) y autorizar mutaciones/admin con `requireRole` / `requireRoleOn`.
   - Para SMTP o conexiones TLS usar `getTlsConfig()`. En Python usar `dy_security` (`require_env_secret`, `verify_api_key`, `validate_proxy_url`, `safe_resolve_path`).
2. **Validación y Manejo de Errores**:
   - Validar payloads de entrada con `zod` antes de ejecutar lógica de negocio.
   - En error handlers globales, ocultar stack traces en producción y enmascarar errores con `redactSensitiveData()`.
3. **Acceso a Datos Desacoplado**:
   - Usar consultas parametrizadas (`?`) y encapsular el acceso a datos en `server/repositories/` (patrón Repository intercambiable para tests sin BD) evitando SQL disperso en rutas o controladores.
4. **Netlify Functions (`serverless-http`)**:
   - Exportar `app` sin `app.listen()` (escuchar solo bajo `if (require.main === module)`).
   - Normalizar `event.body` si llega como `Buffer` serializado o Base64 sin imprimir el payload en consola.
5. **Verificación**:
   - Todo cambio relevante debe acompañarse de verificación (`npm run check:secrets`, tests unitarios y Playwright E2E).
