import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { submitControlRemito, uploadFotoRemito } from '../services/api';
import { queuePendingControl } from '../services/offlineStorage';
import { getHojaRutaDraft, patchRemitoItemDraft } from '../services/draftStorage';
import { dataUrlToFile, isConnectivityError } from '../services/draftSaver';
import { getRemitoValidationRules } from '../config/remitosConfig';
import { useAuth } from '../config/AuthContext';
import CameraCapture from '../components/CameraCapture';
import SignaturePad from '../components/SignaturePad';
import BottomBar from '../components/BottomBar';
import AlertModal from '../components/AlertModal';
import {
  Building2,
  Truck,
  MapPin,
  Calendar,
  CheckCircle2,
  Check,
  AlertTriangle,
  Info,
  RefreshCw,
  UserCheck
} from 'lucide-react';

const DNI_REGEX = /^\d{6,12}$/;

const ESTADO_LABELS = {
  PENDIENTE: 'Pendiente',
  FIRMADO_CLIENTE: 'Firmado (Cliente)',
  FIRMADO_INTERMEDIARIO: 'Firmado (Distribuidor / Intermediario)',
  FIRMADO_AMBOS: 'Firmado (Ambos)',
  NO_FIRMADO: 'Sin firma'
};

function buildInitialControl(remito) {
  const firstEj = Array.isArray(remito.ejemplares) && remito.ejemplares.length > 0 ? remito.ejemplares[0] : null;
  const anyCliente =
    Boolean(remito.tiene_firma_cliente) ||
    remito.estado_firma === 'FIRMADO_CLIENTE' ||
    remito.estado_firma === 'FIRMADO_AMBOS' ||
    Boolean(firstEj?.firmado_cliente);
  const anyInterm =
    Boolean(remito.tiene_firma_intermediario) ||
    remito.estado_firma === 'FIRMADO_INTERMEDIARIO' ||
    remito.estado_firma === 'FIRMADO_AMBOS' ||
    Boolean(firstEj?.firmado_intermediario);

  return {
    firmado_cliente: anyCliente,
    firmado_intermediario: anyInterm,
    observaciones: remito.observaciones || firstEj?.observaciones || '',
    foto_url: remito.foto_url || firstEj?.foto_url || null,
    foto_sharepoint_url: remito.foto_sharepoint_url || firstEj?.foto_sharepoint_url || null,
    foto_nombre_archivo: remito.foto_nombre_archivo || firstEj?.foto_nombre_archivo || null,
    firma_digital_base64: remito.firma_digital_base64 || firstEj?.firma_digital_base64 || null,
    firma_receptor_aclaracion: remito.firma_receptor_aclaracion || firstEj?.firma_receptor_aclaracion || '',
    firma_receptor_dni: remito.firma_receptor_dni || firstEj?.firma_receptor_dni || '',
    capturedPhoto: null
  };
}

function serializeControlSnapshot(ctrl) {
  return {
    control: {
      firmado_cliente: Boolean(ctrl.firmado_cliente),
      firmado_intermediario: Boolean(ctrl.firmado_intermediario),
      observaciones: ctrl.observaciones || '',
      foto_url: ctrl.foto_url || null,
      foto_sharepoint_url: ctrl.foto_sharepoint_url || null,
      foto_nombre_archivo: ctrl.foto_nombre_archivo || null,
      firma_digital_base64: ctrl.firma_digital_base64 || null,
      firma_receptor_aclaracion: ctrl.firma_receptor_aclaracion || '',
      firma_receptor_dni: ctrl.firma_receptor_dni || '',
      capturedPhotoDataUrl: ctrl.capturedPhoto?.dataUrl || null
    }
  };
}

function hydrateSavedControl(savedDraft, fallbackControl) {
  if (!savedDraft) return fallbackControl;

  if (savedDraft.control) {
    const c = savedDraft.control;
    return {
      ...fallbackControl,
      ...c,
      capturedPhoto: c.capturedPhotoDataUrl ? { dataUrl: c.capturedPhotoDataUrl } : null
    };
  }

  // Compatibilidad con borradores previos con estructura ejemplaresMap
  if (savedDraft.ejemplaresMap) {
    const list = Object.values(savedDraft.ejemplaresMap).filter(Boolean);
    if (list.length > 0) {
      const first = list[0];
      const legacySig = savedDraft.signatureInfo || {};
      return {
        ...fallbackControl,
        firmado_cliente: list.some((e) => Boolean(e.firmado_cliente)),
        firmado_intermediario: list.some((e) => Boolean(e.firmado_intermediario)),
        observaciones: first.observaciones || fallbackControl.observaciones,
        foto_url: first.foto_url || null,
        foto_sharepoint_url: first.foto_sharepoint_url || null,
        foto_nombre_archivo: first.foto_nombre_archivo || null,
        firma_digital_base64: first.firma_digital_base64 || legacySig.firma_digital_base64 || null,
        firma_receptor_aclaracion:
          first.firma_receptor_aclaracion || legacySig.firma_receptor_aclaracion || '',
        firma_receptor_dni: first.firma_receptor_dni || legacySig.firma_receptor_dni || '',
        capturedPhoto: first.capturedPhotoDataUrl ? { dataUrl: first.capturedPhotoDataUrl } : null
      };
    }
  }

  return fallbackControl;
}

