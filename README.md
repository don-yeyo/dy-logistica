# Don Yeyo S.A. - Portal Logístico y App Móvil para Choferes V2.0 (`DY-LOGISTICA-APP`)

Plataforma logística integral para **Don Yeyo S.A.** conectada a **`Gestion_Logistica`** (AWS RDS MySQL 8.x), refactorizada según la **Especificación Funcional App Choferes V2.0** (`docs/Especificacion Funcional app Choferes V2.0.docx`).

> **Aislamiento total respecto a v1:** Toda la estructura de datos nueva se crea y opera bajo un prefijo parametrizable (`DB_TABLE_PREFIX`, por defecto **`v2_`**), permitiendo convivir con la versión v1 (`main`) en la misma base de datos sin modificar ni borrar ninguna tabla ni vista anterior.
>
> **Despliegue paralelo V2.0 (rama `refactor`):** `https://dy-logistica2.netlify.app/`

---

## 🚀 Arquitectura Funcional V2.0

### 1. App Móvil PWA para Choferes (rol `chofer`)
Flujo encadenado de **5 pasos**: **Inicio (`Hojas de Ruta`) → Lugares (`Lugar de Entrega`) → Novedades / Retornables / Firmas**.

* **4.2.1 Novedades (`NovedadesPage.jsx`)**:
  - Unifica las antiguas pantallas de *Entregas* y *Devoluciones*.
  - Agrupa clientes por lugar de entrega (incluidos en la etapa + clientes externos que el chofer puede agregar desde todos los activos de `ORGANIZACION`).
  - Permite **escanear códigos EAN-13 / MTX** (`BarcodeScanner`), usar buscador predictivo (`ProductCombobox`), ajustar cantidades y elegir motivos desde `v2_MOTIVOS_NOVEDADES` (priorizando `MOTIVO_DIFERENCIA.TipoNovedad` cuando el ERP lo complete).
  - **Lógica condicional por tipo de motivo**:
    - `ENTREGA o DEVOLUCION`: obliga a elegir entre **`Entrega actual`** o **`Devolución de entregas anteriores`**.
    - `ENTREGA` (o `Entrega actual`): vincula automáticamente `Operacionitemid_remito` si existe 1 coincidencia en `HOJA_RUTA_ITEM_REMITO`, o pide seleccionar remito si hay múltiples.
    - `DEVOLUCION` (o `Devolución de entregas anteriores`): limpia cualquier remito asociado.
- **4.2.3 Retornables (`RetornablesPage.jsx`)**:
  - Registra **Cajones** (`Productoid = 2026`, env `RETORNABLE_PRODUCT_ID_CAJONES`) y **Pallets** (`Productoid = 3871`, env `RETORNABLE_PRODUCT_ID_PALLETS`).
  - Persiste **2 cabeceras separadas** (*Entrega* `tipo = 1` y *Devolución* `tipo = 2`) en `v2_REMITO_CAJONES` y sus ítems en `v2_REMITO_CAJONES_ITEMS`, dejando `id_transaccion_remito`, `numero`, `cantidad` y `cantidad_check_sector_cajones` en `NULL` (listo para integración Finnegans).
- **4.2.4 Firmas de Remitos con GPS (`FirmasPage.jsx`)**:
  - Listado por **Lugar de Entrega → Cliente** con botón **Fotografiar**.
  - Antes de abrir la cámara solicita obligatoriamente indicar **quién firmó** (`Cliente`, `Distribuidor` o `Ambas firmas`) y permite **escanear el código de barras del remito**, elegirlo de la etapa o ingresarlo manualmente.
  - Captura **foto comprimida** (subida a **SharePoint** vía Power Automate) + **geolocalización GPS (`Latitud`, `Longitud` `DECIMAL(8,6)`)** en `v2_REMITOS_FIRMADOS`.
  - Admite **múltiples imágenes por etapa e incluso del mismo remito**, visualización en lightbox (proxy firmado HMAC+TTL `/api/remitos/firmas/:firmaId/imagen`), **cambio de firmante** (`PATCH`) y **eliminación** (`DELETE`, más borrado remoto opcional vía `POWERAUTOMATE_DELETE_URL`).
