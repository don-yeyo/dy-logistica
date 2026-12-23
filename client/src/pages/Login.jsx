import React, { useState, useEffect } from 'react';
import { LoginScreen } from '@don-yeyo/security-kit/login';
import '@don-yeyo/security-kit/login.css';
import { useAuth } from '../config/AuthContext';
import { useTheme } from '../config/ThemeContext';
import { fetchUsersList } from '../services/api';
import { LogIn } from 'lucide-react';

const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '2.1.0';

export default function Login() {
  const {
    loginWithMicrosoft,
    impersonateUser,
    availableUsers,
    loginImpersonationEnabled,
    loading,
    error,
    setError
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [testUsers, setTestUsers] = useState([]);
  const [selectedMockEmail, setSelectedMockEmail] = useState(
    import.meta.env.VITE_DEFAULT_MOCK_EMAIL || 'gabrielt@donyeyo.com.ar'
  );

  useEffect(() => {
    if (!loginImpersonationEnabled) return;
    if (availableUsers && availableUsers.length > 0) {
      setTestUsers(availableUsers);
      return;
    }
    fetchUsersList()
      .then((res) => {
        if (res && res.users) {
          setTestUsers(res.users);
        }
      })
      .catch(() => {});
  }, [loginImpersonationEnabled, availableUsers]);

  const handleMicrosoftLogin = async () => {
    if (setError) setError(null);
    await loginWithMicrosoft();
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
      <LoginScreen
        title={import.meta.env.VITE_APP_TITLE || 'Don Yeyo Logística'}
        subtitle="Portal Logístico & App Choferes. Iniciá sesión con tu cuenta corporativa de Microsoft 365."
        logoSrc="/logo.png"
        logoAlt="Don Yeyo"
        theme={theme}
        onToggleTheme={toggleTheme}
        onMicrosoftLogin={handleMicrosoftLogin}
        microsoftLabel={loading ? 'Conectando con Microsoft...' : 'Inicia sesión con Microsoft'}
        loading={loading}
        error={error}
        version={APP_VERSION}
      >
        {loginImpersonationEnabled && (
          <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px dashed var(--border)', display: 'flex', flexDirection: 'column', gap: '10px', width: '100%' }}>
            <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Modo Desarrollo: Simular Usuario
            </span>

            <select
              value={selectedMockEmail}
              onChange={(e) => setSelectedMockEmail(e.target.value)}
              style={{
                height: '44px',
                padding: '0 12px',
                borderRadius: '12px',
                border: '1.5px solid var(--border)',
                fontSize: '0.86rem',
                fontWeight: 600,
                background: 'var(--surface)',
                color: 'var(--text)'
              }}
            >
              {testUsers.length > 0 ? (
                testUsers.map((u) => (
                  <option key={u.id} value={u.email}>
                    {u.nombre} ({u.rol} • {u.email})
                  </option>
                ))
              ) : (
                <>
                  <option value="gabrielt@donyeyo.com.ar">Gabriel T. (sysadmin)</option>
                  <option value="logistica@donyeyo.com.ar">Operador Logística (logistica)</option>
                  <option value="chofer.perez@donyeyo.com.ar">Juan Carlos Pérez (chofer)</option>
                </>
              )}
            </select>

            <button
              type="button"
              onClick={() => impersonateUser(selectedMockEmail)}
              disabled={loading}
              style={{
                height: '44px',
                borderRadius: '12px',
                border: 'none',
                background: 'var(--dy-blue)',
                color: '#fff',
                fontSize: '0.9rem',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                cursor: 'pointer'
              }}
            >
              <LogIn size={18} />
              <span>Simular Ingreso</span>
            </button>
          </div>
        )}
      </LoginScreen>
    </div>
  );
}
