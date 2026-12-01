# Don Yeyo S.A. - Portal Logístico y App Móvil para Choferes (DY-LOGISTICA-APP)

Plataforma logística integral para **Don Yeyo S.A.** conectada directamente a la base de datos real del ERP (**`Gestion_Logistica`**), compuesta por:

1. **Gestor de Escritorio** (`sysadmin` y `logistica`):
   - **Dashboard operativo** con KPIs de hojas de ruta activas, entregas confirmadas, diferencias/faltantes, devoluciones, balance de cajones y usuarios activos.
   - **Seguimiento de Hojas de Ruta, Devoluciones/Faltantes y Control de Cajones** (excluyendo firma de remitos, gestionada en otro aplicativo).
   - **Gestión de Usuarios, Roles y Mapeo ERP** (`APP_USUARIOS` vinculado a `ORGANIZACION.Organizacionid`): un `sysadmin` gestiona todos los roles (`sysadmin`, `logistica`, `chofer`); `logistica` gestiona únicamente usuarios `chofer`.
   - **Auditoría DB (Triggers MySQL)** (exclusivo `sysadmin`): bitácora completa (`AUDITORIA`) de `INSERT`, `UPDATE` y `DELETE` sobre las tablas operativas clave.
   - *(Próximo módulo)*: bandeja de devoluciones y faltantes preparada como insumo para la generación de solicitudes de **Notas de Crédito** por Logística.

2. **App Móvil PWA para Choferes** (exclusiva rol `chofer`):
   - **Proceso encadenado por Lugar de Entrega**: flujo guiado en pasos (**Paso 1: Hoja de Ruta** en `Inicio` → **Paso 2: Lugar de Entrega** en `Lugares` → **Paso 3+: Entregas / Devoluciones / Cajones y Pallets / Remitos**). Al elegir hoja de ruta salta automáticamente a `Lugares`; una vez elegido el lugar se habilitan las secciones operativas y salta a `Entregas`. El header unificado (`HojaRutaHeader`) muestra la Hoja de Ruta, **Transporte**, **Camión**, **Acoplado** y el **Lugar activo** con acceso directo a cambiarlo.
   - **Barra inferior interactiva y avisos visuales**: navegación de 6 módulos (`Inicio`, `Lugares`, `Entregas`, `Devol.`, `Cajones`, `Remitos`) con bloqueo progresivo hasta definir Hoja de Ruta y Lugar, e indicador circular rojo sobre las secciones (y lugares en `LugaresPage`) que tienen cambios locales pendientes de confirmar.
   - **Entregas consolidadas por producto**: listado único agrupado por `Productoid` para el lugar seleccionado (sumando los remitidos de todos sus remitos sin necesidad de desplegar remito por remito), prellenado de `Entregado = Remitido`, controles `-`/`+` con autoselección y color diferenciado. Persiste el consolidado en `APP_ENTREGAS_LUGAR` y distribuye las cantidades en `HOJA_RUTA_ITEM_REMITO` en lotes (`DB_BULK_UPDATE_CHUNK_SIZE`).
   - **Devoluciones (Etapa 1 - Flujo Unificado)**: registro maestro-detalle filtrado por el lugar de entrega seleccionado (`REMITO_DEVOLUCIONES`, `REMITO_DEVOLUCIONES_ITEMS`) para todos los clientes sin bifurcaciones especiales, priorizando el **escaneo ágil de código de barras (MTX)** con cámara (`BarcodeScanner`), buscador predictivo estricto (`ProductCombobox`), controles `-`/`+`, motivos obligatorios ordenados alfabéticamente, interruptor **"Con retorno del producto" / "Sin retorno del producto"**, y **envío automático de comprobante digital por email** al cliente (con soporte `DEVOLUCIONES_EMAIL_BCC` y redirección segura en `EMAIL_TEST_MODE`).
   - **Cajones y Pallets**: control filtrado por clientes del lugar seleccionado con selector acotado a los clientes habituales del chofer en ese lugar (o carga manual), seguimiento paralelo de **Cajones** (`ENTREGADOS` / `DEVUELTOS`) y **Pallets** (`ENTREGADOS` / `DEVUELTOS`), observaciones y persistencia en `APP_CAJONES_PALLETS` (con sincronización no bloqueante hacia `REMITO_CAJONES`).
   - **Remitos (*Camera-First*, sin ejemplares y con múltiples evidencias)**: requiere haber seleccionado Hoja de Ruta y Lugar de Entrega para preservar trazabilidad/auditoría y abre directamente el **escáner 1D por cámara** (`ScanHome`) con acceso secundario a **`Ver pendientes`** (`RemitosList`). Permite levantar cualquier remito activo aunque pertenezca a otro recorrido/chofer, elimina la selección de ejemplares (*Original / Duplicado / Triplicado*), permite marcar múltiples firmantes (**`Firma Cliente`** y/o **`Firma Distribuidor / Intermediario`**) y cargar **hasta `REMITO_MAX_EVIDENCIAS` (por defecto 4) evidencias por remito** mediante cards táctiles limpias donde cada evidencia asocia **foto del remito físico + firma digital a pantalla completa + DNI numérico y aclaración**. Soporta re-escaneo para sumar la firma faltante o agregar evidencias.
   - **Borradores persistentes, Guardado Global y Recordatorio**: memoria local en `localStorage` (`draftStorage.js`) segmentada por chofer, hoja de ruta y lugar de entrega para mantener acordeones y ediciones entre pantallas; botón flotante azul único (`SaveFab`) visible en todas las pantallas cuando hay modificaciones pendientes; modal bloqueante con spinner durante el guardado; y modal recordatorio automático tras `VITE_UNSAVED_REMINDER_SECONDS` segundos continuos sin actividad del usuario (mouse, teclado, clics, taps o scroll) mientras existan cambios sin confirmar, sobre toda la pantalla y con bloqueo de scroll del fondo.
   - **Sugerencias de mejoras del sistema**: accesible desde el **Drawer** y desde el **menú desplegable del avatar** (tanto en la App Móvil como en el Gestor de Escritorio) para enviar propuestas o reportes directamente por correo SMTP (`SUGERENCIAS_EMAILS_DESTINO`) con respaldo en `APP_SUGERENCIAS`.
   - **Modo Offline completo con respaldo ante fallos de red**: almacenamiento en IndexedDB (`idb`) por combinación `(hoja de ruta, lugar de entrega)` tanto cuando el teléfono está sin señal como ante cortes/timeouts contra el servidor, con sincronización automática al recuperar conectividad.