- **Modo Offline / PWA (`IndexedDB` v4 + Workbox)**:
  - Caché local de hojas de ruta, lugares, novedades, retornables y firmas.
  - Cola unificada `pending_controls` con sincronización automática al volver la conectividad (incluye subida diferida de fotos pendientes `firma_v2` a SharePoint antes de insertar en `v2_REMITOS_FIRMADOS`).
  - Borradores locales (`draftStorage.js`), botón flotante global `SaveFab` y recordatorio por inactividad (`VITE_UNSAVED_REMINDER_SECONDS`).

### 2. Gestor de Escritorio (`sysadmin` y `logistica`)
* **Dashboard V2.0**: KPIs de hojas de ruta activas, novedades (entregas vs devoluciones), balance de **cajones** y **pallets**, total de fotos de remitos firmados y usuarios activos.
* **Hojas de Ruta**: listado paginado y detalle modal con pestañas de **Novedades**, **Retornables (Cajones + Pallets)** y **Firmas (miniatura con lightbox + coordenadas GPS)**.
* **Novedades & Motivos**: listado paginado de `v2_HOJA_RUTA_NOVEDADES` + pestaña **Clasificación de Motivos** para editar `tipo_novedad` en `v2_MOTIVOS_NOVEDADES` (`ENTREGA`, `DEVOLUCION`, `ENTREGA o DEVOLUCION`, `NO APLICA`). Los motivos clasificados como `NO APLICA` se ocultan en la app móvil de choferes y no pueden utilizarse al guardar novedades.
* **Retornables**: balance paginado de Cajones y Pallets con filtro *"Solo con diferencia"*.
* **Usuarios y Roles** (`APP_USUARIOS`) y **Auditoría DB** (`AUDITORIA`, solo `sysadmin`, incluyendo los 15 triggers `v2_*`).
* **Responsive Mobile (`<= 960px`)**: todas las grillas del panel de gestión se convierten automáticamente en cards apiladas con los nombres de columna como labels y toolbar de acciones en el pie de cada card (sin scroll horizontal).

---

## 🗄️ Estructura de Base de Datos V2.0 (`DB_TABLE_PREFIX=v2_`)

Ejecutar una sola vez de forma idempotente:
```bash
node server/setup_v2_schema.js
```
Script SQL de referencia: [`docs/v2_schema.sql`](docs/v2_schema.sql).

| Objeto | Tipo | Descripción |
| :--- | :--- | :--- |
| `v2_MOTIVOS_NOVEDADES` | Tabla | Clasificación editable de los 22 motivos reales de `MOTIVO_DIFERENCIA` |
| `v2_HOJA_RUTA_NOVEDADES` | Tabla | Novedades con `AUTO_INCREMENT`, `Id_etapa VARCHAR(45)`, `Id_cliente` y vínculo opcional a remito |
| `v2_REMITO_CAJONES` | Tabla | Cabeceras separadas Entrega / Devolución por etapa y cliente (`id_etapa VARCHAR(45)`) |
| `v2_REMITO_CAJONES_ITEMS` | Tabla | Ítems retornables con `Productoid` (`2026` Cajones / `3871` Pallets) |
| `v2_REMITOS_FIRMADOS` | Tabla | Múltiples fotos por etapa/remito, GPS (`Latitud`, `Longitud`), `Url_imagen VARCHAR(500)` y SharePoint |
| `v2_NOVEDADES_X_ETAPA` | Vista | Consulta enriquecida de novedades con cliente, producto, motivo y remito |
| `v2_REMITOS_CAJONES_X_ETAPA` | Vista | Consulta enriquecida de retornables por etapa |
| `v2_REMITOS_FIRMADOS_X_ETAPA` | Vista | Consulta enriquecida de firmas por etapa |

*(Además se crean 15 triggers de auditoría `AFTER INSERT/UPDATE/DELETE` hacia `AUDITORIA`.)*

---

## ⚙️ Variables de Entorno

