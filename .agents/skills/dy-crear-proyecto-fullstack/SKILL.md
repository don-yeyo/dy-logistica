---
name: dy-crear-proyecto-fullstack
description: >-
  Orquesta la creación, inicialización y auditoría técnica de proyectos web fullstack
  de Don Yeyo S.A. con React + Vite, PWA, Express/Netlify Functions, @don-yeyo/security-kit,
  diseño corporativo claro/oscuro, Playwright, Docker y CI/CD. Activar al iniciar una nueva
  aplicación, auditar repositorios existentes o sanear copias heredadas de dy_app_template.
  No activar en ajustes triviales de texto o CSS, consultas conceptuales generales ni
  scripts aislados fuera del stack fullstack corporativo.
---

# Creación y Auditoría Fullstack — Don Yeyo S.A.

Skill **100% autocontenida y portable** para inicializar proyectos web fullstack desde cero o auditar/estandarizar repositorios existentes de Don Yeyo S.A. No requiere tener clonados otros proyectos locales; solo necesita acceso a GitHub para instalar `@don-yeyo/security-kit` (`github:don-yeyo/dy-security-kit#v1.1.0`).

---

## 1. Inicialización desde Cero vs. Copia Heredada de `dy_app_template`

- **Camino recomendado**: generar el esqueleto **desde cero** siguiendo esta Skill, sus guías en `./references/` y sus plantillas en `./assets/`.
- **Si el usuario parte de una copia heredada de `dy_app_template`**: aplicar **obligatoriamente** este saneamiento antes del primer commit, porque la plantilla heredada está desactualizada:
  1. Instalar `@don-yeyo/security-kit` (`github:don-yeyo/dy-security-kit#v1.1.0`) y eliminar `jsonwebtoken` + el fallback `JWT_SECRET || 'super_secret_jwt_key_don_yeyo_2026'` en `server/middlewares/authMiddleware.js`.
  2. Reemplazar `cors({ origin: ... })` por `cors(createStrictCorsOptions())` y agregar `app.set('trust proxy', 1)` y `app.disable('x-powered-by')` en `server/index.js`.
  3. Eliminar el almacenamiento de `dy_token` en `localStorage` dentro de `client/src/config/AuthContext.jsx` y usar `createMsalTokenGetter` + `attachBearerInterceptor` de `@don-yeyo/security-kit/client`.
  4. Corregir el error de sintaxis en `client/src/components/FormElements.jsx` (`export className FormGroup`).
  5. Agregar bloqueo de scroll en `html`/`body` (`useBodyScrollLock`) al componente `Modal.jsx` y `Drawer.jsx` (con contador compartido), modales propios (`ConfirmModal` / `AlertModal`) para erradicar `alert()`/`confirm()`/`prompt()`, y `LoginScreen` estándar desde `@don-yeyo/security-kit/login`.
  6. Incorporar `vite-plugin-pwa` (`injectManifest`), `netlify.toml` + handler serverless, validación con `zod`, Playwright E2E, `scripts/check-secrets.js` y `.agents/rules/`.

---

## 2. Relevamiento Mínimo Antes de Escribir Código

Si el requerimiento no lo define explícitamente, confirma estos 5 puntos antes de generar el proyecto:
1. **Nombre, acrónimo y repositorio**: ej. `dy_mantenimiento` (`DY-MANT`), preparado para Git desde el inicio.
2. **Módulos funcionales y entidades**: vistas principales, tablas y reglas de negocio.
3. **Roles RBAC**: estándar base `sysadmin`, `supervisor`, `registrador` (o `admin`/`editor` si aplica) resueltos en servidor/BD.
4. **Estrategia de autenticación**: Microsoft Entra ID SSO (default), JWT local con cookie `HttpOnly`, o híbrido.
5. **Módulos opcionales**: Netlify Functions vs Docker/Express standalone, SMTP, Web Push, PWA offline/instalable y Playwright E2E.

---

## 3. Árbol de Decisión por Módulos