> 📖 **Manual para Choferes**: Consultá la guía ilustrada paso a paso en [`manual_de_usuario_chofer.md`](manual_de_usuario_chofer.md).

---

## 🔐 Autenticación SSO y Roles (RBAC)

* **Login exclusivo con Microsoft 365 (Entra ID)**: mediante `@azure/msal-browser` (`loginPopup`). Si el token corporativo en caché sigue vigente (`acquireTokenSilent`), la sesión se restaura automáticamente sin volver a pedir credenciales.
* **Roles**:
  * `sysadmin`: acceso total al Gestor de Escritorio (incluyendo Auditoría DB y alta de cualquier rol). No accede a la App Mobile ni a endpoints de choferes (para pruebas en gestación puede usar el bypass de simulación de usuario).
  * `logistica`: acceso al Gestor de Escritorio (Dashboard, seguimiento de Hojas de Ruta, Devoluciones/Faltantes, Cajones) y gestión exclusiva de usuarios con rol `chofer`. Tampoco accede a la App Mobile.
  * `chofer`: acceso exclusivo a la App Mobile PWA con sus hojas de ruta filtradas según su `organizacion_id` mapeado en `APP_USUARIOS` y la ventana temporal `HOJAS_RUTA_DIAS_ATRAS` / `HOJAS_RUTA_DIAS_ADELANTE`.

---

## 📁 Estructura del Monorepo

