import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * Selector desplegable de motivos filtrado estrictamente a ENTREGA y DEVOLUCION,
 * ordenado por tipo y luego alfabéticamente, con badge de color (verde/naranja).
 */
export default function MotivoSelect({
  motivos = [],
  value,
  disabled = false,
  onChange,
  placeholder = 'Seleccionar motivo...'
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  const sortedMotivos = useMemo(() => {
    return (motivos || [])
      .map((m) => ({
        ...m,
        tipo_norm: String(m.tipo_novedad || '').trim().toUpperCase()
      }))
      .filter((m) => m.tipo_norm === 'ENTREGA' || m.tipo_norm === 'DEVOLUCION')
      .sort((a, b) => {
        if (a.tipo_norm !== b.tipo_norm) {
          return a.tipo_norm === 'ENTREGA' ? -1 : 1;
        }
        return String(a.descripcion || '').localeCompare(String(b.descripcion || ''), 'es');
      });
  }, [motivos]);

  const selected = useMemo(
    () => sortedMotivos.find((m) => Number(m.codigo) === Number(value)) || null,
    [sortedMotivos, value]
  );

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  return (
    <div className="motivo-select" ref={wrapRef}>
      <button
        type="button"
        className={`motivo-select-trigger ${!selected ? 'empty' : ''} ${disabled ? 'disabled' : ''}`}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Motivo de novedad"
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
      >
        <span className="motivo-select-value">
          {selected ? (
            <>
              <span className="motivo-select-text">{selected.descripcion}</span>
              <span className={`motivo-badge ${selected.tipo_norm === 'ENTREGA' ? 'entrega' : 'devolucion'}`}>
                {selected.tipo_norm === 'ENTREGA' ? 'ENTREGA' : 'DEVOLUCIÓN'}
              </span>
            </>
          ) : (
            <span className="motivo-select-placeholder">{placeholder}</span>
          )}
        </span>
        <ChevronDown size={16} className={`motivo-select-chevron ${open ? 'open' : ''}`} />
      </button>

      {open && (
        <div className="motivo-select-list" role="listbox">
          {sortedMotivos.length === 0 ? (
            <div className="motivo-select-empty">No hay motivos disponibles</div>
          ) : (
            sortedMotivos.map((m) => {
              const isSelected = Number(m.codigo) === Number(value);
              return (
                <button
                  key={m.codigo}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`motivo-select-option ${isSelected ? 'selected' : ''}`}
                  onClick={() => {
                    setOpen(false);
                    if (onChange) onChange(m);
                  }}
                >
                  <span className="motivo-select-text">{m.descripcion}</span>
                  <span className={`motivo-badge ${m.tipo_norm === 'ENTREGA' ? 'entrega' : 'devolucion'}`}>
                    {m.tipo_norm === 'ENTREGA' ? 'ENTREGA' : 'DEVOLUCIÓN'}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
