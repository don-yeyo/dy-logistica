import React, { useRef, useState, useEffect } from 'react';
import { Camera, Trash2, RefreshCw, CheckCircle2 } from 'lucide-react';
import { compressImage } from '../services/imageCompressor';
import AlertModal from './AlertModal';

export default function CameraCapture({
  initialPhotoUrl,
  fallbackPhotoUrl = null,
  onPhotoCaptured,
  onPhotoRemoved,
  required = false,
  buttonLabel = '',
  variant = 'compact',
  emptyLabel = 'Tocar para tomar una foto'
}) {
  const fileInputRef = useRef(null);
  const [compressing, setCompressing] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(initialPhotoUrl || null);
  const [imgLoadError, setImgLoadError] = useState(false);
  const [triedFallback, setTriedFallback] = useState(false);
  const [stats, setStats] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);

  useEffect(() => {
    setPreviewUrl(initialPhotoUrl || null);
    setImgLoadError(false);
    setTriedFallback(false);
    if (!initialPhotoUrl) {
      setStats(null);
    }
  }, [initialPhotoUrl]);

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setCompressing(true);
      const result = await compressImage(file, { quality: 0.70 });

      setPreviewUrl(result.dataUrl);
      setImgLoadError(false);
      setTriedFallback(false);
      setStats({
        originalSizeKb: result.originalSizeKb,
        compressedSizeKb: result.compressedSizeKb,
        reductionPct: result.reductionPct
      });

      if (onPhotoCaptured) {
        onPhotoCaptured({
          file: result.file,
          dataUrl: result.dataUrl,
          blob: result.blob,
          stats: {
            originalSizeKb: result.originalSizeKb,
            compressedSizeKb: result.compressedSizeKb,
            reductionPct: result.reductionPct
          }
        });
      }
    } catch (error) {
      console.error('[Camera] Error al comprimir imagen:', error);
      setErrorMessage(error.message || 'No se pudo procesar la fotografía seleccionada.');
    } finally {
      setCompressing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleRemove = (e) => {
    if (e) e.stopPropagation();
    setPreviewUrl(null);
    setImgLoadError(false);
    setTriedFallback(false);
    setStats(null);
    if (onPhotoRemoved) {
      onPhotoRemoved();
    }
  };

  const handleImgError = () => {
    if (fallbackPhotoUrl && !triedFallback && previewUrl !== fallbackPhotoUrl) {
      setTriedFallback(true);
      setPreviewUrl(fallbackPhotoUrl);
      return;
    }
    setImgLoadError(true);
  };

  return (
    <div className={variant === 'card' ? 'evidence-slot-wrap' : 'photo-module-compact'}>
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
      />

      {variant === 'card' ? (
        previewUrl ? (
          <div
            className="evidence-tile evidence-tile-filled"
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            aria-label="Foto del remito cargada, tocar para reemplazar"
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
          >
            {imgLoadError ? (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  padding: '12px',
                  textAlign: 'center',
                  color: '#e2e8f0'
                }}
              >
                <Camera size={24} />
                <span style={{ fontSize: '0.78rem', fontWeight: 700, lineHeight: 1.3 }}>
                  Foto guardada (vista previa no disponible · tocar para reemplazar)
                </span>
              </div>
            ) : (
              <img
                src={previewUrl}
                alt="Foto del remito"
                className="evidence-tile-img"
                onError={handleImgError}
              />
            )}
            <div className="evidence-tile-actions">
              <button
                type="button"
                className="evidence-float-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
                title="Cambiar foto"
                aria-label="Cambiar foto"
              >
                <RefreshCw size={15} />
              </button>
              <button
                type="button"
                className="evidence-float-btn danger"
                onClick={handleRemove}
                title="Eliminar foto"
                aria-label="Eliminar foto"
              >
                <Trash2 size={15} />
              </button>
            </div>
            <div className="evidence-tile-badge">
              <CheckCircle2 size={13} />
              <span>Foto adjunta{stats ? ` · ${stats.compressedSizeKb} KB` : ''}</span>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="evidence-tile evidence-tile-empty"
            onClick={() => fileInputRef.current?.click()}
            disabled={compressing}
          >
            {compressing ? (
              <>
                <RefreshCw size={28} className="spin" />
                <span className="evidence-empty-title">Optimizando foto...</span>
              </>
            ) : (
              <>
                <div className="evidence-empty-icon">
                  <Camera size={28} />
                </div>
                <span className="evidence-empty-title">{emptyLabel}</span>
              </>
            )}
          </button>
        )
      ) : previewUrl ? (
        <div className="photo-attached-strip">
          <img src={previewUrl} alt="Foto" className="photo-thumb-compact" />
          <div className="photo-attached-info">
            <div className="photo-attached-title">
              <CheckCircle2 size={14} style={{ color: '#10b981' }} />
              <span>Foto adjunta</span>
              {stats && <span className="photo-size-tag">({stats.compressedSizeKb} KB)</span>}
            </div>
          </div>
          <button
            type="button"
            className="photo-retake-btn"
            onClick={() => fileInputRef.current?.click()}
            title="Cambiar foto"
          >
            <RefreshCw size={14} />
          </button>
          <button
            type="button"
            className="photo-delete-btn"
            onClick={handleRemove}
            title="Eliminar foto"
          >
            <Trash2 size={14} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="camera-btn-compact"
          onClick={() => fileInputRef.current?.click()}
          disabled={compressing}
        >
          {compressing ? (
            <>
              <RefreshCw size={16} className="spin" />
              <span>Optimizando foto al 70%...</span>
            </>
          ) : (
            <>
              <Camera size={16} />
              <span>
                {buttonLabel ||
                  (required ? 'Tomar Foto del Remito (Obligatorio)' : 'Tomar Foto del Documento (Opcional)')}
              </span>
            </>
          )}
        </button>
      )}

      {/* Modal de Error Estilizado */}
      <AlertModal
        isOpen={Boolean(errorMessage)}
        onClose={() => setErrorMessage(null)}
        type="error"
        title="Error de Cámara / Imagen"
        message={errorMessage}
      />
    </div>
  );
}