```
dy_logistica_app/
├── package.json               # Scripts globales con concurrently
├── .gitignore                 # Reglas Git para Node, Vite y entornos
├── netlify.toml               # Configuración de despliegue Netlify + Functions
├── README.md                  # Documentación técnica del proyecto
├── manual_de_usuario_chofer.md # Manual ilustrado paso a paso para choferes (con capturas)
├── schema.sql                 # Script SQL histórico de referencia
├── docs/
│   ├── manual_usuario.md           # Base de conocimiento para el Chatbot de Ayuda
│   ├── img/chofer/                 # Capturas de pantalla de la App Móvil Chofer
│   ├── Especificacion Funcional app Choferes.docx
│   ├── dba_gestion_logistica_ajustes.sql          # Ajustes pendientes sugeridos al DBA
│   └── dba_gestion_logistica_auditoria_triggers.sql # DDL de AUDITORIA y triggers
├── netlify/functions/api.js   # Wrapper serverless para Express API
├── client/                    # Frontend React 18 + Vite + PWA
│   ├── package.json
│   ├── vite.config.js         # Configuración Vite + VitePWA
│   ├── .env.template          # Plantilla de entorno del Frontend
│   └── src/
│       ├── index.css          # Estilos PWA Mobile + Gestor de Escritorio + dark-theme
│       ├── App.jsx            # Ruteo por rol, FAB global, modales de guardado/recordatorio
│       ├── config/
│       │   ├── AuthContext.jsx # SSO Microsoft + acquireTokenSilent + Sync Offline
│       │   ├── ThemeContext.jsx
│       │   ├── msalConfig.js
│       │   └── remitosConfig.js # Reglas configurables de foto/firma/DNI en Remitos
│       ├── components/        # HojaRutaHeader, BottomNav, SaveFab, ProductCombobox, SignaturePad, etc.
│       ├── pages/             # Páginas PWA Mobile (LugaresPage, EntregasPage, etc.) + Login SSO
│       ├── pages/admin/       # Gestor de Escritorio (Dashboard, Seguimiento, Usuarios, Auditoría)
│       │   ├── AdminLayout.jsx
│       │   ├── AdminDashboard.jsx
│       │   ├── AdminHojasRuta.jsx
│       │   ├── AdminDevoluciones.jsx
│       │   ├── AdminCajones.jsx
│       │   ├── AdminUsuarios.jsx
│       │   └── AdminAuditoria.jsx
│       └── services/
│           ├── api.js
│           ├── draftStorage.js # Persistencia local por chofer/HR/lugar de entrega
│           ├── draftSaver.js   # Guardado global unificado y fallback offline
│           ├── imageCompressor.js
│           └── offlineStorage.js
└── server/                    # Backend API Express.js
    ├── package.json
    ├── .env.template
    ├── index.js
    ├── app.js
    ├── setup_glog_app.js      # Crea tablas APP_* (incluso ENTREGAS_LUGAR, CAJONES_PALLETS, SUGERENCIAS) y 34 triggers
    ├── config/db.js           # Pool único a Gestion_Logistica + withAuditConnection
    ├── middlewares/
    │   ├── authMiddleware.js  # Resolución de usuario y requireRole()
    │   └── uploadMiddleware.js
    ├── services/
    │   ├── sharepointService.js
    │   └── emailService.js    # Envío de correos SMTP para sugerencias de mejoras
    ├── controllers/
    │   ├── authController.js
    │   ├── hojasRutaController.js
    │   ├── remitosController.js
    │   ├── sugerenciasController.js
    │   └── adminController.js # Endpoints del Gestor de Escritorio (/api/admin/*)
    └── routes/
        ├── authRoutes.js
        ├── hojasRutaRoutes.js
        ├── remitosRoutes.js
        ├── sugerenciasRoutes.js
        └── adminRoutes.js
```

---

## 🛠️ Instalación y Puesta en Marcha

### 1. Requisitos Previos
* Node.js v18 o superior.
* Acceso a MySQL 8.x / AWS RDS **`Gestion_Logistica`**. *(La conexión anterior a `Firma_de_remitos` fue deprecada).*

### 2. Instalación de Dependencias
```bash
npm run install-all
```