| Eje | Opción Default (Estándar) | Alternativas / Módulos Opcionales | Referencia |
| :--- | :--- | :--- | :--- |
| **Autenticación** | Entra ID SSO (`@azure/msal-react` + `createEntraAuthMiddleware` JWKS RS256) | Sesión local HS256 con cookie `HttpOnly` (`signSessionJwt` + `createSessionAuthMiddleware`) o híbrido | [Seguridad y Backend](./references/seguridad-y-backend.md) |
| **Backend / Deploy** | Monorepo `client/` + `server/` (Express) desplegado en **Netlify Functions** (`serverless-http` en `netlify/functions/api.js`) | Backend Python FastAPI (`dy_security`) o despliegue contenedorizado Docker | [Seguridad y Backend](./references/seguridad-y-backend.md) |
| **Persistencia / Datos** | `mysql2/promise` (queries parametrizadas `?`) + **Patrón Repository** (`Mysql*Repository` / `Memory*Repository`) | **Pendiente de estandarizar**: ORM agnóstico de motor de BD | [Seguridad y Backend](./references/seguridad-y-backend.md) |
| **Frontend / PWA** | React + Vite + Vanilla CSS (tokens Don Yeyo + `.dark-theme`) + `vite-plugin-pwa` (`injectManifest`) + `UpdatePrompt` | Sin PWA solo si es herramienta desktop interna sin instalación móvil | [UX y Diseño](./references/ux-y-diseno.md) |
| **Emails (SMTP)** | Opcional: `nodemailer` (`MailerService`) parametrizado vía `ALERTA_SMTP_*` + `getTlsConfig()` | Python `smtplib` en servicios Python | [Seguridad y Backend](./references/seguridad-y-backend.md) |
| **Notificaciones Push** | Opcional: `web-push` + llaves VAPID + tabla `push_subscriptions` + `src/sw.js` | No instalar si la app no requiere avisos en segundo plano | [Seguridad y Backend](./references/seguridad-y-backend.md) |
| **QA, Docker y CI/CD** | Playwright E2E (`client/e2e/` con `mockApi.js`) + `check:secrets` + GitHub Actions CI | Docker Compose parametrizado (`Dockerfile.api` non-root + `HEALTHCHECK`) si corre on-premise/VPS | [QA, Docker y CI/CD](./references/qa-docker-cicd.md) |

---

## 4. Flujo Paso a Paso (Proyecto Nuevo o Estandarización)

### Paso 1: Estructura Base, Git, Entorno y Documentación
1. Crear estructura monorepo:
   - Raíz: `package.json` (con `concurrently`, `install-all`, `dev`, `check:secrets`, `lint`, `test:unit`, `test:e2e`, `build`), `.gitignore`, `.env.template`, `README.md`, `netlify.toml` (si despliega en Netlify) y `scripts/check-secrets.js` copiado desde [check-secrets.js](./assets/project-templates/check-secrets.js).
   - `client/`: React + Vite, `.env.template` (solo variables públicas `VITE_*`), `public/` (favicons e íconos corporativos).
   - `server/`: Express + `mysql2/promise`, `.env.template` (secretos y BD), `middleware/`, `repositories/`, `routes/`, `services/`, `validations/`.
2. Inicializar o verificar Git (`.gitignore` excluyendo `.env`, `.env.*` salvo `.env.template`, `node_modules/`, `dist/`, `build/`, `playwright-report/`, `test-results/`, `logs/`).
3. Mantener sincronizados `.env` (no commiteado) y `.env.template` (con comentarios y ejemplos) en raíz, `client/` y `server/`, y documentar arquitectura, variables y comandos en `README.md`.

### Paso 2: Activar Rules Permanentes en el Workspace
Copiar las plantillas de `./assets/rules-template/` a `.agents/rules/` en la raíz del proyecto generado:
- [dy-seguridad-y-env.md](./assets/rules-template/dy-seguridad-y-env.md) -> `.agents/rules/dy-seguridad-y-env.md`
- [dy-frontend-ux.md](./assets/rules-template/dy-frontend-ux.md) -> `.agents/rules/dy-frontend-ux.md`
- [dy-backend-qa.md](./assets/rules-template/dy-backend-qa.md) -> `.agents/rules/dy-backend-qa.md`

### Paso 3: Backend y Seguridad (`@don-yeyo/security-kit`)
Leer [Seguridad y Backend](./references/seguridad-y-backend.md) y configurar:
- `@don-yeyo/security-kit` fijado a tag (`#v1.1.0`), `createEntraAuthMiddleware`, `requireRole` / `requireRoleOn`, `createStrictCorsOptions()`, `getTlsConfig()`, `redactSensitiveData`.
- Cero fallbacks hardcodeados, cero `X-User-Email`, cero `cors()` abierto, cero logs crudos de `req.body`.
- Validación de payloads con `zod`, consultas SQL parametrizadas y capa Repository desacoplada (`Mysql*Repository` / `Memory*Repository`).
- Si corresponde: Netlify handler (`netlify/functions/api.js`) con parseo seguro de `Buffer`/Base64, SMTP y Web Push.

