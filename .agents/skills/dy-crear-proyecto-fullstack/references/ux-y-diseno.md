# Guía de UX, Diseño Corporativo, PWA y Responsividad — Don Yeyo S.A.

Estándar visual y de interacción autocontenido para aplicaciones React + Vite de Don Yeyo S.A.

---

## 1. Sistema de Diseño y Tokens CSS (Modo Claro y Oscuro)

Salvo requerimiento explícito, el frontend utiliza **Vanilla CSS modular** con tokens en `client/src/index.css`, tipografía `Inter` e iconografía `lucide-react`.

```css
:root {
  --dy-blue: #0d2c5c;
  --dy-red: #e40521;
  --primary: var(--dy-blue);
  --primary-hover: #1a4b8c;
  --accent: var(--dy-red);
  --background: #f4f4f4;
  --surface: #ffffff;
  --surface-hover: #f1f5f9;
  --text: #0d2c5c;
  --text-muted: #64748b;
  --border: #e2e8f0;
  --success: #10b981;
  --error: #ef4444;
  --warning: #f59e0b;
  --glass: rgba(255, 255, 255, 0.75);
  --glass-border: rgba(13, 44, 92, 0.1);
  --radius: 20px;
  --radius-pill: 50px;
}

.dark-theme {
  --background: #0f172a;
  --surface: #1e293b;
  --surface-hover: #334155;
  --text: #f8fafc;
  --text-muted: #94a3b8;
  --primary: #f8fafc;
  --border: #334155;
  --glass: rgba(30, 41, 59, 0.75);
  --glass-border: rgba(255, 255, 255, 0.1);
  --alert-danger-text: #ff8093;
}
```

### Persistencia de Tema (`ThemeContext.jsx`)
- Clave estándar en `localStorage`: `dy_theme` (`'light' | 'dark'`).
- Valor inicial: leer `localStorage.getItem('dy_theme')`; si no existe, consultar `window.matchMedia('(prefers-color-scheme: dark)').matches`.
- Aplicar `dark-theme` sobre `document.body` dentro de `useEffect` para que los portales (`createPortal(..., document.body)`) hereden las variables CSS del tema activo.
- **Contraste**: en `.dark-theme`, no usar `--dy-blue` para textos sobre `#0f172a` o `#1e293b`; usar `--text` (`#f8fafc`), `--text-muted` (`#94a3b8`) y variantes aclaradas para alertas (`#ff8093`).
- **Pendiente de estandarizar**: script inline breve en `client/index.html` antes de `main.jsx` para aplicar `dark-theme` antes del primer paint (anti-FOUC).

---

## 2. Favicons, Íconos de Aplicación y PWA

### Activos Obligatorios en `client/public/` (incluidos en `./assets/branding/`)
La skill incluye el set oficial corporativo Don Yeyo (idéntico al usado en `dy_logistica_app`) dentro de `./assets/branding/`, y `dy_dev` los copia automáticamente a `client/public/` al inicializar el proyecto:
- `client/public/logo.png` (logo oficial Don Yeyo sin fondo, fuente: `./assets/branding/logo.png`)
- `client/public/favicon.ico` (fuente: `./assets/branding/favicon.ico`)
- `client/public/favicon.svg` (fuente: `./assets/branding/favicon.svg`)
- `client/public/icons/icon-192x192.png` (fuente: `./assets/branding/icons/icon-192x192.png`)
- `client/public/icons/icon-512x512.png` (fuente: `./assets/branding/icons/icon-512x512.png`)
- En `./assets/branding/` también se incluyen `microsoft-logo.png` y `google-logo.svg` como respaldo por si se necesitan fuera de `LoginScreen`.
- Eliminar cualquier `vite.svg` residual del boilerplate.
- En `client/index.html`: `<html lang="es">`, `<link rel="icon" href="/favicon.ico" />`, `<link rel="icon" type="image/svg+xml" href="/favicon.svg" />`, `<link rel="apple-touch-icon" href="/icons/icon-192x192.png" />` y `<meta name="theme-color" content="#0d2c5c" />`.

### PWA (`vite-plugin-pwa` + `injectManifest`)
1. Copiar la plantilla [sw.js](../assets/project-templates/sw.js) a `client/src/sw.js` (precaching Workbox, `SKIP_WAITING`, `NetworkFirst` en `/api/` excluyendo `/system/version`, y soporte Push).
2. En `client/vite.config.js`:
   - Configurar `VitePWA({ strategies: 'injectManifest', srcDir: 'src', filename: 'sw.js', registerType: 'prompt', includeAssets: ['favicon.ico', 'favicon.svg', 'icons/*.png'], manifest: { ... } })`.
   - Definir `name`, `short_name`, `description`, `theme_color: '#0d2c5c'` y `background_color: '#f4f4f4'` propios del sistema (nunca copiar el manifest de otra aplicación sin adaptarlo), con íconos `192x192`, `512x512` y `purpose: 'maskable'`.
