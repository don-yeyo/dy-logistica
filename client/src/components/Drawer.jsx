import React from 'react';
import {
  X,
  ClipboardList,
  MapPin,
  AlertCircle,
  Boxes,
  Camera,
  HelpCircle,
  Lightbulb,
  LogOut,
  Sun,
  Moon
} from 'lucide-react';
import { useAuth } from '../config/AuthContext';
import { useTheme } from '../config/ThemeContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import logo from '../assets/logo-don-yeyo-png-sin-fondo.png';

const appVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '2.1.0';

export default function Drawer({
  isOpen,
  onClose,
  onNavigate,
  onOpenHelp,
  onOpenSugerencia,
  currentScreen,
  selectedHojaRuta,
  selectedLugar
}) {
  const {
    user,
    realUser,
    isImpersonating,
    logout,
    impersonationEnabled,
    availableUsers,
    impersonateUser,
    stopImpersonating
  } = useAuth();
  const showStopImpersonating = Boolean(
    isImpersonating && realUser && realUser.email && realUser.email !== user?.email
  );
  const { theme, toggleTheme } = useTheme();
  useBodyScrollLock(isOpen);

  const menuItems = [
    { id: 'hojas_ruta', label: 'Hojas de Ruta', icon: <ClipboardList size={20} />, badge: selectedHojaRuta ? selectedHojaRuta.Hoja_de_ruta : null },
    { id: 'lugares', label: 'Lugares de Entrega', icon: <MapPin size={20} />, badge: selectedLugar ? 'Activo' : null },
    { id: 'novedades', label: 'Novedades', icon: <AlertCircle size={20} />, badge: null },
    { id: 'retornables', label: 'Retornables (Cajones/Pallets)', icon: <Boxes size={20} />, badge: null },
    { id: 'firmas', label: 'Firmas de Remitos', icon: <Camera size={20} />, badge: null }
  ];

  const handleItemClick = (id) => {
    onNavigate(id);
    onClose();
  };

  const handleLogout = () => {
    onClose();
    logout();
  };

  return (
    <>
      <div
        className={`drawer-overlay ${isOpen ? 'open' : ''}`}
        onClick={onClose}
      />
      <aside className={`drawer ${isOpen ? 'open' : ''} glass`}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <img src={logo} alt="Don Yeyo" style={{ height: '36px', objectFit: 'contain' }} />
            <div>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text)', margin: 0 }}>
                Menú Logística
              </h3>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                {user?.nombre || 'Chofer'}
              </span>
            </div>
          </div>
          <button type="button" className="mode-toggle" onClick={onClose} title="Cerrar menú" aria-label="Cerrar menú">
            <X size={20} />
          </button>
        </div>

        <nav className="drawer-nav-list">
          {menuItems.map((item) => {
            const isActive = currentScreen === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleItemClick(item.id)}
                className={`drawer-nav-item ${isActive ? 'active' : ''}`}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <span className="drawer-nav-icon">{item.icon}</span>
                  <span>{item.label}</span>
                </div>
                {item.badge && (
                  <span className="drawer-badge primary">{item.badge}</span>
                )}
              </button>
            );
          })}

          {onOpenHelp && (
            <button onClick={() => { onClose(); onOpenHelp(); }} className="drawer-nav-item">
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <span className="drawer-nav-icon"><HelpCircle size={20} /></span>
                <span>Ayuda / Manual</span>
              </div>
            </button>
          )}

          {onOpenSugerencia && (
            <button onClick={() => { onClose(); onOpenSugerencia(); }} className="drawer-nav-item">
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <span className="drawer-nav-icon" style={{ color: '#d97706' }}><Lightbulb size={20} /></span>
                <span>Sugerir una mejora</span>
              </div>
            </button>
          )}

          <div className="drawer-footer-actions">
            {impersonationEnabled && availableUsers.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '6px' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                  Simular Usuario (Testing)
                </span>
                <select
                  value={user?.email || ''}
                  onChange={(e) => {
                    const targetEmail = e.target.value;
                    if (targetEmail && targetEmail !== user?.email) {
                      onClose();
                      impersonateUser(targetEmail);
                    }
                  }}
                  style={{
                    height: '38px',
                    padding: '0 10px',
                    borderRadius: '10px',
                    border: '1px solid var(--border)',
                    background: 'var(--surface)',
                    color: 'var(--text)',
                    fontSize: '0.8rem',
                    fontWeight: 600
                  }}
                >
                  {availableUsers.map((u) => (
                    <option key={u.id} value={u.email}>
                      {u.nombre} ({u.rol})
                    </option>
                  ))}
                </select>
                {showStopImpersonating && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      stopImpersonating();
                    }}
                    style={{
                      height: '36px',
                      borderRadius: '10px',
                      border: '1px solid #d97706',
                      background: '#fef3c7',
                      color: '#92400e',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    Volver a SysAdmin
                  </button>
                )}
              </div>
            )}

            <button onClick={toggleTheme} className="drawer-action-btn">
              {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
              <span>{theme === 'light' ? 'Activar Modo Oscuro' : 'Activar Modo Claro'}</span>
            </button>

            <button onClick={handleLogout} className="drawer-action-btn logout">
              <LogOut size={18} />
              <span>Cerrar Sesión</span>
            </button>
          </div>
        </nav>

        <div style={{ marginTop: '16px', paddingTop: '10px', flexShrink: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
          <span style={{ fontWeight: 800 }}>DON YEYO S.A.</span>
          <span>v{appVersion}</span>
        </div>
      </aside>
    </>
  );
}