### Paso 4: Frontend, UX Corporativa, Tema y PWA
Leer [UX y Diseño](./references/ux-y-diseno.md) y configurar:
- Copiar el set oficial de branding Don Yeyo desde `./assets/branding/` (`logo.png`, `favicon.ico`, `favicon.svg`, `icons/icon-192x192.png`, `icons/icon-512x512.png`) hacia `client/public/` (sin `vite.svg` residual).
- `ThemeContext.jsx` con clave `localStorage` `dy_theme`, detección `prefers-color-scheme` y tokens Don Yeyo (`.dark-theme`).
- Pantalla de Login estándar con `LoginScreen` (`@don-yeyo/security-kit/login` + `@don-yeyo/security-kit/login.css`), estética idéntica a `dy_control_ingresos_egresos`.
- `Header` + `Drawer` categorizado con RBAC y visualización de versión (`__APP_VERSION__` desde `package.json`): botón de cierre circular `.mode-toggle` (`<X size={20} />`), scrollbar estilizado acorde a la app, y footer al pie en flujo normal (**no** `fixed`/`sticky`/`absolute`) con separación notoria respecto a los ítems del menú.
- Modales y `Drawer` con `backdrop-filter: blur(...)` y `useBodyScrollLock` compartido (bloqueo de scroll del fondo mientras haya un Drawer o Modal abierto, con contador para overlays anidados). Modales con `createPortal(..., document.body)`.
- `ConfirmModal`, `AlertModal` y `PromptModal` propios en reemplazo total de `alert`/`confirm`/`prompt`.
- Contenedores `.table-container` y breakpoints `<= 768px` / `<= 480px` para mobile.
- `vite-plugin-pwa` (`injectManifest`) copiando [sw.js](./assets/project-templates/sw.js) a `client/src/sw.js` + `UpdatePrompt.jsx`.

### Paso 5: QA, Docker y CI/CD
Leer [QA, Docker y CI/CD](./references/qa-docker-cicd.md) y copiar según corresponda:
- [playwright.config.js](./assets/project-templates/playwright.config.js) -> `client/playwright.config.js` + `client/e2e/fixtures/mockApi.js` (desktop + mobile `Pixel 5`).
- [ci.yml](./assets/project-templates/ci.yml) -> `.github/workflows/ci.yml` (`check:secrets`, `lint`, `test:unit`, Playwright + artifact, `build`).
- Si usa contenedores: [Dockerfile.api](./assets/project-templates/Dockerfile.api) y [docker-compose.yml](./assets/project-templates/docker-compose.yml) (100% parametrizado, `USER node`, `HEALTHCHECK`).

---

## 5. Checklist de Validación Antes de Entregar

- [ ] `@don-yeyo/security-kit` (`#v1.1.0`) instalado y usado en backend (`createEntraAuthMiddleware`, `createStrictCorsOptions`, `getTlsConfig`) y frontend (`attachBearerInterceptor`, `LoginScreen`).
- [ ] Cero secretos hardcodeados, cero `X-User-Email`, cero `rejectUnauthorized: false` en producción y cero `VITE_*` con claves privadas.
- [ ] `.gitignore`, `README.md` raíz y `.env.template` (raíz, `client/`, `server/`) actualizados y sin `.env` trackeados (`npm run check:secrets` en verde).
- [ ] Rules copiadas a `.agents/rules/` del proyecto.
- [ ] Drawer (footer no fijo/sticky al pie con separación notoria, scrollbar estilizado, cierre circular `.mode-toggle` con `<X size={20} />`) y Modales con `backdrop-filter: blur(...)` + body scroll lock compartido (`html`/`body`); cero `alert`/`confirm`/`prompt` nativos en `client/src/`.
- [ ] Pantalla de Login estándar (`LoginScreen` + `login.css`), modo claro/oscuro persistido (`dy_theme`), versión `__APP_VERSION__` visible en UI, assets oficiales de logo/favicons completos en `client/public/` y tablas usables en mobile (`390px`).
- [ ] `npm run lint`, tests unitarios, Playwright E2E (`npm run test:e2e`) y `npm run build --prefix client` ejecutados y pasando.

---

## 6. Pendiente de Estandarizar / Por Definir por Arquitectura

1. **ORM agnóstico de base de datos**: usar temporalmente el patrón Repository (`Mysql*` / `Memory*`) mientras se define el ORM oficial (ej. Prisma o Drizzle).
2. **Servicio imperativo de diálogos (`DialogContext` / `useDialog`)** + regla ESLint `no-alert` bloqueante en todos los proyectos.
3. **Componente estándar `<ResponsiveTable>`** con vista automática en tarjetas (*cards*) para `< 640px`.
4. **Runner único de tests unitarios y TypeScript** (`node --test` vs Jest/Vitest y `tsc --noEmit`).
5. **Script anti-FOUC de tema** en `client/index.html` antes del montaje de React.
