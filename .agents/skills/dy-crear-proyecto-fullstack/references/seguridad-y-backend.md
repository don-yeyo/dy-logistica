# Seguridad, Gestión de Entorno y Backend — Don Yeyo S.A.

Referencia técnica autocontenida basada en `@don-yeyo/security-kit` y los estándares consolidados de arquitectura fullstack de Don Yeyo S.A.

---

## 1. Estándar Obligatorio: `@don-yeyo/security-kit`

Todo proyecto nuevo o refactorizado **debe** consumir el paquete central desde GitHub con tag fijado, sin reimplementar verificación JWKS, HMAC ni sanitización:

- **Backend Node.js (`server/package.json`)**:
  ```json
  {
    "dependencies": {
      "@don-yeyo/security-kit": "github:don-yeyo/dy-security-kit#v1.1.0"
    }
  }
  ```
- **Frontend React (`client/package.json`)**: instalar el mismo paquete y usar `@don-yeyo/security-kit/client` y `@don-yeyo/security-kit/login` (`+ @don-yeyo/security-kit/login.css`).
- **Backend Python (`server/requirements.txt`)**:
  ```txt
  dy-security @ git+https://github.com/don-yeyo/dy-security-kit.git@v1.1.0#subdirectory=python
  ```

### API Exportada y Uso Estándar

1. **Node.js (`@don-yeyo/security-kit`)**:
   - `createEntraAuthMiddleware(options)`: valida Bearer RS256 contra JWKS de Microsoft (`tid`, `iss`, `aud`, `exp`, `nbf`), `ALLOWED_EMAIL_DOMAIN` (default `donyeyo.com.ar`), `AUTHORIZED_EMAILS`, y ejecuta `resolveUser(identity, req)` para resolver rol y módulos en BD.
   - `requireRole(...roles)` / `requireRoleOn(userProperty, ...roles)`: RBAC sobre `req.user` o propiedad custom (ej. `req.currentUser`).
   - `createStrictCorsOptions(options)`: valida `CORS_ALLOWED_ORIGINS` (CSV, sin `*`); solo permite `localhost` / `127.0.0.1` cuando `NODE_ENV !== 'production'`.
   - `requireEnvSecret(envName, { minLength })`: fail-closed al arranque si falta un secreto o tiene menos de `minLength` caracteres (default 32).
   - `getTlsConfig({ envVar })`: devuelve `{ rejectUnauthorized: true }` **siempre** en `NODE_ENV=production` / `ENVIRONMENT=production`. En desarrollo lee `SMTP_TLS_REJECT_UNAUTHORIZED` (`1` por defecto).
   - `signSessionJwt`, `verifySessionJwt`, `createSessionAuthMiddleware`, `setSessionCookie`, `clearSessionCookie`: sesiones locales HS256 con `timingSafeEqual` y cookies `HttpOnly; Secure; SameSite=Lax`.
   - `redactSensitiveData(obj)` / `redactSensitiveString(str)`: enmascara `password`, `token`, `secret`, `client_secret`, `api_key`, `alerta_smtp_password`, `Bearer ...` y querystrings sensibles antes de loguear.
2. **Frontend (`@don-yeyo/security-kit/client` y `/login`)**:
   - `createMsalTokenGetter({ instance, accounts, loginRequest, allowDevBypass })`
   - `attachBearerInterceptor(axiosInstance, getTokenFn)`
   - `LoginScreen` (`@don-yeyo/security-kit/login`) + `@don-yeyo/security-kit/login.css` (pantalla de login corporativa estándar)
3. **Python (`dy_security`)**:
   - `require_env_secret`, `verify_api_key` (comparación en tiempo constante `hmac.compare_digest`), `verify_microsoft_jwt`, `validate_proxy_url` (anti-SSRF contra IPs privadas/link-local y metadata cloud `169.254.169.254`), `safe_resolve_path` (anti path-traversal).

---

## 2. Gestión Estricta de Variables de Entorno y Secretos