3. Componente `UpdatePrompt.jsx`:
   - Usa `useRegisterSW` de `virtual:pwa-register/react` y polling opcional cuando `VITE_ENABLE_VERSION_CHECK === 'true'` (`visibilitychange` + intervalo `VITE_VERSION_CHECK_INTERVAL`).
   - Presenta confirmación controlada mediante `Modal` propio para aplicar la nueva versión y limpiar caches obsoletos.

---

## 3. Navegación (`Header` + `Drawer`) y Versión Actual

### Inyección de Versión
- En `client/vite.config.js`, leer `version` de `client/package.json` (sincronizada con la raíz):
  ```js
  define: { __APP_VERSION__: JSON.stringify(version) }
  ```
- **Dónde mostrar la versión**:
  1. **Obligatorio** en el pie del `Drawer`: empresa (`import.meta.env.VITE_COMPANY_NAME`), nombre del sistema y `v{__APP_VERSION__}`.
  2. **Recomendado** en el `Header` como insignia discreta junto al título (`v{__APP_VERSION__}`) para consulta rápida en desktop sin abrir el menú.

### `Header.jsx` y `Drawer.jsx`
- **Header**: botón menú hamburguesa (`Menu`), logo corporativo (`/logo.png`) + `VITE_APP_TITLE` + badge de versión, toggle de tema (`Sun`/`Moon`, visible en desktop y dentro del menú de usuario en mobile) y avatar con iniciales/foto + menú de cierre de sesión.
- **Drawer**: menú lateral deslizable con overlay con `backdrop-filter: blur(4px)` y clase `.glass`, secciones categorizadas (*General*, *Módulos del Sistema*, *Administración*) filtradas dinámicamente por `hasRole()` y `hasModulo()`, cumpliendo obligatoriamente estas 4 reglas:
  1. **Bloqueo de scroll del fondo**: llamar a `useBodyScrollLock(isOpen)` dentro de `Drawer.jsx` (compartiendo contador con los Modales) para impedir que la página de fondo haga scroll cuando el menú está abierto.
  2. **Botón de cierre del Drawer (idéntico a `dy_logistica_app`)**: usar el botón circular `.mode-toggle` (`40x40`, borde `1px solid var(--border)`, `border-radius: 50%`) con `<X size={20} />` de `lucide-react`:
     ```jsx
     <button type="button" className="mode-toggle" onClick={onClose} title="Cerrar menú" aria-label="Cerrar menú">
       <X size={20} />
     </button>
     ```
  3. **Footer NO fijo/sticky, al pie y con separación notoria**: el footer del Drawer **nunca** debe usar `position: fixed`, `position: sticky` ni `position: absolute`. El contenedor `.drawer` usa `display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior: contain;`, la lista de ítems `.drawer-nav-list` fluye normalmente con `margin-bottom: 36px` de separación mínima, y `.drawer-footer` se ubica al final con `margin-top: auto; padding-top: 20px; border-top: 1px solid var(--border); flex-shrink: 0;`. Si hay muchos ítems, el footer acompaña el scroll al final sin tapar opciones del menú.
  4. **Scrollbar estilizado acorde a la app (no clásico HTML)**:
     ```css
     .drawer {
       overflow-y: auto;
       overscroll-behavior: contain;
       scrollbar-width: thin;
       scrollbar-color: rgba(13, 44, 92, 0.28) transparent;
     }
     .dark-theme .drawer {
       scrollbar-color: rgba(148, 163, 184, 0.35) transparent;
     }
     .drawer::-webkit-scrollbar {
       width: 6px;
     }
     .drawer::-webkit-scrollbar-track {
       background: transparent;
     }
     .drawer::-webkit-scrollbar-thumb {
       background: rgba(13, 44, 92, 0.25);
       border-radius: 999px;
     }
     .drawer::-webkit-scrollbar-thumb:hover {
       background: var(--dy-blue);
     }
     .dark-theme .drawer::-webkit-scrollbar-thumb {
       background: rgba(148, 163, 184, 0.3);
     }
     .dark-theme .drawer::-webkit-scrollbar-thumb:hover {
       background: rgba(248, 250, 252, 0.55);
     }
     ```

---

## 4. Modales, Drawer, Backdrop Blur y Scroll Lock

