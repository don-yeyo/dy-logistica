const rawCacheLocation = String(import.meta.env.VITE_MSAL_CACHE_LOCATION || 'localStorage').trim();
const MSAL_CACHE_LOCATION =
  rawCacheLocation === 'sessionStorage' || rawCacheLocation === 'localStorage'
    ? rawCacheLocation
    : 'localStorage';

/**
 * Configuración de Microsoft Authentication Library (MSAL) para Entra ID (Azure AD).
 */
export const msalConfig = {
  auth: {
    clientId: import.meta.env.VITE_AZURE_AD_CLIENT_ID || '00000000-0000-0000-0000-000000000000',
    authority: `https://login.microsoftonline.com/${import.meta.env.VITE_AZURE_AD_TENANT_ID || 'common'}`,
    redirectUri: import.meta.env.VITE_AZURE_AD_REDIRECT_URI || window.location.origin,
    postLogoutRedirectUri: window.location.origin
  },
  cache: {
    cacheLocation: MSAL_CACHE_LOCATION,
    storeAuthStateInCookie: false
  }
};

export const loginRequest = {
  scopes: ['User.Read', 'openid', 'profile', 'email']
};