### Backend (`server/.env`) — plantillas en [`server/.env.template`](server/.env.template)
| Variable | Ejemplo / Descripción |
| :--- | :--- |
| `DB_TABLE_PREFIX` | `v2_` — prefijo para aislar tablas/vistas V2.0 en `Gestion_Logistica` |
| `RETORNABLE_PRODUCT_ID_CAJONES` | `2026` — `Productoid` de cajones en `PRODUCTO` |
| `RETORNABLE_PRODUCT_ID_PALLETS` | `3871` — `Productoid` de pallets en `PRODUCTO` |
| `REMITO_V2_URL_MAX_LEN` | `500` — longitud máxima permitida para URLs de imágenes |
| `POWERAUTOMATE_DELETE_URL` | *(Opcional)* flujo Power Automate para borrar archivos en SharePoint al eliminar firmas |
| `CAJONES_TIPO_ENTREGA` / `CAJONES_TIPO_DEVOLUCION` | `1` / `2` |
| `NODE_ENV=production`, `CORS_ALLOWED_ORIGINS` | Orígenes CORS permitidos separados por coma (sin `*`) |
| `ALLOWED_EMAIL_DOMAIN` | `donyeyo.com.ar` — dominio corporativo permitido para tokens Entra ID |
| `ALLOW_DEV_MOCK_AUTH` | `false` en producción (`true` solo en desarrollo local) |
| `ALLOW_SYSADMIN_IMPERSONATION` | `true` durante testing para permitir simulación server-side solo a `sysadmin` verificado por Entra ID |
| `DB_SSL_PROFILE` | `Amazon RDS` — perfil TLS oficial para AWS RDS MySQL (sin `rejectUnauthorized: false`) |
| `SMTP_TLS_REJECT_UNAUTHORIZED` | `1` — verificación TLS estricta en SMTP (siempre estricta en producción) |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL`, `DB_CONNECTION_LIMIT` | Conexión a AWS RDS `Gestion_Logistica` |
| `ALLOW_UNASSIGNED_HR_FALLBACK` | `false` en producción |
| `API_SECRET_KEY` | Secreto HMAC para firmar enlaces temporales `/api/remitos/firmas/:firmaId/imagen` |
| `AZURE_AD_TENANT_ID`, `AZURE_AD_CLIENT_ID`, `AZURE_AD_CLIENT_SECRET` | Credenciales Microsoft Entra ID |
| `ENABLE_SHAREPOINT_UPLOAD`, `POWERAUTOMATE_URL`, `POWERAUTOMATE_DOWNLOAD_URL`, `POWERAUTOMATE_DOWNLOAD_METHOD`, `SHAREPOINT_FQDN`, `SHAREPOINT_FOLDER_PATH`, `SHAREPOINT_ALLOW_INSECURE_TLS` | Integración SharePoint / Power Automate |
| `SUGERENCIAS_EMAILS_DESTINO`, `ALERTA_SMTP_*`, `SMTP_*`, `EMAIL_TEST_MODE`, `EMAIL_TEST_RECIPIENT`, `EMAIL_LOGO_URL` | Envío de correos SMTP |

### Frontend (`client/.env`) — plantillas en [`client/.env.template`](client/.env.template)
| Variable | Ejemplo / Descripción |
| :--- | :--- |
| `VITE_API_URL` | `/api` |
| `VITE_AZURE_AD_CLIENT_ID`, `VITE_AZURE_AD_TENANT_ID`, `VITE_AZURE_AD_REDIRECT_URI` | SSO Entra ID (`https://dy-logistica2.netlify.app` en producción V2) |
| `VITE_MOCK_AUTH`, `VITE_ENABLE_USER_IMPERSONATION` | `false` en producción |
| `VITE_LOCAL_BYPASS_EMAIL` | *(Opcional)* email de bypass directo solo en `localhost` en modo desarrollo (`vite dev`); ignorado en producción y en tests E2E |
| `VITE_ALLOW_SYSADMIN_IMPERSONATION` | `true` durante testing para permitir que usuarios `sysadmin` simulen otros usuarios y vuelvan a su cuenta; poner `false` al cerrar pruebas |
| `VITE_GEO_TIMEOUT_MS` | `8000` — timeout en ms para captura GPS en `FirmasPage` |
| `VITE_ADMIN_PAGE_SIZE`, `VITE_UNSAVED_REMINDER_SECONDS`, `VITE_API_TIMEOUT_MS` | Paginación, recordatorio y timeout HTTP |
| `VITE_ADMIN_UI_SCALE` | `0.8` — escala visual (80%) del Gestor de Escritorio (`sysadmin` / `logistica`) en pantallas de escritorio (`>= 961px`) para ampliar el área de visión |
| `VITE_APP_TITLE`, `VITE_ENABLE_VERSION_CHECK`, `VITE_VERSION_CHECK_INTERVAL` | Título visible y chequeo periódico de actualizaciones PWA (`injectManifest` + `UpdatePrompt`) |
| `VITE_IMAGE_COMPRESSION_QUALITY`, `VITE_IMAGE_MAX_WIDTH`, `VITE_IMAGE_MAX_HEIGHT` | Compresión de fotos en cliente |

