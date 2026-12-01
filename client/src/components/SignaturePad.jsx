import React, { useRef, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { PenTool, Eraser, Check, X, Trash2 } from 'lucide-react';

/**
 * Componente táctil de Firma Digital del Receptor + DNI y Aclaración.
 * Abre un lienzo cómodo casi a pantalla completa e integra DNI / Aclaración con placeholders limpios.
 */
export default function SignaturePad({
  signatureDataUrl,
  aclaracion = '',
  dni = '',
  ejemplarLabel = '',
  required = false,
  requireSignature = true,
  requireDni = true,
  variant = 'compact',
  emptyLabel = 'Tocar para firmar',
  onConfirm,
  onClear
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [localAclaracion, setLocalAclaracion] = useState(aclaracion);
  const [localDni, setLocalDni] = useState(dni);
  const [hasStroke, setHasStroke] = useState(Boolean(signatureDataUrl));
  const [imgLoadError, setImgLoadError] = useState(false);

  const canvasRef = useRef(null);
  const isDrawingRef = useRef(false);
  const didModifyStrokeRef = useRef(false);

  useEffect(() => {
    setLocalAclaracion(aclaracion || '');
    setLocalDni(dni || '');
  }, [aclaracion, dni]);

  useEffect(() => {
    setImgLoadError(false);
  }, [signatureDataUrl]);

  useEffect(() => {
    if (!isOpen || !canvasRef.current) return;
    didModifyStrokeRef.current = false;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (signatureDataUrl) {
      setHasStroke(true);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        setHasStroke(true);
      };
      img.src = signatureDataUrl;
    } else {
      setHasStroke(false);
    }
  }, [isOpen, signatureDataUrl]);

  const getPointerPos = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const touch = e.touches ? e.touches[0] : e;
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (touch.clientX - rect.left) * scaleX,
      y: (touch.clientY - rect.top) * scaleY
    };
  };

  const startDraw = (e) => {
    if (e.cancelable) e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const pos = getPointerPos(e);
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    isDrawingRef.current = true;
    didModifyStrokeRef.current = true;
    setHasStroke(true);
  };

  const moveDraw = (e) => {
    if (!isDrawingRef.current || !canvasRef.current) return;
    if (e.cancelable) e.preventDefault();
    const ctx = canvasRef.current.getContext('2d');
    const pos = getPointerPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  };

  const endDraw = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
  };

  const handleResetCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    didModifyStrokeRef.current = true;
    setHasStroke(false);
  };

  const handleSaveSignature = () => {
    const cleanAclaracion = localAclaracion.trim();
    const cleanDni = localDni.trim();
    const signatureChanged = Boolean(didModifyStrokeRef.current);

    if (signatureChanged) {
      const dataUrl = hasStroke && canvasRef.current ? canvasRef.current.toDataURL('image/png') : null;
      if (onConfirm) {
        onConfirm({
          firma_digital_base64: dataUrl,
          signatureChanged: true,
          firma_receptor_aclaracion: cleanAclaracion,
          firma_receptor_dni: cleanDni
        });
      }
    } else if (onConfirm) {
      onConfirm({
        signatureChanged: false,
        firma_receptor_aclaracion: cleanAclaracion,
        firma_receptor_dni: cleanDni
      });
    }
    setIsOpen(false);
  };

  const handleClearAll = (e) => {
    if (e) e.stopPropagation();
    if (onClear) onClear();
  };

  const effectiveRequireSig = requireSignature !== undefined ? requireSignature : required;
  const hasCardData = Boolean(signatureDataUrl || dni || aclaracion);

  return (
    <div className={variant === 'card' ? 'evidence-slot-wrap' : 'signature-module-compact'}>
      {variant === 'card' ? (
        hasCardData ? (
          <div
            className="evidence-tile evidence-tile-sig-filled"
            onClick={() => setIsOpen(true)}
            role="button"
            tabIndex={0}
            aria-label="Firma cargada, tocar para editar firma y DNI"
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setIsOpen(true);
              }
            }}
          >
            {signatureDataUrl && !imgLoadError ? (
              <img
                src={signatureDataUrl}
                alt="Firma digital"
                className="evidence-sig-img"
                onError={() => setImgLoadError(true)}
              />
            ) : (
              <div className="evidence-sig-missing-stroke">
                <PenTool size={22} />
                <span>{imgLoadError ? 'Firma guardada (tocar para editar)' : 'Tocar para dibujar firma'}</span>
              </div>
            )}

            <div className="evidence-tile-actions">
              <button
                type="button"
                className="evidence-float-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsOpen(true);
                }}
                title="Editar firma y datos"
                aria-label="Editar firma y datos"
              >
                <PenTool size={15} />
              </button>
              <button
                type="button"
                className="evidence-float-btn danger"
                onClick={handleClearAll}
                title="Borrar firma"
                aria-label="Borrar firma"
              >
                <Trash2 size={15} />
              </button>
            </div>

            <div className="evidence-sig-meta-strip">
              <span className="evidence-sig-dni">
                {dni ? `DNI ${dni}` : requireDni ? 'Falta DNI' : 'Sin DNI'}
              </span>
              {aclaracion && <span className="evidence-sig-acl">· {aclaracion}</span>}
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="evidence-tile evidence-tile-empty"
            onClick={() => setIsOpen(true)}
          >
            <div className="evidence-empty-icon">
              <PenTool size={28} />
            </div>
            <span className="evidence-empty-title">{emptyLabel}</span>
          </button>
        )
      ) : signatureDataUrl ? (
        <div className="photo-attached-strip">
          <img
            src={signatureDataUrl}
            alt="Firma"
            className="photo-thumb-compact"
            style={{ background: '#fff', objectFit: 'contain' }}
          />
          <div className="photo-attached-info">
            <div className="photo-attached-title">
              <PenTool size={14} style={{ color: '#0284c7' }} />
              <span>Firma digital capturada</span>
              {aclaracion && <span className="photo-size-tag">({aclaracion})</span>}
            </div>
          </div>
          <button
            type="button"
            className="photo-retake-btn"
            onClick={() => setIsOpen(true)}
            title="Volver a firmar"
          >
            <PenTool size={14} />
          </button>
          <button
            type="button"
            className="photo-delete-btn"
            onClick={handleClearAll}
            title="Borrar firma"
          >
            <Trash2 size={14} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="camera-btn-compact"
          onClick={() => setIsOpen(true)}
        >
          <PenTool size={16} />
          <span>
            Registrar Firma Digital{ejemplarLabel ? ` · ${ejemplarLabel}` : effectiveRequireSig ? ' (Obligatorio)' : ''}
          </span>
        </button>
      )}

      {isOpen && typeof document !== 'undefined' && createPortal(
        <div className="signature-fullscreen-overlay" onClick={() => setIsOpen(false)}>
          <div
            className="signature-fullscreen-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Firma digital del firmante"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="signature-fullscreen-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <PenTool size={18} style={{ color: 'var(--dy-blue)' }} />
                <h3 style={{ margin: 0, fontSize: '1rem', color: 'var(--text)' }}>
                  Firma y Datos del Firmante
                </h3>
              </div>
              <button
                type="button"
                className="mode-toggle"
                style={{ width: 34, height: 34 }}
                onClick={() => setIsOpen(false)}
                aria-label="Cerrar firma"
              >
                <X size={18} />
              </button>
            </div>

            <div className="signature-fullscreen-canvas-wrap">
              <canvas
                ref={canvasRef}
                width={720}
                height={420}
                className="signature-canvas signature-canvas-full"
                onMouseDown={startDraw}
                onMouseMove={moveDraw}
                onMouseUp={endDraw}
                onMouseLeave={endDraw}
                onTouchStart={startDraw}
                onTouchMove={moveDraw}
                onTouchEnd={endDraw}
              />
              {!hasStroke && (
                <span className="signature-watermark">Firme aquí con su dedo</span>
              )}
            </div>

            <div className="signature-fullscreen-inputs">
              <input
                type="text"
                inputMode="numeric"
                aria-label="DNI del firmante"
                className="login-input signature-input-field"
                placeholder={requireDni ? 'DNI del firmante * (solo números)' : 'DNI del firmante (opcional)'}
                value={localDni}
                onChange={(e) => setLocalDni(e.target.value.replace(/\D/g, '').slice(0, 12))}
              />
              <input
                type="text"
                aria-label="Aclaración del firmante"
                className="login-input signature-input-field"
                placeholder="Aclaración / Nombre y apellido (opcional)"
                value={localAclaracion}
                onChange={(e) => setLocalAclaracion(e.target.value)}
              />
            </div>

            <div className="signature-fullscreen-footer">
              <button
                type="button"
                className="drawer-action-btn"
                style={{ width: 'auto', flex: '0 0 auto', justifyContent: 'center', padding: '0 14px', minHeight: 46 }}
                onClick={handleResetCanvas}
              >
                <Eraser size={16} />
                <span>Limpiar</span>
              </button>

              <button
                type="button"
                className="btn-login-primary"
                style={{ flex: 1, minHeight: 46 }}
                onClick={handleSaveSignature}
              >
                <Check size={18} />
                <span>Confirmar Firma</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
