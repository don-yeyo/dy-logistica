---
trigger: glob
glob: "client/**/*.{js,jsx,ts,tsx,css,html}"
description: Estándares obligatorios de UX, diseño claro/oscuro, PWA, modales y responsividad mobile en frontend React + Vite.
---

# Reglas de Frontend y UX Corporativa

1. **Diálogos Nativos Prohibidos**:
   - Prohibido usar `alert()`, `confirm()` o `prompt()` (ni `window.alert/confirm/prompt`). Usar siempre componentes propios (`AlertModal`, `ConfirmModal`, `PromptModal`).
2. **Modales y Drawer (Backdrop Blur + Scroll Lock)**:
   - Renderizar modales con `createPortal(..., document.body)`.
   - Aplicar `backdrop-filter: blur(...)` en el overlay de Modales y Drawer.
   - Bloquear el scroll del fondo (`document.documentElement` y `document.body`) mientras un Modal o el Drawer estén abiertos, usando `useBodyScrollLock` con contador compartido para overlays anidados.
3. **Modo Claro / Oscuro y Tokens**:
   - Usar tokens CSS corporativos (`--dy-blue: #0d2c5c`, `--dy-red: #e40521`, `--background`, `--surface`, `--text`) y clase `.dark-theme` persistida en `localStorage` bajo `dy_theme`.
   - Verificar contraste en `.dark-theme` (evitar texto azul oscuro sobre fondos `#0f172a`/`#1e293b`).
4. **Identidad, Drawer, Versión y Navegación**:
   - Usar los assets oficiales de Don Yeyo incluidos en la skill (`client/public/logo.png`, `favicon.ico`, `favicon.svg`, `icons/icon-192x192.png`, `icons/icon-512x512.png`).
   - En `Drawer.jsx`: el footer **no debe ser fijo/sticky/absolute**; debe ir al pie en flujo normal con separación notoria respecto a los ítems del menú (`margin-bottom: 36px` en la lista + `margin-top: auto` en el footer). El scrollbar del Drawer debe tener estilo fino acorde a la estética de la app (prohibido scrollbar clásico HTML por defecto) y el botón de cierre debe ser circular `.mode-toggle` con `<X size={20} />`.
   - Inyectar `__APP_VERSION__` desde `package.json` en `vite.config.js` y mostrarla en el footer del `Drawer` (y opcionalmente en `Header`).
   - Configurar `vite-plugin-pwa` con `injectManifest`, `src/sw.js` y `UpdatePrompt.jsx` si aplica PWA.
5. **Responsividad Mobile, Auth y Login**:
   - Envolver tablas en `.table-container` (`overflow-x: auto`) y adaptar grillas a `1fr` en `<= 768px` / `<= 480px`.
   - Usar `LoginScreen` desde `@don-yeyo/security-kit/login` + `@don-yeyo/security-kit/login.css` (`#v1.1.0`) para la pantalla de autenticación.
   - Inyectar Bearer token con `createMsalTokenGetter` + `attachBearerInterceptor` de `@don-yeyo/security-kit/client`; no guardar tokens JWT en `localStorage`.
