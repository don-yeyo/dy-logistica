import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { PublicClientApplication } from '@azure/msal-browser';
import { msalConfig, loginRequest } from './msalConfig';
import {
  configureAuthTokenGetter,
  fetchCurrentUser,
  fetchUsersList,
  uploadFotoRemito,
  syncOfflineBatch,
  saveNovedadesHojaRuta,
  saveRetornablesHojaRuta
} from '../services/api';
import {
  createSilentRefreshTokenManager,
  isTokenExpiringSoon
} from '../services/tokenExpiry';
import { getPendingControls, clearPendingControls } from '../services/offlineStorage';
import { syncPendingOfflineQueue } from '../services/offlineSync';
import { clearAllDrafts } from '../services/draftStorage';

function isLocalhostEnv() {
  if (typeof window === 'undefined' || !window.location) return false;
  const host = String(window.location.hostname || '').toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

const AuthContext = createContext(null);
const ENV_IMPERSONATION_ENABLED =
  import.meta.env.VITE_ENABLE_USER_IMPERSONATION === 'true' ||
  import.meta.env.VITE_MOCK_AUTH === 'true';
const SYSADMIN_IMPERSONATION_ENABLED =
  import.meta.env.VITE_ALLOW_SYSADMIN_IMPERSONATION !== 'false';
const TOKEN_REFRESH_MARGIN_SECONDS = Math.max(
  parseInt(import.meta.env.VITE_TOKEN_REFRESH_MARGIN_SECONDS || '300', 10) || 300,
  60
);
const PROACTIVE_REFRESH_INTERVAL_MS = 10 * 60 * 1000;
const LOCAL_BYPASS_EMAIL =
  import.meta.env.DEV && import.meta.env.MODE !== 'test' && isLocalhostEnv()
    ? String(import.meta.env.VITE_LOCAL_BYPASS_EMAIL || '').trim()
    : '';

// Instancia y promesa de inicialización de MSAL
let msalInstance = null;
let msalInitPromise = null;
try {
  if (msalConfig.auth.clientId && !msalConfig.auth.clientId.startsWith('00000000')) {
    msalInstance = new PublicClientApplication(msalConfig);
    msalInitPromise = msalInstance.initialize().catch((err) => {
      console.warn('[MSAL] Error al inicializar MSAL:', err.message);
      return null;
    });
  }
} catch (e) {
  console.warn('[MSAL] Inicialización de MSAL omitida o en modo Mock:', e.message);
}

async function ensureMsalInitialized() {
  if (!msalInstance) return null;
  if (msalInitPromise) {
    await msalInitPromise;
  }
  return msalInstance;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [realUser, setRealUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [availableUsers, setAvailableUsers] = useState([]);
  const [isImpersonating, setIsImpersonating] = useState(() =>
    Boolean((ENV_IMPERSONATION_ENABLED || SYSADMIN_IMPERSONATION_ENABLED) && localStorage.getItem('dy_impersonated_email'))
  );
  const syncingRef = useRef(false);
  const tokenManagerRef = useRef(null);

  const handleUnauthorizedSession = useCallback(() => {
    if (LOCAL_BYPASS_EMAIL || ENV_IMPERSONATION_ENABLED || !navigator.onLine) return;
    tokenManagerRef.current?.clear();
    tokenManagerRef.current = null;
    configureAuthTokenGetter(null);
    localStorage.removeItem('dy_user_email');
    localStorage.removeItem('dy_user_rol');
    localStorage.removeItem('dy_real_user_email');
    localStorage.removeItem('dy_real_user_rol');
    localStorage.removeItem('dy_impersonated_email');
    setIsImpersonating(false);
    setRealUser(null);
    setUser(null);
    setError('Tu sesión de Microsoft expiró. Iniciá sesión nuevamente.');
  }, []);

  const registerMsalTokenGetter = useCallback((instance, account, initialIdToken = null) => {
    const manager = createSilentRefreshTokenManager({
      marginSeconds: TOKEN_REFRESH_MARGIN_SECONDS,
      initialToken: initialIdToken,
      acquireSilent: async (forceRefresh) => {
        const activeAccount =
          instance.getActiveAccount() || account || instance.getAllAccounts()[0];
        if (!activeAccount) return null;
        const tokenResponse = await instance.acquireTokenSilent({
          ...loginRequest,
          account: activeAccount,
          forceRefresh
        });
        return tokenResponse?.idToken || null;
      }
    });
    tokenManagerRef.current = manager;
    configureAuthTokenGetter(
      () => manager.getToken(),
      {
        forceRefreshToken: () => manager.getToken({ forceRefresh: true }),
        onUnauthorized: handleUnauthorizedSession
      }
    );
  }, [handleUnauthorizedSession]);

  const isRealSysadmin =
    realUser?.rol === 'sysadmin' || (!isImpersonating && user?.rol === 'sysadmin');
  const canImpersonate =
    ENV_IMPERSONATION_ENABLED || (SYSADMIN_IMPERSONATION_ENABLED && isRealSysadmin);

  const refreshAvailableUsers = useCallback(async () => {
    if (!canImpersonate) return;
    try {
      const res = await fetchUsersList();
      if (res && Array.isArray(res.users)) {
        setAvailableUsers(res.users);
      }
    } catch (err) {
      console.warn('[AuthContext] No se pudo obtener lista de usuarios para simulación:', err.message);
    }
  }, [canImpersonate]);

  useEffect(() => {
    if (canImpersonate && (Boolean(user?.email) || import.meta.env.DEV || import.meta.env.MODE === 'test')) {
      refreshAvailableUsers();
    } else if (!canImpersonate) {
      setAvailableUsers([]);
    }
  }, [canImpersonate, user?.email, realUser?.email, refreshAvailableUsers]);

  // Actualizar contador de pendientes
  const refreshPendingCount = useCallback(async () => {
    try {
      const pending = await getPendingControls();
      setPendingSyncCount(pending.length);
    } catch (err) {
      console.warn('Error al leer pendientes:', err);
    }
  }, []);

  // Función para sincronizar la cola offline unificada con el backend (incluyendo subida diferida a SharePoint)
  const triggerSyncOffline = useCallback(async () => {
    if (!navigator.onLine || syncingRef.current) return;
    try {
      syncingRef.current = true;
      setSyncing(true);
      const { syncedIds } = await syncPendingOfflineQueue({
        getPendingControls,
        clearPendingControls,
        uploadFotoRemito,
        syncOfflineBatch,
        saveNovedadesHojaRuta,
        saveRetornablesHojaRuta
      });
      if (syncedIds.length > 0) {
        console.log(`✔ [Sync] ${syncedIds.length} operaciones offline sincronizadas con éxito.`);
      }
      await refreshPendingCount();
    } catch (err) {
      console.error('[Sync] Error al sincronizar operaciones offline:', err);
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [refreshPendingCount]);

  // Cargar usuario autenticado inicial
  const loadUser = useCallback(async (email, { asRealUser = false } = {}) => {
    try {
      setLoading(true);
      setError(null);
      if (email) {
        localStorage.setItem('dy_user_email', email);
      }
      const data = await fetchCurrentUser();
      if (data && data.ok && data.user) {
        if (data.user.rol) {
          localStorage.setItem('dy_user_rol', data.user.rol);
        }
        setUser(data.user);
        if (data.real_user) {
          setRealUser(data.real_user);
          localStorage.setItem('dy_real_user_email', data.real_user.email);
          if (data.real_user.rol) {
            localStorage.setItem('dy_real_user_rol', data.real_user.rol);
          }
        } else if (asRealUser) {
          setRealUser(data.user);
          localStorage.setItem('dy_real_user_email', data.user.email);
          if (data.user.rol) {
            localStorage.setItem('dy_real_user_rol', data.user.rol);
          }
        }
        return data.user;
      }
      return null;
    } catch (err) {
      console.warn('[AuthContext] Error al cargar usuario:', err.message);
      const storedEmail = localStorage.getItem('dy_user_email');
      const storedRol = localStorage.getItem('dy_user_rol') || 'chofer';
      if (storedEmail && !navigator.onLine) {
        // Fallback offline cuando no hay red
        const offlineUser = {
          id: 1,
          email: storedEmail,
          nombre: storedEmail.split('@')[0],
          codigo_chofer: null,
          rol: storedRol,
          activo: 1
        };
        setUser(offlineUser);
        if (asRealUser) {
          setRealUser(offlineUser);
        }
        return offlineUser;
      } else {
        if (err.response?.status === 401) {
          tokenManagerRef.current?.clear();
        }
        localStorage.removeItem('dy_user_email');
        localStorage.removeItem('dy_user_rol');
        setUser(null);
        if (asRealUser) {
          setRealUser(null);
          localStorage.removeItem('dy_real_user_email');
          localStorage.removeItem('dy_real_user_rol');
        }
        setError(err.response?.data?.error || 'No se pudo validar el acceso del usuario.');
        return null;
      }
    } finally {
      setLoading(false);
      refreshPendingCount();
    }
  }, [refreshPendingCount]);

  useEffect(() => {
    let active = true;

    const handleOnline = () => {
      console.log('[Network] Conexión a Internet reestablecida.');
      setIsOnline(true);
      triggerSyncOffline();
    };

    const handleOffline = () => {
      console.log('[Network] Sin conexión a Internet (Modo Offline activo).');
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const restoreSession = async () => {
      const storedEmail = localStorage.getItem('dy_user_email');
      const storedRealEmail = localStorage.getItem('dy_real_user_email');
      const storedImpersonated = localStorage.getItem('dy_impersonated_email');

      try {
        if (LOCAL_BYPASS_EMAIL) {
          let activeImpersonated = storedImpersonated;
          if (!storedRealEmail || storedRealEmail.toLowerCase() !== LOCAL_BYPASS_EMAIL.toLowerCase()) {
            localStorage.removeItem('dy_selected_hoja_ruta');
            localStorage.removeItem('dy_selected_lugar');
            localStorage.removeItem('dy_impersonated_email');
            activeImpersonated = null;
          }
          if (active) {
            const realLoaded = await loadUser(LOCAL_BYPASS_EMAIL, { asRealUser: true });
            const canResumeImp =
              activeImpersonated &&
              activeImpersonated.toLowerCase() !== LOCAL_BYPASS_EMAIL.toLowerCase() &&
              (ENV_IMPERSONATION_ENABLED || (SYSADMIN_IMPERSONATION_ENABLED && realLoaded?.rol === 'sysadmin'));
            if (canResumeImp) {
              setIsImpersonating(true);
              await loadUser(activeImpersonated);
            } else {
              localStorage.removeItem('dy_impersonated_email');
              setIsImpersonating(false);
            }
          }
          return;
        }

        if (ENV_IMPERSONATION_ENABLED && storedImpersonated) {
          if (active) {
            setIsImpersonating(true);
            await loadUser(storedImpersonated);
          }
          return;
        }

        const instance = await ensureMsalInitialized();
        if (instance) {
          const redirectResult = await instance.handleRedirectPromise().catch(() => null);
          const accounts = instance.getAllAccounts();
          const account = redirectResult?.account || instance.getActiveAccount() || accounts[0];

          if (account) {
            instance.setActiveAccount(account);
            registerMsalTokenGetter(instance, account, redirectResult?.idToken || null);
            if (!navigator.onLine && storedEmail) {
              if (active) await loadUser(storedEmail);
              return;
            }
            try {
              // Verificar silenciosamente que el token Microsoft siga vigente (forzar refresh si está por vencer)
              let silentResult = await instance.acquireTokenSilent({
                ...loginRequest,
                account
              });
              if (
                !silentResult?.idToken ||
                isTokenExpiringSoon(silentResult.idToken, TOKEN_REFRESH_MARGIN_SECONDS)
              ) {
                silentResult = await instance.acquireTokenSilent({
                  ...loginRequest,
                  account,
                  forceRefresh: true
                });
              }
              registerMsalTokenGetter(
                instance,
                silentResult?.account || account,
                silentResult?.idToken || redirectResult?.idToken || null
              );
              const msalEmail = account.username || account.idTokenClaims?.email || storedEmail;
              if (msalEmail && active) {
                const realLoaded = await loadUser(msalEmail, { asRealUser: true });
                const canResumeImp =
                  storedImpersonated &&
                  storedImpersonated.toLowerCase() !== msalEmail.toLowerCase() &&
                  SYSADMIN_IMPERSONATION_ENABLED &&
                  realLoaded?.rol === 'sysadmin';
                if (canResumeImp) {
                  setIsImpersonating(true);
                  await loadUser(storedImpersonated);
                } else {
                  localStorage.removeItem('dy_impersonated_email');
                  setIsImpersonating(false);
                }
                return;
              }
            } catch (silentErr) {
              console.info('[MSAL] Sesión expirada o requiere nueva autenticación:', silentErr.message);
              if (storedEmail && ENV_IMPERSONATION_ENABLED && active) {
                await loadUser(storedEmail);
                return;
              }
              localStorage.removeItem('dy_user_email');
              localStorage.removeItem('dy_user_rol');
              localStorage.removeItem('dy_real_user_email');
              localStorage.removeItem('dy_real_user_rol');
              localStorage.removeItem('dy_impersonated_email');
              if (active) setLoading(false);
              return;
            }
          }
        }

        // Modo gestación/desarrollo o contingencia offline con sesión previa
        if (storedEmail && (ENV_IMPERSONATION_ENABLED || !navigator.onLine)) {
          if (active) await loadUser(storedEmail);
          return;
        }

        localStorage.removeItem('dy_user_email');
        localStorage.removeItem('dy_user_rol');
        localStorage.removeItem('dy_real_user_email');
        localStorage.removeItem('dy_real_user_rol');
        localStorage.removeItem('dy_impersonated_email');
        if (active) setLoading(false);
      } catch (err) {
        console.warn('[AuthContext] Error restaurando sesión:', err.message);
        if (active) setLoading(false);
      }
    };

    restoreSession();
    refreshPendingCount();

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [loadUser, refreshPendingCount, triggerSyncOffline, registerMsalTokenGetter]);

  // Renovación silenciosa proactiva en segundo plano (al volver a primer plano o cada 10 min)
  useEffect(() => {
    if (LOCAL_BYPASS_EMAIL || ENV_IMPERSONATION_ENABLED || !user?.email) {
      return undefined;
    }

    const triggerProactiveRefresh = () => {
      if (!navigator.onLine) return;
      tokenManagerRef.current?.getToken().catch(() => {});
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerProactiveRefresh();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', triggerProactiveRefresh);
    const intervalId = window.setInterval(triggerProactiveRefresh, PROACTIVE_REFRESH_INTERVAL_MS);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', triggerProactiveRefresh);
      window.clearInterval(intervalId);
    };
  }, [user?.email]);

  // Login con Microsoft Entra ID (Popup SSO)
  const loginWithMicrosoft = async () => {
    try {
      setLoading(true);
      setError(null);

      const instance = await ensureMsalInitialized();
      if (!instance) {
        throw new Error('MSAL no está configurado. Configure VITE_AZURE_AD_CLIENT_ID en el archivo .env.');
      }

      const loginResponse = await instance.loginPopup(loginRequest);
      if (loginResponse.account) {
        instance.setActiveAccount(loginResponse.account);
        registerMsalTokenGetter(instance, loginResponse.account, loginResponse.idToken || null);
      }
      const email = loginResponse.account?.username || loginResponse.account?.idTokenClaims?.email;

      if (!email) {
        throw new Error('No se pudo obtener el correo corporativo desde la cuenta de Microsoft.');
      }

      localStorage.removeItem('dy_impersonated_email');
      setIsImpersonating(false);
      await loadUser(email, { asRealUser: true });
    } catch (err) {
      console.error('[MSAL] Error en login Microsoft:', err);
      setError(err.message || 'No se pudo completar el inicio de sesión con Microsoft.');
    } finally {
      setLoading(false);
    }
  };

  // Volver al usuario real autenticado (sysadmin)
  const stopImpersonating = useCallback(async () => {
    const fallbackEmail = realUser?.email || localStorage.getItem('dy_real_user_email');
    localStorage.removeItem('dy_impersonated_email');
    localStorage.removeItem('dy_selected_hoja_ruta');
    localStorage.removeItem('dy_selected_lugar');
    setIsImpersonating(false);
    if (fallbackEmail) {
      await loadUser(fallbackEmail, { asRealUser: true });
    }
  }, [realUser?.email, loadUser]);

  // Simular ingreso con otro usuario (entorno dev o sysadmin durante testing)
  const impersonateUser = useCallback(async (email) => {
    if (!canImpersonate || !email) return;
    if (realUser?.email && email.toLowerCase() === realUser.email.toLowerCase()) {
      await stopImpersonating();
      return;
    }
    if (!realUser && user) {
      setRealUser(user);
      localStorage.setItem('dy_real_user_email', user.email);
      if (user.rol) {
        localStorage.setItem('dy_real_user_rol', user.rol);
      }
    }
    localStorage.removeItem('dy_selected_hoja_ruta');
    localStorage.removeItem('dy_selected_lugar');
    localStorage.setItem('dy_impersonated_email', email);
    setIsImpersonating(true);
    await loadUser(email);
  }, [canImpersonate, realUser, user, stopImpersonating, loadUser]);

  // Login Mock / Switcher para desarrollo
  const loginMock = async (email) => {
    await impersonateUser(email);
  };

  // Cerrar Sesión
  const logout = async () => {
    localStorage.removeItem('dy_user_email');
    localStorage.removeItem('dy_user_rol');
    localStorage.removeItem('dy_real_user_email');
    localStorage.removeItem('dy_real_user_rol');
    localStorage.removeItem('dy_impersonated_email');
    localStorage.removeItem('dy_selected_hoja_ruta');
    localStorage.removeItem('dy_selected_lugar');
    clearAllDrafts();
    setIsImpersonating(false);
    setRealUser(null);
    setUser(null);
    setError(null);
    tokenManagerRef.current?.clear();
    tokenManagerRef.current = null;
    configureAuthTokenGetter(null);
    if (LOCAL_BYPASS_EMAIL) {
      return;
    }
    const instance = await ensureMsalInitialized();
    if (instance && instance.getAllAccounts().length > 0) {
      try {
        await instance.logoutPopup();
      } catch (e) {
        console.warn('Logout MSAL popup falló:', e);
      }
    }
  };

  const value = {
    user,
    realUser,
    loading,
    error,
    setError,
    isOnline,
    pendingSyncCount,
    syncing,
    impersonationEnabled: canImpersonate,
    loginImpersonationEnabled: ENV_IMPERSONATION_ENABLED,
    isImpersonating,
    availableUsers,
    impersonateUser,
    stopImpersonating,
    refreshAvailableUsers,
    loginWithMicrosoft,
    loginMock,
    logout,
    refreshPendingCount,
    triggerSyncOffline
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe usarse dentro de un AuthProvider');
  }
  return context;
}