---

## 🔌 Endpoints Principales V2.0

### App Móvil (`/api/hojas-ruta`, `/api/remitos`)
* `GET /api/hojas-ruta` — Hojas de ruta asignadas (`HOJAS_DE_RUTA_A_ENTREGAR`).
* `GET /api/hojas-ruta/:transaccionId/lugares` — Lugares con contadores V2 (`total_novedades`, `total_retornables`, `total_firmas`).
* `GET /api/hojas-ruta/:transaccionId/novedades?lugar=...` y `POST /api/hojas-ruta/:transaccionId/novedades`
* `GET /api/hojas-ruta/:transaccionId/retornables?lugar=...` y `POST /api/hojas-ruta/:transaccionId/retornables` *(alias `/cajones`)*
* `GET /api/remitos/buscar` — Búsqueda de remito por código de barras / `Id_transaccion_remito`.
* `POST /api/remitos/upload-foto` — Sube foto a SharePoint y disco local.
* `GET /api/remitos/firmas-etapa/:transaccionId?lugar=...` — Etapas, remitos disponibles y fotos registradas.
* `POST /api/remitos/firmas` — Registra nueva foto con GPS y firmantes.
* `PATCH /api/remitos/firmas/:firmaId` — Cambia quién firmó y/o remito asociado.
* `DELETE /api/remitos/firmas/:firmaId` — Elimina registro y archivo (local / SharePoint opcional).
* `GET /api/remitos/firmas/:firmaId/imagen?exp=...&sig=...` — Proxy firmado HMAC + TTL (sin header custom).
* `POST /api/remitos/sync-offline` — Sincroniza lote de firmas capturadas offline.

### Gestor de Escritorio (`/api/admin`)
* `GET /api/admin/dashboard`
* `GET /api/admin/hojas-ruta` y `GET /api/admin/hojas-ruta/:transaccionId`
* `GET /api/admin/novedades` *(alias `/devoluciones`)*
* `GET /api/admin/motivos-novedades` y `PUT /api/admin/motivos-novedades/:codigo`
* `GET /api/admin/retornables` *(alias `/cajones`)*
* `GET/POST/PUT/DELETE /api/admin/usuarios`, `GET /api/admin/organizaciones`, `GET /api/admin/auditoria` *(solo `sysadmin`)*

---

## 🧪 Testing y Desarrollo

```bash
npm run install-all
npm run dev              # Frontend http://localhost:3000 + Backend http://localhost:5000
npm run check:secrets    # Verifica archivos prohibidos y credenciales en Git
npm run lint             # ESLint 9 en client/src (prohíbe alert/confirm/prompt)
npm run test:ci          # check:secrets + lint + Jest (>=85%) + Playwright (desktop + Pixel 5) + build
npm run build --prefix client
```

> **Estándares `@don-yeyo/security-kit#v1.1.0`:** autenticación Entra ID JWKS RS256 (`createEntraAuthMiddleware` + `attachBearerInterceptor`), `LoginScreen` corporativo, CORS estricto (`createStrictCorsOptions`), TLS estricto (`getTlsConfig` / perfil `'Amazon RDS'`), redacción de logs (`redactSensitiveData`), validación `zod`, modales propios (`ConfirmModal`/`AlertModal`) con `useBodyScrollLock`, PWA `injectManifest` (`src/sw.js` + `UpdatePrompt`), y versión `__APP_VERSION__` inyectada desde `package.json`.

El hook [`.githooks/pre-push`](.githooks/pre-push) ejecuta `npm run test:ci` antes de cada `git push`.
