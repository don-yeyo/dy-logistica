import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, HelpCircle, X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

const VARIANT_STYLES = {
  danger: {
    icon: AlertTriangle,
    bg: 'rgba(239, 68, 68, 0.14)',
    color: '#dc2626',
    btnBg: '#dc2626'
  },
  warning: {
    icon: AlertTriangle,
    bg: 'rgba(245, 158, 11, 0.16)',
    color: '#d97706',
    btnBg: '#d97706'
  },
  primary: {
    icon: HelpCircle,
    bg: 'rgba(13, 44, 92, 0.12)',
    color: 'var(--dy-blue)',
    btnBg: 'var(--dy-blue)'
  }
};

export default function ConfirmModal({
  isOpen,
  title = 'Confirmar acción',
  message,
  confirmText = 'Confirmar',
  cancelText = 'Cancelar',
  variant = 'danger',
  loading = false,
  onConfirm,
  onCancel
}) {
  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !loading && typeof onCancel === 'function') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, loading, onCancel]);

  if (!isOpen || typeof document === 'undefined') return null;

  const cfg = VARIANT_STYLES[variant] || VARIANT_STYLES.danger;
  const Icon = cfg.icon;

  return createPortal(
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={() => !loading && onCancel && onCancel()}
    >
      <div
        className="modal-card glass"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '400px',
          background: 'var(--surface)',
          borderRadius: '20px',
          padding: '24px 20px',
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
          onClick={() => !loading && onCancel && onCancel()}
          disabled={loading}
          aria-label="Cerrar"
          style={{ position: 'absolute', top: '12px', right: '12px', width: '34px', height: '34px' }}
        >
          <X size={18} />
        </button>

        <div
          style={{
            width: '52px',
            height: '52px',
            borderRadius: '50%',
            background: cfg.bg,
            color: cfg.color,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginTop: '4px'
          }}
        >
          <Icon size={26} />
        </div>

        <h3 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 800, color: 'var(--text)' }}>
          {title}
        </h3>

        {message && (
          <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.45, color: 'var(--text-muted)' }}>
            {message}
          </p>
        )}

        <div style={{ display: 'flex', gap: '10px', width: '100%', marginTop: '8px' }}>
          <button
            type="button"
            className="admin-btn admin-btn-ghost"
            style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--border)', minHeight: '40px' }}
            disabled={loading}
            onClick={onCancel}
          >
            {cancelText}
          </button>
          <button
            type="button"
            className="admin-btn"
            style={{
              flex: 1,
              justifyContent: 'center',
              background: cfg.btnBg,
              color: '#ffffff',
              minHeight: '40px'
            }}
            disabled={loading}
            onClick={onConfirm}
          >
            {loading ? 'Procesando...' : confirmText}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
