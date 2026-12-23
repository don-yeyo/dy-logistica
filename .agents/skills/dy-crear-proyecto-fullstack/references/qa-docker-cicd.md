# QA, Testing con Playwright, Docker y CI/CD — Don Yeyo S.A.

Estándar autocontenido de calidad, pruebas funcionales, contenerización e integración continua para aplicaciones fullstack de Don Yeyo S.A.

---

## 1. Tests Funcionales E2E con Playwright

1. Copiar [playwright.config.js](../assets/project-templates/playwright.config.js) a `client/playwright.config.js`.
   - Ejecuta contra `npx vite --mode test --port 4173 --strictPort`.
   - Corre en `chromium` (`Desktop Chrome`) y `mobile-chrome` (`Pixel 5`), con `forbidOnly: !!process.env.CI`, `workers: 1`, `trace: 'on-first-retry'`, `screenshot: 'only-on-failure'` y `video: 'retain-on-failure'`.
2. Ubicar specs en `client/e2e/*.spec.js` y mocks determinísticos en `client/e2e/fixtures/mockApi.js` interceptando `/api/**` con `page.route()` para correr sin BD ni Entra ID real.
3. **Cobertura mínima requerida**:
   - Navegación por `Drawer` y rutas protegidas según rol en desktop y mobile (`Pixel 5`).
   - Apertura/cierre de modales verificando bloqueo de scroll y ausencia de diálogos nativos.
   - Toggle de tema claro/oscuro y persistencia tras recarga.
   - Flujo principal CRUD con validaciones de error y sin desbordamiento horizontal en mobile.

---

## 2. Linters, Typecheck, Tests Unitarios y Build

### Scripts Estándar en `package.json` Raíz
```json
{
  "scripts": {
    "dev": "concurrently \"npm run dev --prefix server\" \"npm run dev --prefix client\"",
    "install-all": "npm install --prefix server && npm install --prefix client",
    "build": "npm run build --prefix client",
    "lint": "npm run lint --prefix client",
    "check:secrets": "node scripts/check-secrets.js",
    "test:unit": "npm run test --prefix server",
    "test:e2e": "npm run test:e2e --prefix client",
    "test:ci": "npm run check:secrets && npm run lint && npm run test:unit && npm run test:e2e && npm run build"
  }
}
```

### Reglas Mínimas de Lint (`client/eslint.config.js`)
Sobre ESLint 9, agregar prohibición explícita de diálogos nativos:
```js
rules: {
  'no-alert': 'error',
  'no-restricted-globals': ['error', 'alert', 'confirm', 'prompt']
}
```

### Tests Unitarios y Typecheck
- **Patrón recomendado para backend**: `node --test` (nativo Node 20+) o Jest + Supertest inyectando `Memory*Repository` vía `set*RepositoryForTests()` para aislar lógica y contratos HTTP sin BD real.
- **Pendiente de estandarizar / por definir**:
  - Unificar el runner de tests unitarios entre proyectos (`node --test` vs Jest/Vitest).
  - Adopción gradual de **TypeScript** (`tsconfig.json` + `tsc --noEmit` en CI) en cliente y servidor.

---

## 3. Docker y `docker-compose.yml`

1. Copiar [Dockerfile.api](../assets/project-templates/Dockerfile.api) y [docker-compose.yml](../assets/project-templates/docker-compose.yml) a la raíz del proyecto cuando se requiera despliegue en contenedores o entorno local reproducible.
2. **Invariantes del contenedor API**:
   - Imagen `node:20-bookworm-slim` con `npm ci --omit=dev`.
   - Ejecución bajo usuario sin privilegios (`USER node`).
   - `HEALTHCHECK` HTTP contra `/api/health`.
3. **Invariantes del `docker-compose.yml`**:
   - **Cero contraseñas hardcodeadas** en el YAML: usar `env_file` (`${APP_ENV_FILE:-./server/.env}`) y variables obligatorias `${MYSQL_ROOT_PASSWORD:?...}` / `${DB_PASS:?...}`.
   - Vincular puertos a `127.0.0.1` cuando haya reverse proxy o túnel.
   - Definir `mem_limit`, `cpus`, `restart: unless-stopped`, `depends_on: condition: service_healthy` y rotación de logs `json-file` (`max-size: "10m"`, `max-file: "3"`).
   - Levantar BD local de desarrollo solo cuando haga falta con: `docker compose --profile local-db up -d`.

---

## 4. Pipeline de CI/CD (GitHub Actions)

Copiar [ci.yml](../assets/project-templates/ci.yml) a `.github/workflows/ci.yml`:
- Ejecuta en `push` y `pull_request` sobre `main` y `master` con Node 20.
- Secuencia obligatoria: `npm run install-all` -> `npm run check:secrets` -> `npm run lint` -> `npm run test:unit` -> `playwright install --with-deps chromium` -> `npm run test:e2e` -> upload de artifact `playwright-report` (`if: always()`, retención 30 días) -> `npm run build`.
- **Pendiente de estandarizar**: incorporar validación automática de `netlify.toml` / deploy previews en el workflow.