export default function RemitoDetail({ remito, hojaRuta, selectedLugar = '', onBack, onSaved }) {
  const { user, refreshPendingCount } = useAuth();
  const initialSnapshotRef = useRef('');
  const containerRef = useRef(null);
  const rules = getRemitoValidationRules();

  const [control, setControl] = useState(() => buildInitialControl(remito));
  const [saving, setSaving] = useState(false);
  const [confirmOverwriteOpen, setConfirmOverwriteOpen] = useState(false);
  const [successModal, setSuccessModal] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
    }
  }, [remito?.id]);

  useEffect(() => {
    const base = buildInitialControl(remito);
    initialSnapshotRef.current = JSON.stringify(serializeControlSnapshot(base));

    const savedDraft =
      getHojaRutaDraft(user?.email, hojaRuta?.Transaccionid, selectedLugar).remitos?.byRemitoId?.[
        String(remito.id)
      ];

    setControl(hydrateSavedControl(savedDraft, base));
  }, [remito, user?.email, hojaRuta?.Transaccionid, selectedLugar]);

  useEffect(() => {
    const onExternalSaved = (e) => {
      const sameTx = Number(e.detail?.transaccionId) === Number(hojaRuta?.Transaccionid);
      const sameLugar =
        !e.detail?.lugar ||
        String(e.detail.lugar).trim().toLowerCase() === String(selectedLugar || '').trim().toLowerCase();
      if (sameTx && sameLugar && Array.isArray(e.detail?.sections) && e.detail.sections.includes('remitos')) {
        if (onSaved) onSaved(remito);
      }
    };
    window.addEventListener('dy-draft-saved', onExternalSaved);
    return () => window.removeEventListener('dy-draft-saved', onExternalSaved);
  }, [hojaRuta?.Transaccionid, selectedLugar, onSaved, remito]);

  const syncRemitoDraft = useCallback(
    (nextControl) => {
      if (!user?.email || !hojaRuta?.Transaccionid || !remito?.id) return;
      const snapshot = serializeControlSnapshot(nextControl);
      const changed = JSON.stringify(snapshot) !== initialSnapshotRef.current;

      if (changed) {
        patchRemitoItemDraft(
          user.email,
          hojaRuta.Transaccionid,
          remito.id,
          {
            remitoId: remito.id,
            comprobante: remito.finne_Comprobante || null,
            id_etapa: remito.id_etapa || null,
            control: snapshot.control
          },
          selectedLugar
        );
      } else {
        patchRemitoItemDraft(user.email, hojaRuta.Transaccionid, remito.id, null, selectedLugar);
      }
    },
    [user?.email, hojaRuta?.Transaccionid, selectedLugar, remito?.id, remito?.finne_Comprobante, remito?.id_etapa]
  );

  const updateControl = (patchOrUpdater) => {
    setControl((prev) => {
      const next =
        typeof patchOrUpdater === 'function' ? patchOrUpdater(prev) : { ...prev, ...patchOrUpdater };
      syncRemitoDraft(next);
      return next;
    });
  };

  let formattedDate = remito.finne_Fecha || '';
  if (formattedDate.includes('T')) {
    formattedDate = formattedDate.split('T')[0];
  }

  const yaRegistrado = Boolean(
    remito.ya_registrado || (remito.estado_firma && remito.estado_firma !== 'PENDIENTE')
  );
  const esDeOtraHr = Boolean(
    remito.hoja_ruta_transaccion_id &&
      hojaRuta?.Transaccionid &&
      Number(remito.hoja_ruta_transaccion_id) !== Number(hojaRuta.Transaccionid)
  );

  const hasSigner = Boolean(control.firmado_cliente || control.firmado_intermediario);
  const hasPhoto = Boolean(control.capturedPhoto?.dataUrl || control.foto_sharepoint_url || control.foto_url);
  const hasSignature = Boolean(control.firma_digital_base64);
  const hasValidDni = DNI_REGEX.test(String(control.firma_receptor_dni || '').trim());

  const missingRequirements = [];
  if (!hasSigner) missingRequirements.push('Firmante (Cliente y/o Distribuidor)');
  if (rules.requirePhoto && !hasPhoto) missingRequirements.push('Foto del remito físico');
  if (rules.requireSignature && !hasSignature) missingRequirements.push('Firma digital en pantalla');
  if (rules.requireDni && !hasValidDni) missingRequirements.push('DNI numérico (6 a 12 dígitos)');

  const canConfirm = missingRequirements.length === 0;

  const executeSave = async () => {
    if (!canConfirm) {
      setErrorMessage(`Completá los requisitos obligatorios: ${missingRequirements.join(', ')}.`);
      return;
    }

    try {
      setSaving(true);
      let fotoUrl = control.foto_url || null;
      let fotoSharepointUrl = control.foto_sharepoint_url || null;
      let fotoNombreArchivo = control.foto_nombre_archivo || null;

      const photoFile =
        control.capturedPhoto?.file ||
        (control.capturedPhoto?.dataUrl
          ? dataUrlToFile(control.capturedPhoto.dataUrl, `remito_${remito.id}.jpg`)
          : null);

      if (photoFile && navigator.onLine) {
        const formData = new FormData();
        formData.append('foto', photoFile);
        formData.append('remito_id', remito.id);
        formData.append('comprobante', remito.finne_Comprobante || '');
        formData.append('ejemplar', 'ORIGINAL');

        const uploadRes = await uploadFotoRemito(formData);
        if (uploadRes && uploadRes.ok && uploadRes.foto) {
          fotoUrl = uploadRes.foto.url;
          fotoNombreArchivo = uploadRes.foto.fileName;
          fotoSharepointUrl = uploadRes.foto.sharepointUrl;
        }
      }

      const firmadoCliente = Boolean(control.firmado_cliente);
      const firmadoInterm = Boolean(control.firmado_intermediario);
      const estadoConsolidado =
        firmadoCliente && firmadoInterm
          ? 'FIRMADO_AMBOS'
          : firmadoCliente
            ? 'FIRMADO_CLIENTE'
            : 'FIRMADO_INTERMEDIARIO';

      const payload = {
        firmado_cliente: firmadoCliente,
        firmado_intermediario: firmadoInterm,
        no_firmado: false,
        observaciones: control.observaciones || '',
        foto_url: fotoUrl,
        foto_sharepoint_url: fotoSharepointUrl,
        foto_nombre_archivo: fotoNombreArchivo,
        firma_digital_base64: control.firma_digital_base64 || null,
        firma_receptor_aclaracion: String(control.firma_receptor_aclaracion || '').trim() || null,
        firma_receptor_dni: String(control.firma_receptor_dni || '').trim() || null,
        ejemplar: 'ORIGINAL',
        estado_firma: estadoConsolidado,
        id_etapa: remito.id_etapa || null,
        comprobante: remito.finne_Comprobante || null,
        sincronizado_offline: !navigator.onLine ? 1 : 0
      };

      if (navigator.onLine) {
        try {
          await submitControlRemito(remito.id, payload);
        } catch (netErr) {
          if (!isConnectivityError(netErr)) throw netErr;
          await queuePendingControl({
            op_type: 'remito',
            remito_id: remito.id,
            comprobante: remito.finne_Comprobante,
            ...payload,
            sincronizado_offline: 1
          });
          await refreshPendingCount();
        }
      } else {
        await queuePendingControl({
          op_type: 'remito',
          remito_id: remito.id,
          comprobante: remito.finne_Comprobante,
          ...payload
        });
        await refreshPendingCount();
      }

      if (user?.email && hojaRuta?.Transaccionid) {
        patchRemitoItemDraft(user.email, hojaRuta.Transaccionid, remito.id, null, selectedLugar);
      }

      setSuccessModal(true);
      setTimeout(() => {
        setSuccessModal(false);
        if (onSaved) onSaved({ ...remito, ...payload });
        if (onBack) onBack();
      }, 1100);
    } catch (error) {
      console.error('[RemitoDetail] Error al guardar control:', error);
      setErrorMessage(
        error?.response?.data?.error ||
          error?.message ||
          'Ocurrió un error inesperado al guardar el control del remito.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmClick = () => {
    if (!canConfirm) return;
    if (yaRegistrado) {
      setConfirmOverwriteOpen(true);
      return;
    }
    executeSave();
  };

  return (
    <div ref={containerRef} className="detail-container-no-scroll">
      {/* Cabecera Resumen del Remito */}
      <div className="remito-summary-card">
        <div className="remito-summary-top">
          <span className="remito-summary-cbte">{remito.finne_Comprobante || 'Sin Comprobante'}</span>
          <span className="remito-summary-date">
            <Calendar size={12} />
            {formattedDate}
          </span>
        </div>

        <div className="remito-summary-client">
          {remito.finne_CodigoCliente ? `${remito.finne_CodigoCliente} - ` : ''}
          {remito.finne_Cliente || 'Cliente no especificado'}
        </div>

        {(remito.finne_domicilio || remito.nro_hoja_ruta) && (
          <div className="remito-summary-address">
            <MapPin size={12} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />
            <span>
              {remito.finne_domicilio || 'Domicilio en hoja de ruta'}
              {remito.nro_hoja_ruta ? ` · HR ${remito.nro_hoja_ruta}` : ''}
            </span>
          </div>
        )}
      </div>

      {esDeOtraHr && (
        <div className="remito-notice-banner info">
          <Info size={18} style={{ flexShrink: 0 }} />
          <span>
            Este remito pertenece a otra Hoja de Ruta (HR {remito.nro_hoja_ruta || remito.hoja_ruta_transaccion_id}). Se registrará igualmente bajo tu usuario en este viaje.
          </span>
        </div>
      )}

      {yaRegistrado && (
        <div className="remito-notice-banner warn">
          <AlertTriangle size={18} style={{ flexShrink: 0 }} />
          <span>
            Remito ya registrado ({ESTADO_LABELS[remito.estado_firma] || remito.estado_firma}). Podés sumar la firma faltante o actualizar la evidencia.
          </span>
        </div>
      )}

      <div className="remito-control-panel">
        {/* 1. FIRMANTES (SELECCIÓN MÚLTIPLE) */}
        <div className="detail-section-compact">
          <div className="section-label-compact">
            <CheckCircle2 size={18} style={{ color: 'var(--dy-blue)' }} />
            <span>Firmantes del remito (selección múltiple) *</span>
          </div>
          <div className="firma-multi-hint">
            Marcá <strong>Firma Cliente</strong>, <strong>Firma Distribuidor / Intermediario</strong> o ambos.
          </div>

          <div className="firma-grid-2col">
            <button
              type="button"
              className={`firma-btn-3col btn-cliente ${control.firmado_cliente ? 'selected' : ''}`}
              onClick={() => updateControl({ firmado_cliente: !control.firmado_cliente })}
            >
              <Building2 size={20} />
              <span>Firma Cliente</span>
            </button>

            <button
              type="button"
              className={`firma-btn-3col btn-interm ${control.firmado_intermediario ? 'selected' : ''}`}
              onClick={() => updateControl({ firmado_intermediario: !control.firmado_intermediario })}
            >
              <Truck size={20} />
              <span>Firma Distribuidor / Intermediario</span>
            </button>
          </div>
        </div>

        {/* 2. FOTO DEL REMITO FÍSICO */}
        <div className="detail-section-compact">
          <CameraCapture
            required={rules.requirePhoto}
            initialPhotoUrl={
              control.capturedPhoto?.dataUrl ||
              control.foto_sharepoint_url ||
              control.foto_url ||
              null
            }
            onPhotoCaptured={(photoData) => updateControl({ capturedPhoto: photoData })}
            onPhotoRemoved={() =>
              updateControl({
                capturedPhoto: null,
                foto_url: null,
                foto_sharepoint_url: null,
                foto_nombre_archivo: null
              })
            }
          />
        </div>

        {/* 3. FIRMA DIGITAL EN PANTALLA */}
        <div className="detail-section-compact">
          <SignaturePad
            required={rules.requireSignature}
            signatureDataUrl={control.firma_digital_base64 || null}
            aclaracion={control.firma_receptor_aclaracion || ''}
            dni={control.firma_receptor_dni || ''}
            onConfirm={(sigData) => updateControl(sigData)}
            onClear={() =>
              updateControl({
                firma_digital_base64: null
              })
            }
          />
        </div>

        {/* 4. IDENTIFICACIÓN DEL FIRMANTE */}
        <div className="detail-section-compact">
          <div className="section-label-compact" style={{ marginBottom: 6 }}>
            <UserCheck size={17} style={{ color: 'var(--dy-blue)' }} />
            <span>Identificación del firmante</span>
          </div>
          <div className="dni-aclaracion-grid">
            <div>
              <label className="dev-col-label" htmlFor="remito-dni-input">
                DNI del Firmante {rules.requireDni ? '*' : '(opcional)'}
              </label>
              <input
                id="remito-dni-input"
                type="text"
                inputMode="numeric"
                className="login-input"
                style={{ paddingLeft: 12, height: 42, fontSize: '0.9rem' }}
                placeholder="Solo números (6 a 12 dígitos)"
                value={control.firma_receptor_dni || ''}
                onChange={(e) =>
                  updateControl({
                    firma_receptor_dni: e.target.value.replace(/\D/g, '').slice(0, 12)
                  })
                }
              />
            </div>
            <div>
              <label className="dev-col-label" htmlFor="remito-aclaracion-input">
                Aclaración / Nombre (opcional)
              </label>
              <input
                id="remito-aclaracion-input"
                type="text"
                className="login-input"
                style={{ paddingLeft: 12, height: 42, fontSize: '0.9rem' }}
                placeholder="Nombre y apellido quien recibe"
                value={control.firma_receptor_aclaracion || ''}
                onChange={(e) =>
                  updateControl({ firma_receptor_aclaracion: e.target.value })
                }
              />
            </div>
          </div>
        </div>

        {/* 5. OBSERVACIONES (OPCIONAL) */}
        <div className="detail-section-compact detail-section-obs">
          <textarea
            className="obs-textarea-compact"
            value={control.observaciones || ''}
            onChange={(e) => updateControl({ observaciones: e.target.value })}
            placeholder="Observaciones del remito (opcional)"
          />
        </div>

        {/* CHECKLIST DE REQUISITOS PENDIENTES */}
        {!canConfirm && (
          <div className="remito-checklist">
            <strong>Falta completar para guardar:</strong>{' '}
            {missingRequirements.join(' · ')}
          </div>
        )}
      </div>

      {/* BOTTOM ACTION BAR FIJA */}
      <BottomBar
        onBack={onBack}
        backLabel="Volver a Remitos"
        onSave={handleConfirmClick}
        saving={saving}
        saveDisabled={!canConfirm}
        saveLabel="Confirmar / Guardar Remito"
      />

      {/* Modal confirmación simple al actualizar remito ya registrado */}
      {confirmOverwriteOpen && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setConfirmOverwriteOpen(false)}>
          <div
            className="modal-card glass"
            style={{ maxWidth: 420, padding: '20px', textAlign: 'center', gap: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: 0, fontSize: '1.08rem', color: 'var(--text)' }}>
              ¿Actualizar remito registrado?
            </h3>
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              El remito <strong>{remito.finne_Comprobante || remito.id}</strong> ya tiene un registro previo. ¿Confirmás guardar los cambios y/o sumar la firma seleccionada?
            </p>
            <div style={{ display: 'flex', gap: 10, width: '100%', marginTop: 4 }}>
              <button
                type="button"
                className="drawer-action-btn"
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={() => setConfirmOverwriteOpen(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn-login-primary"
                style={{ flex: 1, minHeight: 42 }}
                onClick={() => {
                  setConfirmOverwriteOpen(false);
                  executeSave();
                }}
              >
                Sí, actualizar
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal de Éxito Instantáneo */}
      {successModal && (
        <div className="modal-overlay">
          <div className="modal-card">
            <div style={{ width: 56, height: 56, borderRadius: '50%', background: '#ecfdf5', color: '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 8px' }}>
              <Check size={36} />
            </div>
            <h3 style={{ fontSize: '1.2rem', color: 'var(--text-main)', margin: '0 0 4px' }}>¡Control Registrado!</h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>
              El remito <strong>{remito.finne_Comprobante}</strong> fue guardado correctamente.
            </p>
          </div>
        </div>
      )}

      {/* Modal Reutilizable de Error / Alerta */}
      <AlertModal
        isOpen={Boolean(errorMessage)}
        onClose={() => setErrorMessage(null)}
        type="error"
        title="Validación de Remito"
        message="Revisá los datos del remito."
        detail={errorMessage}
        confirmText="Entendido"
      />

      {saving && typeof document !== 'undefined' && createPortal(
        <div
          className="modal-overlay saving-blocking-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Guardando control de remito"
        >
          <div className="modal-card glass saving-blocking-card">
            <div className="saving-spinner-badge">
              <RefreshCw size={32} className="spin" />
            </div>
            <h3 className="saving-blocking-title">Guardando cambios...</h3>
            <p className="saving-blocking-subtitle">
              Registrando el control del remito {remito.finne_Comprobante || ''}. Por favor, aguardá un instante.
            </p>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