Todo modal o drawer debe cumplir estas 4 invariantes:
1. **Portal al `document.body`** (en modales): usar `createPortal(..., document.body)` para evitar problemas de `z-index` y `overflow` dentro de contenedores `.glass`.
2. **Fondo difuminado (Backdrop Blur)**:
   ```css
   .modal-overlay {
     position: fixed;
     inset: 0;
     background: rgba(15, 23, 42, 0.5);
     backdrop-filter: blur(8px);
     -webkit-backdrop-filter: blur(8px);
     z-index: 2000;
   }
   ```
3. **Bloqueo de scroll del fondo (`html` y `body` scroll lock) compartido entre Drawer y Modales**:
   ```js
   let openOverlayCount = 0;
   export function useBodyScrollLock(isOpen) {
     useEffect(() => {
       if (!isOpen) return undefined;
       openOverlayCount += 1;
       if (openOverlayCount === 1) {
         document.documentElement.style.overflow = 'hidden';
         document.body.style.overflow = 'hidden';
       }
       return () => {
         openOverlayCount = Math.max(0, openOverlayCount - 1);
         if (openOverlayCount === 0) {
           document.documentElement.style.overflow = '';
           document.body.style.overflow = '';
         }
       };
     }, [isOpen]);
   }
   ```
4. **Cierre por teclado y accesibilidad**: cerrar con `Escape` (cuando no está en `loading`), `role="dialog"`, `aria-modal="true"`.

---

## 5. Prohibición de Diálogos Nativos (`alert` / `confirm` / `prompt`)

- **PROHIBIDO** usar `alert()`, `confirm()`, `prompt()` o sus variantes en `window.*` dentro de `client/src/`.
- **Reemplazo obligatorio**: usar componentes propios montados sobre `Modal` con backdrop blur y scroll lock:
  - `AlertModal.jsx` (variantes `info`, `success`, `warning`, `error`).
  - `ConfirmModal.jsx` (variantes `primary`, `warning`, `danger`, estado `loading`).
  - `PromptModal.jsx` cuando se requiera texto de entrada (por ejemplo motivo de rechazo/anulación).
- **Pendiente de estandarizar**: proveedor imperativo `DialogContext` (`useDialog()` con Promesas) acompañado de regla ESLint `no-alert: 'error'`.

---

## 6. Grillas y Tablas Responsivas en Mobile

- **Tablas de datos**:
  - Envolver toda tabla en `.table-container` (`width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch;`).
  - Ocultar columnas secundarias en móvil con `.hide-mobile` bajo `@media (max-width: 768px)`.
  - Evitar desbordamiento horizontal del viewport completo (`390px`).
- **Grillas y formularios**:
  - Usar CSS Grid fluido (`grid-template-columns: repeat(auto-fit, minmax(240px, 1fr))`) y colapsar grillas multi-columna a `1fr` en `@media (max-width: 768px)` y `@media (max-width: 480px)`.
  - Asegurar controles táctiles cómodos (`min-height: 40px–44px` en mobile) y evitar superposición con botones flotantes (`bottom: 120px` en avisos/prompts).
- **Pendiente de estandarizar**: componente `<ResponsiveTable>` con vista automática en tarjetas (`data-label`) en `< 640px`.

---

## 7. Pantalla de Login Corporativa Estándar (`@don-yeyo/security-kit/login`)

Todas las aplicaciones deben utilizar el componente centralizado `LoginScreen` y su hoja de estilos `login.css` provistos por `@don-yeyo/security-kit` (`#v1.1.0`), replicando fielmente la estética del login de `dy_control_ingresos_egresos` (contenedor `.glass.login-container`, toggle de tema en esquina superior derecha, logo `/logo.png` de `140px`, título corporativo, subtítulo y botones Microsoft/Google):

```jsx
import { LoginScreen } from '@don-yeyo/security-kit/login';
import '@don-yeyo/security-kit/login.css';

export function ProtectedRoute({ children }) {
  const { isAuthenticated, loginMicrosoft, loginGoogle, loading, error } = useAuth();
  const { theme, toggleTheme } = useTheme();

  if (!isAuthenticated) {
    return (
      <LoginScreen
        title={import.meta.env.VITE_APP_TITLE || 'Don Yeyo S.A.'}
        logoSrc="/logo.png"
        theme={theme}
        onToggleTheme={toggleTheme}
        onMicrosoftLogin={loginMicrosoft}
        onGoogleLogin={import.meta.env.VITE_ENABLE_GOOGLE_LOGIN === 'true' ? handleGoogleLogin : undefined}
        loading={loading}
        error={error}
        version={__APP_VERSION__}
      />
    );
  }

  return children;
}
```