### 3. Inicialización de Tablas de App y Triggers de Auditoría
Ejecutar una única vez (idempotente) el script de configuración en `Gestion_Logistica`, que crea `APP_USUARIOS`, `AUDITORIA`, `APP_REMITO_EJEMPLARES`, `APP_ENTREGAS_LUGAR`, `APP_CAJONES_PALLETS`, `APP_SUGERENCIAS` y los **34 triggers** (`AFTER INSERT/UPDATE/DELETE`) sobre `APP_USUARIOS`, `APP_REMITO_EJEMPLARES`, `APP_ENTREGAS_LUGAR`, `APP_CAJONES_PALLETS`, `APP_SUGERENCIAS`, `HOJA_RUTA_ITEM_REMITO`, `REMITO_DEVOLUCIONES`, `REMITO_DEVOLUCIONES_ITEMS`, `REMITO_CAJONES`, `REMITO_CAJONES_ITEMS`, `REMITOS_FIRMADOS` y `REMITO`:
```bash
node server/setup_glog_app.js
```
> Nota: El script SQL completo de auditoría y triggers también está disponible para el DBA en [`docs/dba_gestion_logistica_auditoria_triggers.sql`](file:///c:/Users/gabrielt/Documents/Proyectos/Logistica/dy_logistica_app/docs/dba_gestion_logistica_auditoria_triggers.sql), y los ajustes opcionales sobre tablas ERP existentes en [`docs/dba_gestion_logistica_ajustes.sql`](file:///c:/Users/gabrielt/Documents/Proyectos/Logistica/dy_logistica_app/docs/dba_gestion_logistica_ajustes.sql).

### 4. Variables de Entorno

#### Backend (`server/.env`)
| Variable | Ejemplo / Descripción |
| :--- | :--- |
| `NODE_ENV` | `development` / `production` |
| `PORT` | `5000` |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL`, `DB_CONNECTION_LIMIT` | Conexión única a MySQL / AWS RDS **`Gestion_Logistica`** |
| `DB_BULK_UPDATE_CHUNK_SIZE` | Cantidad máxima de ítems por `UPDATE` masivo en lote hacia AWS RDS (`200`) |
| `ALLOW_UNASSIGNED_HR_FALLBACK` | `true` en dev / `false` en producción |
| `CAJONES_TIPO_ENTREGA`, `CAJONES_TIPO_DEVOLUCION` | Códigos numéricos de `REMITO_CAJONES.tipo` (`1` entrega, `2` devolución) |
| `MAX_VIAJES_HISTORICOS_DEFAULT` | `4` (cantidad histórica de remitos) |
| `MAX_HOJAS_RUTA_LIST` | `20` (cantidad máxima de hojas de ruta en app móvil) |
| `HOJAS_RUTA_DIAS_ATRAS`, `HOJAS_RUTA_DIAS_ADELANTE` | Ventana de días hacia atrás (`1`) y adelante (`1`) respecto de hoy para listar hojas de ruta al chofer |
| `REMITO_EJEMPLARES_ESPERADOS_DEFAULT` | Configuración legacy en `APP_REMITO_EJEMPLARES` (`2`) |
| `REMITO_REQUIRE_PHOTO`, `REMITO_REQUIRE_SIGNATURE`, `REMITO_REQUIRE_DNI` | Validaciones obligatorias en backend para confirmar remitos (`true`/`false`) |
| `REMITO_MAX_EVIDENCIAS` | Cantidad máxima de pares foto + firma/DNI permitidos por remito (`4`) |
| `REMITO_STORE_PHOTO_PREVIEW_DB`, `REMITO_STORE_SIGNATURE_DB`, `REMITO_PHOTO_PREVIEW_MAX_BYTES`, `REMITO_PHOTO_URL_TTL_SECONDS` | Almacenamiento liviano en MySQL: `false` guarda fotos y firmas únicamente en SharePoint (solo URLs en BD), límite en bytes (`600000`) y TTL en segundos (`3600`) de los enlaces HMAC del proxy de imágenes |
| `REMITOS_LUGAR_DIAS_ATRAS` | Días hacia atrás (`30`) para incluir remitos pendientes de viajes anteriores en el mismo lugar de entrega |
| `CLIENTES_HABITUALES_DIAS_ATRAS` | Días hacia atrás (`180`) para acotar el selector de clientes en Devoluciones y Cajones a los habituales del chofer en ese destino |
| `ADMIN_DEFAULT_PAGE_SIZE`, `ADMIN_MAX_PAGE_SIZE` | Tamaño de página por defecto (`15`) y máximo (`100`) en grillas del Gestor de Escritorio |
| `AZURE_AD_TENANT_ID`, `AZURE_AD_CLIENT_ID`, `AZURE_AD_CLIENT_SECRET` | Credenciales de Microsoft Entra ID (y descarga vía Microsoft Graph) |
| `ENABLE_SHAREPOINT_UPLOAD`, `POWERAUTOMATE_URL`, `SHAREPOINT_FQDN`, `POWERAUTOMATE_DOWNLOAD_URL`, `POWERAUTOMATE_DOWNLOAD_METHOD`, `SHAREPOINT_SITE_HOSTNAME`, `SHAREPOINT_SITE_PATH`, `SHAREPOINT_FOLDER_PATH`, `SHAREPOINT_ALLOW_INSECURE_TLS` | Envío (`{ filename, imagebase64, use_ia: false }`) y recuperación (`{ filename, path }` vía `POST` o `GET`) de fotos desde SharePoint / Power Automate (y TLS local en desarrollo) |
| `SUGERENCIAS_EMAILS_DESTINO` | Lista de emails destino separados por coma para recibir sugerencias de mejora |
| `ENABLE_DEVOLUCIONES_EMAIL`, `DEVOLUCIONES_EMAIL_BCC` | Envío automático de comprobante de devolución al cliente (`true`) y copia oculta interna opcional |
| `ALERTA_SMTP_HOST`, `ALERTA_SMTP_PORT`, `ALERTA_SMTP_USER`, `ALERTA_SMTP_PASSWORD`, `ALERTA_SMTP_NAME`, `ALERTA_SMTP_ENCRYPT` | Servidor SMTP primario para envío de sugerencias y notificaciones internas |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_NAME`, `SMTP_FROM_EMAIL` | Servidor SMTP de respaldo ante fallos del primario |
| `EMAIL_TEST_MODE`, `EMAIL_TEST_RECIPIENT`, `EMAIL_LOGO_URL` | Interceptación segura de correos en pruebas (anula CC/BCC reales y redirige solo a `EMAIL_TEST_RECIPIENT`) y logo HTML |

#### Frontend (`client/.env`)
| Variable | Ejemplo / Descripción |
| :--- | :--- |
| `VITE_API_URL` | `/api` |
| `VITE_AZURE_AD_CLIENT_ID`, `VITE_AZURE_AD_TENANT_ID`, `VITE_AZURE_AD_REDIRECT_URI` | Configuración MSAL Entra ID (`localStorage` cache) |
| `VITE_MOCK_AUTH`, `VITE_ENABLE_USER_IMPERSONATION`, `VITE_DEFAULT_MOCK_EMAIL` | Bypass de SSO y selector rápido de simulación de usuarios en gestación (`false` en producción) |
| `VITE_ADMIN_PAGE_SIZE` | Cantidad inicial de filas por página (`15`) en las grillas del Gestor de Escritorio |
| `VITE_UNSAVED_REMINDER_SECONDS` | Segundos tras cambios locales sin confirmar para mostrar el modal recordatorio al chofer (`60`) |
| `VITE_API_TIMEOUT_MS` | Timeout en milisegundos para peticiones HTTP hacia la API (`30000`) |
| `VITE_IMAGE_COMPRESSION_QUALITY`, `VITE_IMAGE_MAX_WIDTH`, `VITE_IMAGE_MAX_HEIGHT` | Compresión de imágenes JPEG al 70% |
| `VITE_REMITO_REQUIRE_PHOTO`, `VITE_REMITO_REQUIRE_SIGNATURE`, `VITE_REMITO_REQUIRE_DNI` | Controles UI obligatorios en `RemitoDetail` para habilitar `Confirmar / Guardar Remito` (`true`/`false`) |
| `VITE_REMITO_MAX_EVIDENCIAS` | Cantidad máxima de evidencias (`foto + firma + DNI`) por remito en la UI móvil (`4`) |

### 5. Iniciar en Modo Desarrollo
```bash
npm run dev
```
* **Frontend**: `http://localhost:3000`
* **Backend API**: `http://localhost:5000`

---

## 🧪 Testing, Cobertura y Control Pre-Push

El proyecto cuenta con pruebas unitarias (**Jest**) para backend y frontend, pruebas funcionales E2E (**Playwright**), un umbral obligatorio de cobertura superior al **85%** y compuerta automática previa al `git push`.

### Comandos Disponibles
* `npm test` / `npm run test:unit` — Ejecuta Jest en backend y frontend validando el umbral mínimo global de cobertura (**85%** en `statements`, `branches`, `functions` y `lines`).
* `npm run test:unit:server` — Ejecuta las suites de API/controladores/servicios/middleware en `server/__tests__/`.
* `npm run test:unit:client` — Ejecuta las suites unitarias del cliente en `client/src/services/__tests__/`.
* `npm run test:e2e` — Ejecuta la suite funcional End-to-End con Playwright (`client/e2e/`). Requiere `npx --prefix client playwright install chromium` la primera vez.
* `npm run test:ci` — Ejecuta el pipeline completo (`test:unit` + `test:e2e`).

### Compuerta Local (`pre-push`) y CI
* **Hook Git local** ([`.githooks/pre-push`](.githooks/pre-push)): configurado mediante `git config core.hooksPath .githooks` (también incluido en `npm run prepare`), bloquea cualquier `git push` si fallan los tests unitarios, los tests E2E o si la cobertura es inferior al 85% en cualquiera de las 4 métricas.
* **GitHub Actions** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)): ejecuta `npm run test:ci` y el build de producción en `push` y `pull_request` sobre `main`.

