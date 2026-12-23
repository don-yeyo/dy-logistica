import React from 'react';
import { createPortal } from 'react-dom';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw, X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

export default function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      const intervalMs = Math.max(
        parseInt(import.meta.env.VITE_VERSION_CHECK_INTERVAL || '300000', 10) || 300000,
        30000
      );
      if (import.meta.env.VITE_ENABLE_VERSION_CHECK !== 'false') {
        setInterval(() => {
          registration.update().catch(() => {});
        }, intervalMs);
      }
    }
  });

  useBodyScrollLock(Boolean(needRefresh));

  if (!needRefresh || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Nueva versión disponible"
    >
      <div
        className="modal-card glass"
        style={{
          width: '100%',
          maxWidth: '380px',
          background: 'var(--surface)',
          borderRadius: '20px',
          padding: '22px 20px',
          textAlign: 'center',
          border: '1px solid var(--border)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '12px',
          position: 'relative'
        }}
      >
        <button
          type="button"
          className="mode-toggle"
          onClick={() => setNeedRefresh(false)}
          aria-label="Más tarde"
          style={{ position: 'absolute', top: '12px', right: '12px', width: '34px', height: '34px' }}
        >
          <X size={18} />
        </button>

        <div
          style={{
            width: '48px',
            height: '48px',
            borderRadius: '50%',
            background: 'rgba(13, 44, 92, 0.1)',
            color: 'var(--dy-blue)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <RefreshCw size={24} />
        </div>

        <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, color: 'var(--text)' }}>
          Actualización disponible
        </h3>
        <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
          Hay una nueva versión de Don Yeyo Logística lista para instalar.
        </p>
        <div style={{ display: 'flex', gap: '10px', width: '100%', marginTop: '6px' }}>
          <button
            type="button"
            className="admin-btn admin-btn-ghost"
            style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--border)' }}
            onClick={() => setNeedRefresh(false)}
          >
            Más tarde
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            style={{ flex: 1, justifyContent: 'center' }}
            onClick={() => updateServiceWorker(true)}
          >
            Actualizar
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