### Separación Frontend vs. Backend
- **`client/.env` (variables `VITE_*`)**: Vite incrusta `VITE_*` en el bundle público del navegador. **Solo** colocar valores públicos: `VITE_API_URL`, `VITE_COMPANY_NAME`, `VITE_APP_TITLE`, `VITE_AZURE_CLIENT_ID`, `VITE_AZURE_TENANT_ID`, `VITE_AZURE_REDIRECT_URI`, `VITE_ENABLE_VERSION_CHECK`, `VITE_MOCK_AUTH`.
- **`server/.env` / entorno Netlify / Docker**: credenciales de BD (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS`, `DB_NAME`), `AZURE_AD_TENANT_ID`, `AZURE_AD_CLIENT_ID`, `ALLOWED_EMAIL_DOMAIN`, `CORS_ALLOWED_ORIGINS`, `APP_SECRET`, `API_SECRET_KEY`, `ALERTA_SMTP_PASSWORD`, `VAPID_PRIVATE_KEY`.
- **Sincronización obligatoria**: toda variable nueva debe quedar documentada con comentarios y ejemplos seguros (sin valores reales) en `.env.template` de raíz, `client/` y `server/`, y en la tabla del `README.md` raíz.

### Script Anti-Secretos en Git y CI
Copiar la plantilla [check-secrets.js](../assets/project-templates/check-secrets.js) a `scripts/check-secrets.js` y registrarlo como `"check:secrets": "node scripts/check-secrets.js"` en el `package.json` raíz. Bloquea `.env`, llaves privadas (`.pem`, `.ppk`, `.p12`, `.pfx`, `id_rsa`, `id_ed25519`), tokens Bearer/GitHub/AWS y variables sensibles con valores reales en staging o tracked files.

---

## 3. Express + Netlify Functions (Arquitectura Serverless Híbrida)

### Layout Estándar de Despliegue
- `server/app.js`: construye y exporta la instancia `app` de Express (sin `app.listen()`).
- `server/index.js`: arranca el servidor HTTP solo si `require.main === module` (desarrollo local y Docker).
- `netlify/functions/api.js`:
  ```js
  const serverless = require('serverless-http');
  const app = require('../../server/app');

  module.exports.handler = serverless(app, {
    binary: ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'application/octet-stream'],
    request(request, event) {
      // Normalizar event.body si Netlify lo entrega como Buffer serializado o Base64
      if ((!request.body || Object.keys(request.body).length === 0) && event?.body) {
        let raw = event.body;
        if (raw && typeof raw === 'object' && raw.type === 'Buffer' && Array.isArray(raw.data)) {
          raw = Buffer.from(raw.data).toString('utf8');
        } else if (event.isBase64Encoded && typeof raw === 'string') {
          raw = Buffer.from(raw, 'base64').toString('utf8');
        }
        if (typeof raw === 'string') {
          try { request.body = JSON.parse(raw); } catch { /* dejar que Express maneje el error */ }
        }
      }
    }
  });
  ```
- `netlify.toml`:
  ```toml
  [build]
    command = "npm install --prefix client --include=dev && npm run build --prefix client"
    publish = "client/dist"
    functions = "netlify/functions"

  [build.environment]
    NODE_ENV = "production"
    NODE_VERSION = "20"

  [functions]
    node_bundler = "esbuild"
    external_node_modules = ["mysql2", "nodemailer"]
    included_files = ["server/**"]

  [[redirects]]
    from = "/api/*"
    to = "/.netlify/functions/api/api/:splat"
    status = 200

  [[redirects]]
    from = "/*"
    to = "/index.html"
    status = 200

  [[headers]]
    for = "/*"
    [headers.values]
      X-Frame-Options = "DENY"
      X-Content-Type-Options = "nosniff"
      Referrer-Policy = "strict-origin-when-cross-origin"

  [[headers]]
    for = "/assets/*"
    [headers.values]
      Cache-Control = "public, max-age=31536000, immutable"

  [[headers]]
    for = "/sw.js"
    [headers.values]
      Cache-Control = "no-cache, no-store, must-revalidate"

  [[headers]]
    for = "/index.html"
    [headers.values]
      Cache-Control = "no-cache, no-store, must-revalidate"
  ```

### Configuración Base de Express (`server/app.js`)
```js
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet());
app.use(cors(createStrictCorsOptions()));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, max: 300 }));
```
- **Error handler global seguro**: capturar `err.code === 'ERR_CORS_BLOCKED'` devolviendo `403`, ocultar detalles internos en producción (`status >= 500` -> `'Error interno del servidor'`) y pasar errores por `redactSensitiveData(err)` antes de loguear. Nunca imprimir `req.body` crudo en consola.

---

## 4. Middlewares de Validación, Autorización y Contratos

1. **Autenticación y RBAC (`server/middleware/auth.js`)**:
   - Montar `createEntraAuthMiddleware({ userProperty: 'currentUser', resolveUser })` sobre toda ruta protegida.
   - Resolver `rol`, `activo` y `modulos` desde BD usando el `email` verificado por firma RS256.
   - Proteger rutas de mutación y administración con `requireRole(...)` o `requireRoleOn('currentUser', ...)`.
2. **Validación de Entradas (`zod`)**:
   - Validar `req.body` (y `req.query`/`req.params` cuando aplique) con esquemas `zod` antes de ejecutar lógica de negocio:
   ```js
   const validate = (schema) => (req, res, next) => {
     const parsed = schema.safeParse(req.body);
     if (!parsed.success) {
       return res.status(400).json({
         error: 'Datos de entrada inválidos.',
         details: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
       });
     }
     req.body = parsed.data;
     return next();
   };
   ```
3. **Contrato Cliente-Servidor**:
   - Errores estructurados como `{ error: string, details?: array }`.
   - En `client/src/services/api.js`, instancia única de `axios.create({ baseURL: import.meta.env.VITE_API_URL || (import.meta.env.PROD ? '/api' : 'http://localhost:5000/api') })` conectada a `attachBearerInterceptor`.

---

## 5. Acceso a Datos y ORM Agnóstico

- **Patrón mínimo obligatorio**:
  - Usar `mysql2/promise` con consultas parametrizadas (`?`) y transacciones (`getConnection` + `beginTransaction`/`commit`/`rollback`) encapsuladas en `server/repositories/*Repository.js` (nunca SQL en rutas ni controladores).
  - Implementar contrato dual intercambiable (`Mysql*Repository` y `Memory*Repository`) seleccionado por `resolveRepositoryDriver()` y `set*RepositoryForTests()` para permitir tests unitarios y funcionales sin depender de una BD levantada.
- **Pendiente de estandarizar / por definir**:
  - Adopción oficial de un **ORM / Query Builder agnóstico de motor** (ej. Prisma o Drizzle) para desacoplar completamente la capa de datos del dialecto MySQL.

---

## 6. Integraciones Transversales

### A. Microsoft Entra ID (MSAL)
- **Frontend**: `@azure/msal-browser` + `@azure/msal-react` (`cacheLocation: 'sessionStorage'`). Enviar `idToken` en cada request mediante `createMsalTokenGetter` + `attachBearerInterceptor` (prohibido guardar tokens en `localStorage`).
- **Bypass en desarrollo**: únicamente activo cuando `import.meta.env.DEV && import.meta.env.VITE_MOCK_AUTH === 'true'` en cliente **y** `NODE_ENV === 'development' && ALLOW_DEV_MOCK_AUTH === 'true'` en servidor.

### B. Envío de Emails vía SMTP (`nodemailer`)
- Parametrizar por env vars: `ALERTA_SMTP_HOST`, `ALERTA_SMTP_PORT` (`587` STARTTLS / `465` SSL), `ALERTA_SMTP_USER`, `ALERTA_SMTP_PASSWORD`, `ALERTA_SMTP_NAME`, `ALERTA_EMAIL_REMITENTE`, `ALERTA_EMAIL_DESTINO`, `ALERTA_SMTP_TLS_MIN_VERSION=TLSv1.2`, `ALERTA_SMTP_TIMEOUT_MS=20000`.
- Configurar TLS obligatoriamente con `getTlsConfig({ envVar: 'SMTP_TLS_REJECT_UNAUTHORIZED' })` de `@don-yeyo/security-kit`.
- Escapar cualquier valor dinámico interpolado en HTML (`escapeHtml`) y validar configuración previa (`isConfigured()`).

### C. Notificaciones Push (`web-push`)
- Configurar VAPID en backend con `process.env.VAPID_SUBJECT || 'mailto:sistemas@donyeyo.com.ar'`, `process.env.VAPID_PUBLIC_KEY` y `process.env.VAPID_PRIVATE_KEY`.
- Persistir suscripciones en tabla `push_subscriptions` (`id`, `email`, `subscription`, `creado_en`), eliminar automáticamente ante códigos `404` / `410` de `webpush.sendNotification`, y proteger `POST /api/notifications/subscribe` con `createEntraAuthMiddleware` tomando el email desde `req.user.email`.

---

## 7. Prohibiciones Bloqueantes

- **PROHIBIDO** autenticar por `X-User-Email`, `X-Auth-Email` o query params (`?mock_email=`).
- **PROHIBIDO** definir fallbacks de secretos (`process.env.JWT_SECRET || '...'`, `APP_SECRET || '...'`).
- **PROHIBIDO** usar `cors()` abierto o `origin: '*'`.
- **PROHIBIDO** usar `rejectUnauthorized: false` en producción.
- **PROHIBIDO** decodificar JWT manualmente sin verificar firma JWKS/HMAC en backend.
- **PROHIBIDO** loguear `req.body`, headers `Authorization` o secretos sin `redactSensitiveData()`.