---

## 🔌 Endpoints Principales de la API

### Autenticación y App Móvil
* `GET /api/auth/me` — Datos del usuario autenticado (`rol`, `organizacion_id`, `codigo_chofer`).
* `GET /api/auth/users` — Listado de usuarios de prueba (solo desarrollo).
* `GET /api/hojas-ruta` — Lista `HOJAS_DE_RUTA_A_ENTREGAR` (filtrada por `organizacion_id` cuando `rol === 'chofer'`).
* `GET /api/hojas-ruta/:transaccionId/lugares` — Lista los lugares de entrega agrupados para una Hoja de Ruta con estado de confirmación y resumen.
* `GET /api/hojas-ruta/:transaccionId/entregas` y `PUT /api/hojas-ruta/:transaccionId/entregas` — Soporta `?lugar=` para listado consolidado por producto (`APP_ENTREGAS_LUGAR`).
* `GET /api/hojas-ruta/:transaccionId/devoluciones` y `POST /api/hojas-ruta/:transaccionId/devoluciones` — Soporta `?lugar=` para filtrar por lugar de entrega.
* `GET /api/hojas-ruta/:transaccionId/cajones` y `POST /api/hojas-ruta/:transaccionId/cajones` — Soporta `?lugar=`, incluye **Cajones + Pallets** (`APP_CAJONES_PALLETS`) y catálogo de clientes.
* `GET /api/remitos/mis-remitos` (soporta `?transaccion_id=&lugar=` incluyendo viajes anteriores pendientes), `GET /api/remitos/buscar`, `PUT /api/remitos/:id/control`, `POST /api/remitos/upload-foto` (sube fotos `FOTO_CAM_CHOFER_*` y firmas `FIRMA_CHOFER_*` vía `?tipo=foto|firma`), `GET /api/remitos/evidencias/:evidenciaId/foto` y `GET /api/remitos/evidencias/:evidenciaId/firma` (proxies firmados HMAC+TTL: disco local -> SharePoint/Power Automate -> fallback BD), `POST /api/remitos/sync-offline` (con subida diferida previa a SharePoint desde la cola offline `IndexedDB`).
* `POST /api/sugerencias` — Registra la sugerencia en `APP_SUGERENCIAS` y envía el correo hacia `SUGERENCIAS_EMAILS_DESTINO`.

### Gestor de Escritorio (`/api/admin`, requiere `sysadmin` o `logistica`, paginado server-side con `page` y `page_size`)
* Incluye menú lateral contraíble, versión tomada dinámicamente de `client/package.json` y menú de usuario en el header derecho mediante avatar circular (con selector de simulación de usuarios cuando `VITE_ENABLE_USER_IMPERSONATION=true`).
* `GET /api/admin/dashboard` — KPIs operativos, avance y resumen reciente.
* `GET /api/admin/hojas-ruta` y `GET /api/admin/hojas-ruta/:transaccionId` — Seguimiento paginado y detallado de entregas, devoluciones y cajones.
* `GET /api/admin/devoluciones` — Consolidado paginado por pestaña (`tab=devoluciones|faltantes`) como insumo para futuras Notas de Crédito.
* `GET /api/admin/cajones` — Balance paginado de cajones con filtro SQL de diferencias (`solo_con_diferencia=true`).
* `GET/POST/PUT/DELETE /api/admin/usuarios` y `GET /api/admin/organizaciones` — Gestión paginada de usuarios con RBAC y mapeo ERP.
* `GET /api/admin/auditoria` *(solo `sysadmin`)* — Bitácora paginada de triggers sobre `AUDITORIA`.
