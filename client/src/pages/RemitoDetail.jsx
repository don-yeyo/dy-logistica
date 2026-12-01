import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { submitControlRemito, uploadFotoRemito } from '../services/api';
import { queuePendingControl, upsertCachedRemito } from '../services/offlineStorage';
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
  Plus,
  Trash2
} from 'lucide-react';

const DNI_REGEX = /^\d{6,12}$/;

const ESTADO_LABELS = {
  PENDIENTE: 'Pendiente',
  FIRMADO_CLIENTE: 'Firmado (Cliente)',
  FIRMADO_INTERMEDIARIO: 'Firmado (Distribuidor / Intermediario)',
  FIRMADO_AMBOS: 'Firmado (Ambos)',
  NO_FIRMADO: 'Sin firma'
};

function createEmptyEvidencia(idx = 0) {
  return {
    localId: `ev-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    foto_url: null,
    foto_sharepoint_url: null,
    foto_nombre_archivo: null,
    foto_preview_url: null,
    capturedPhoto: null,
    firma_url: null,
    firma_sharepoint_url: null,
    firma_nombre_archivo: null,
    firma_preview_url: null,
    tiene_firma_digital: false,
    capturedFirmaDataUrl: null,
    firma_digital_base64: null,
    firma_receptor_aclaracion: '',
    firma_receptor_dni: ''
  };
}

function buildInitialState(remito) {
  const rawList =
    Array.isArray(remito.evidencias) && remito.evidencias.length > 0
      ? remito.evidencias
      : Array.isArray(remito.ejemplares) && remito.ejemplares.length > 0
        ? remito.ejemplares
        : null;

  const anyCliente =
    Boolean(remito.tiene_firma_cliente) ||
    remito.estado_firma === 'FIRMADO_CLIENTE' ||
    remito.estado_firma === 'FIRMADO_AMBOS' ||
    Boolean(rawList?.some((e) => e.firmado_cliente));
  const anyInterm =
    Boolean(remito.tiene_firma_intermediario) ||
    remito.estado_firma === 'FIRMADO_INTERMEDIARIO' ||
    remito.estado_firma === 'FIRMADO_AMBOS' ||
    Boolean(rawList?.some((e) => e.firmado_intermediario));

  let evidencias;
  if (rawList && rawList.length > 0) {
    evidencias = rawList.map((e, idx) => ({
      localId: `init-${idx}-${e.id || idx}`,
      foto_url: e.foto_url || null,
      foto_sharepoint_url: e.foto_sharepoint_url || null,
      foto_nombre_archivo: e.foto_nombre_archivo || null,
      foto_preview_url: e.foto_preview_url || (idx === 0 ? remito.foto_preview_url || null : null),
      capturedPhoto: null,
      firma_url: e.firma_url || (idx === 0 ? remito.firma_url || null : null),
      firma_sharepoint_url: e.firma_sharepoint_url || (idx === 0 ? remito.firma_sharepoint_url || null : null),
      firma_nombre_archivo: e.firma_nombre_archivo || (idx === 0 ? remito.firma_nombre_archivo || null : null),
      firma_preview_url: e.firma_preview_url || (idx === 0 ? remito.firma_preview_url || null : null),
      tiene_firma_digital: Boolean(
        e.tiene_firma_digital || e.firma_preview_url || e.firma_url || e.firma_digital_base64
      ),
      capturedFirmaDataUrl: null,
      firma_digital_base64: e.firma_digital_base64 || null,
      firma_receptor_aclaracion: e.firma_receptor_aclaracion || '',
      firma_receptor_dni: e.firma_receptor_dni || ''
    }));
  } else if (
    remito.foto_url ||
    remito.foto_sharepoint_url ||
    remito.foto_preview_url ||
    remito.firma_url ||
    remito.firma_sharepoint_url ||
    remito.firma_preview_url ||
    remito.tiene_firma_digital ||
    remito.firma_digital_base64 ||
    remito.firma_receptor_dni ||
    remito.firma_receptor_aclaracion
  ) {
    evidencias = [
      {
        localId: 'init-0',
        foto_url: remito.foto_url || null,
        foto_sharepoint_url: remito.foto_sharepoint_url || null,
        foto_nombre_archivo: remito.foto_nombre_archivo || null,
        foto_preview_url: remito.foto_preview_url || null,
        capturedPhoto: null,
        firma_url: remito.firma_url || null,
        firma_sharepoint_url: remito.firma_sharepoint_url || null,
        firma_nombre_archivo: remito.firma_nombre_archivo || null,
        firma_preview_url: remito.firma_preview_url || null,
        tiene_firma_digital: Boolean(
          remito.tiene_firma_digital || remito.firma_preview_url || remito.firma_url || remito.firma_digital_base64
        ),
        capturedFirmaDataUrl: null,
        firma_digital_base64: remito.firma_digital_base64 || null,
        firma_receptor_aclaracion: remito.firma_receptor_aclaracion || '',
        firma_receptor_dni: remito.firma_receptor_dni || ''
      }
    ];
  } else {
    evidencias = [createEmptyEvidencia(0)];
  }

  return {
    firmado_cliente: anyCliente,
    firmado_intermediario: anyInterm,
    observaciones: remito.observaciones || rawList?.[0]?.observaciones || '',
    evidencias
  };
}

function serializeStateSnapshot(state) {
  return {
    firmado_cliente: Boolean(state.firmado_cliente),
    firmado_intermediario: Boolean(state.firmado_intermediario),
    observaciones: state.observaciones || '',
    evidencias: (state.evidencias || []).map((ev) => ({
      foto_url: ev.foto_url || null,
      foto_sharepoint_url: ev.foto_sharepoint_url || null,
      foto_nombre_archivo: ev.foto_nombre_archivo || null,
      foto_preview_url: ev.foto_preview_url || null,
      capturedPhotoDataUrl: ev.capturedPhoto?.dataUrl || null,
      firma_url: ev.firma_url || null,
      firma_sharepoint_url: ev.firma_sharepoint_url || null,
      firma_nombre_archivo: ev.firma_nombre_archivo || null,
      firma_preview_url: ev.firma_preview_url || null,
      tiene_firma_digital: Boolean(ev.tiene_firma_digital),
      capturedFirmaDataUrl: ev.capturedFirmaDataUrl || null,
      firma_digital_base64: ev.firma_digital_base64 || null,
      firma_receptor_aclaracion: ev.firma_receptor_aclaracion || '',
      firma_receptor_dni: ev.firma_receptor_dni || ''
    }))
  };
}

function hydrateSavedState(savedDraft, fallbackState) {
  if (!savedDraft) return fallbackState;

  if (Array.isArray(savedDraft.evidencias) && savedDraft.evidencias.length > 0) {
    return {
      firmado_cliente: Boolean(savedDraft.firmado_cliente),
      firmado_intermediario: Boolean(savedDraft.firmado_intermediario),
      observaciones: savedDraft.observaciones || fallbackState.observaciones,
      evidencias: savedDraft.evidencias.map((ev, idx) => ({
        localId: `draft-${idx}-${Date.now()}`,
        foto_url: ev.foto_url || null,
        foto_sharepoint_url: ev.foto_sharepoint_url || null,
        foto_nombre_archivo: ev.foto_nombre_archivo || null,
        foto_preview_url: ev.foto_preview_url || null,
        capturedPhoto: ev.capturedPhotoDataUrl ? { dataUrl: ev.capturedPhotoDataUrl } : null,
        firma_url: ev.firma_url || null,
        firma_sharepoint_url: ev.firma_sharepoint_url || null,
        firma_nombre_archivo: ev.firma_nombre_archivo || null,
        firma_preview_url: ev.firma_preview_url || null,
        tiene_firma_digital: Boolean(
          ev.tiene_firma_digital ||
            ev.capturedFirmaDataUrl ||
            ev.firma_preview_url ||
            ev.firma_url ||
            ev.firma_digital_base64
        ),
        capturedFirmaDataUrl: ev.capturedFirmaDataUrl || null,
        firma_digital_base64: ev.firma_digital_base64 || null,
        firma_receptor_aclaracion: ev.firma_receptor_aclaracion || '',
        firma_receptor_dni: ev.firma_receptor_dni || ''
      }))
    };
  }

  if (savedDraft.control) {
    const c = savedDraft.control;
    return {
      firmado_cliente: Boolean(c.firmado_cliente),
      firmado_intermediario: Boolean(c.firmado_intermediario),
      observaciones: c.observaciones || fallbackState.observaciones,
      evidencias: [
        {
          localId: 'draft-control-0',
          foto_url: c.foto_url || null,
          foto_sharepoint_url: c.foto_sharepoint_url || null,
          foto_nombre_archivo: c.foto_nombre_archivo || null,
          foto_preview_url: c.foto_preview_url || null,
          capturedPhoto: c.capturedPhotoDataUrl ? { dataUrl: c.capturedPhotoDataUrl } : null,
          firma_url: c.firma_url || null,
          firma_sharepoint_url: c.firma_sharepoint_url || null,
          firma_nombre_archivo: c.firma_nombre_archivo || null,
          firma_preview_url: c.firma_preview_url || null,
          tiene_firma_digital: Boolean(c.tiene_firma_digital || c.firma_digital_base64 || c.firma_url),
          capturedFirmaDataUrl: c.capturedFirmaDataUrl || null,
          firma_digital_base64: c.firma_digital_base64 || null,
          firma_receptor_aclaracion: c.firma_receptor_aclaracion || '',
          firma_receptor_dni: c.firma_receptor_dni || ''
        }
      ]
    };
  }

  return fallbackState;
}

export default function RemitoDetail({ remito, hojaRuta, selectedLugar = '', onBack, onSaved }) {
  const { user, refreshPendingCount } = useAuth();
  const initialSnapshotRef = useRef('');
  const containerRef = useRef(null);
  const rules = getRemitoValidationRules();

  const [formState, setFormState] = useState(() => buildInitialState(remito));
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
    const base = buildInitialState(remito);
    initialSnapshotRef.current = JSON.stringify(serializeStateSnapshot(base));

    const savedDraft =
      getHojaRutaDraft(user?.email, hojaRuta?.Transaccionid, selectedLugar).remitos?.byRemitoId?.[
        String(remito.id)
      ];

    setFormState(hydrateSavedState(savedDraft, base));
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
    (nextState) => {
      if (!user?.email || !hojaRuta?.Transaccionid || !remito?.id) return;
      const snapshot = serializeStateSnapshot(nextState);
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
            ...snapshot
          },
          selectedLugar
        );
      } else {
        patchRemitoItemDraft(user.email, hojaRuta.Transaccionid, remito.id, null, selectedLugar);
      }
    },
    [user?.email, hojaRuta?.Transaccionid, selectedLugar, remito?.id, remito?.finne_Comprobante, remito?.id_etapa]
  );

  const updateFormState = (updater) => {
    setFormState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : { ...prev, ...updater };
      syncRemitoDraft(next);
      return next;
    });
  };

  const updateEvidencia = (localId, patch) => {
    updateFormState((prev) => ({
      ...prev,
      evidencias: prev.evidencias.map((ev) => (ev.localId === localId ? { ...ev, ...patch } : ev))
    }));
  };

  const handleAddEvidencia = () => {
    updateFormState((prev) => {
      if (prev.evidencias.length >= rules.maxEvidencias) return prev;
      return {
        ...prev,
        evidencias: [...prev.evidencias, createEmptyEvidencia(prev.evidencias.length)]
      };
    });
  };

  const handleRemoveEvidencia = (localId) => {
    updateFormState((prev) => {
      if (prev.evidencias.length <= 1) return prev;
      return {
        ...prev,
        evidencias: prev.evidencias.filter((ev) => ev.localId !== localId)
      };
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

  const isEvidenciaComplete = (ev) => {
    const hasPhoto = Boolean(
      ev.capturedPhoto?.dataUrl || ev.foto_preview_url || ev.foto_sharepoint_url || ev.foto_url
    );
    const hasSig = Boolean(
      ev.capturedFirmaDataUrl ||
        ev.firma_preview_url ||
        ev.firma_url ||
        ev.firma_sharepoint_url ||
        ev.firma_digital_base64 ||
        ev.tiene_firma_digital
    );
    const hasDni = DNI_REGEX.test(String(ev.firma_receptor_dni || '').trim());
    return (
      (!rules.requirePhoto || hasPhoto) &&
      (!rules.requireSignature || hasSig) &&
      (!rules.requireDni || hasDni)
    );
  };

  const hasSigner = Boolean(formState.firmado_cliente || formState.firmado_intermediario);
  const missingRequirements = [];
  if (!hasSigner) {
    missingRequirements.push('Firmante (Cliente y/o Distribuidor)');
  }

  formState.evidencias.forEach((ev, idx) => {
    const labelPrefix = formState.evidencias.length > 1 ? `Evidencia #${idx + 1}: ` : '';
    const hasPhoto = Boolean(
      ev.capturedPhoto?.dataUrl || ev.foto_preview_url || ev.foto_sharepoint_url || ev.foto_url
    );
    const hasSig = Boolean(
      ev.capturedFirmaDataUrl ||
        ev.firma_preview_url ||
        ev.firma_url ||
        ev.firma_sharepoint_url ||
        ev.firma_digital_base64 ||
        ev.tiene_firma_digital
    );
    const hasDni = DNI_REGEX.test(String(ev.firma_receptor_dni || '').trim());

    if (rules.requirePhoto && !hasPhoto) missingRequirements.push(`${labelPrefix}Foto del remito`);
    if (rules.requireSignature && !hasSig) missingRequirements.push(`${labelPrefix}Firma digital`);
    if (rules.requireDni && !hasDni) missingRequirements.push(`${labelPrefix}DNI numérico`);
  });

  const canConfirm = missingRequirements.length === 0;

  const executeSave = async () => {
    if (!canConfirm) {
      setErrorMessage(`Completá los requisitos obligatorios: ${missingRequirements.join(', ')}.`);
      return;
    }

    try {
      setSaving(true);
      const serializedEvidencias = [];
      let uploadConnectivityLost = false;

      for (let idx = 0; idx < formState.evidencias.length; idx += 1) {
        const ev = formState.evidencias[idx];
        let fotoUrl = ev.foto_url || null;
        let fotoSharepointUrl = ev.foto_sharepoint_url || null;
        let fotoNombreArchivo = ev.foto_nombre_archivo || null;

        let firmaUrl = ev.firma_url || null;
        let firmaSharepointUrl = ev.firma_sharepoint_url || null;
        let firmaNombreArchivo = ev.firma_nombre_archivo || null;

        const photoDataUrl = ev.capturedPhoto?.dataUrl || null;
        const photoFile =
          ev.capturedPhoto?.file ||
          (photoDataUrl ? dataUrlToFile(photoDataUrl, `remito_${remito.id}_ev${idx + 1}.jpg`) : null);

        const firmaDataUrl = ev.capturedFirmaDataUrl || null;
        const firmaFile = firmaDataUrl
          ? dataUrlToFile(firmaDataUrl, `remito_${remito.id}_firma${idx + 1}.png`)
          : null;

        if (navigator.onLine && !uploadConnectivityLost && (photoFile || firmaFile)) {
          const tasks = [];
          if (photoFile) {
            const fdFoto = new FormData();
            fdFoto.append('foto', photoFile);
            fdFoto.append('remito_id', remito.id);
            fdFoto.append('comprobante', remito.finne_Comprobante || '');
            fdFoto.append('ejemplar', `EV_${idx + 1}`);
            fdFoto.append('tipo', 'foto');
            tasks.push(
              uploadFotoRemito(fdFoto).then((uploadRes) => {
                if (uploadRes && uploadRes.ok && uploadRes.foto) {
                  fotoUrl = uploadRes.foto.url;
                  fotoNombreArchivo = uploadRes.foto.fileName;
                  fotoSharepointUrl = uploadRes.foto.sharepointUrl;
                }
              })
            );
          }

          if (firmaFile) {
            const fdFirma = new FormData();
            fdFirma.append('foto', firmaFile);
            fdFirma.append('remito_id', remito.id);
            fdFirma.append('comprobante', remito.finne_Comprobante || '');
            fdFirma.append('ejemplar', `EV_${idx + 1}`);
            fdFirma.append('tipo', 'firma');
            tasks.push(
              uploadFotoRemito(fdFirma).then((uploadRes) => {
                if (uploadRes && uploadRes.ok && uploadRes.foto) {
                  firmaUrl = uploadRes.foto.url;
                  firmaNombreArchivo = uploadRes.foto.fileName;
                  firmaSharepointUrl = uploadRes.foto.sharepointUrl;
                }
              })
            );
          }

          try {
            await Promise.all(tasks);
          } catch (uploadErr) {
            if (isConnectivityError(uploadErr)) {
              uploadConnectivityLost = true;
            } else {
              throw uploadErr;
            }
          }
        }

        const hasRemoteOrLocalFirma = Boolean(firmaUrl || firmaSharepointUrl || firmaNombreArchivo);

        serializedEvidencias.push({
          index: idx + 1,
          foto_url: fotoUrl,
          foto_sharepoint_url: fotoSharepointUrl,
          foto_nombre_archivo: fotoNombreArchivo,
          foto_preview_base64: photoDataUrl || null,
          pendingPhotoDataUrl: !fotoUrl && photoDataUrl ? photoDataUrl : undefined,
          firma_url: firmaUrl,
          firma_sharepoint_url: firmaSharepointUrl,
          firma_nombre_archivo: firmaNombreArchivo,
          tiene_firma_digital: Boolean(
            hasRemoteOrLocalFirma || firmaDataUrl || ev.firma_digital_base64 || ev.tiene_firma_digital
          ),
          firma_digital_base64: hasRemoteOrLocalFirma
            ? null
            : firmaDataUrl || ev.firma_digital_base64 || null,
          pendingFirmaDataUrl: !firmaUrl && firmaDataUrl ? firmaDataUrl : undefined,
          firma_receptor_aclaracion: String(ev.firma_receptor_aclaracion || '').trim() || null,
          firma_receptor_dni: String(ev.firma_receptor_dni || '').trim() || null,
          observaciones: idx === 0 ? formState.observaciones || '' : ''
        });
      }

      const firmadoCliente = Boolean(formState.firmado_cliente);
      const firmadoInterm = Boolean(formState.firmado_intermediario);
      const estadoConsolidado =
        firmadoCliente && firmadoInterm
          ? 'FIRMADO_AMBOS'
          : firmadoCliente
            ? 'FIRMADO_CLIENTE'
            : 'FIRMADO_INTERMEDIARIO';

      const shouldQueueOffline = !navigator.onLine || uploadConnectivityLost;
      const firstEv = serializedEvidencias[0];

      const onlineEvidencias = serializedEvidencias.map(({ pendingPhotoDataUrl, pendingFirmaDataUrl, ...rest }) => rest);
      const payload = {
        firmado_cliente: firmadoCliente,
        firmado_intermediario: firmadoInterm,
        no_firmado: false,
        observaciones: formState.observaciones || '',
        evidencias: shouldQueueOffline ? serializedEvidencias : onlineEvidencias,
        foto_url: firstEv.foto_url || null,
        foto_sharepoint_url: firstEv.foto_sharepoint_url || null,
        foto_nombre_archivo: firstEv.foto_nombre_archivo || null,
        foto_preview_base64: firstEv.foto_preview_base64 || null,
        firma_url: firstEv.firma_url || null,
        firma_sharepoint_url: firstEv.firma_sharepoint_url || null,
        firma_nombre_archivo: firstEv.firma_nombre_archivo || null,
        tiene_firma_digital: Boolean(firstEv.tiene_firma_digital),
        firma_digital_base64: firstEv.firma_digital_base64 || null,
        firma_receptor_aclaracion: firstEv.firma_receptor_aclaracion || null,
        firma_receptor_dni: firstEv.firma_receptor_dni || null,
        ejemplar: 'ORIGINAL',
        estado_firma: estadoConsolidado,
        id_etapa: remito.id_etapa || null,
        comprobante: remito.finne_Comprobante || null,
        sincronizado_offline: shouldQueueOffline ? 1 : 0
      };

      const cachedEvidencias = onlineEvidencias.map((sev, idx) => {
        const srcEv = formState.evidencias[idx];
        return {
          ...sev,
          foto_preview_url: srcEv?.capturedPhoto?.dataUrl || srcEv?.foto_preview_url || sev.foto_url || null,
          firma_preview_url:
            srcEv?.capturedFirmaDataUrl || srcEv?.firma_preview_url || sev.firma_url || sev.firma_digital_base64 || null
        };
      });

      const queueItemAndCache = async () => {
        await queuePendingControl({
          op_type: 'remito',
          remito_id: remito.id,
          comprobante: remito.finne_Comprobante,
          ...payload,
          evidencias: serializedEvidencias,
          sincronizado_offline: 1
        });
        await upsertCachedRemito({
          ...remito,
          ...payload,
          evidencias: cachedEvidencias,
          foto_preview_url: cachedEvidencias[0]?.foto_preview_url || null,
          firma_preview_url: cachedEvidencias[0]?.firma_preview_url || null,
          fecha_control: new Date().toISOString()
        });
        await refreshPendingCount();
      };

      if (!shouldQueueOffline) {
        try {
          await submitControlRemito(remito.id, payload);
          await upsertCachedRemito({
            ...remito,
            ...payload,
            evidencias: cachedEvidencias,
            foto_preview_url: cachedEvidencias[0]?.foto_preview_url || null,
            firma_preview_url: cachedEvidencias[0]?.firma_preview_url || null,
            fecha_control: new Date().toISOString()
          });
        } catch (netErr) {
          if (!isConnectivityError(netErr)) throw netErr;
          await queueItemAndCache();
        }
      } else {
        await queueItemAndCache();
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
            Remito ya registrado ({ESTADO_LABELS[remito.estado_firma] || remito.estado_firma}). Podés sumar la firma faltante o agregar nuevas evidencias.
          </span>
        </div>
      )}

      {/* 1. FIRMANTES */}
      <div className="remito-control-panel">
        <div className="detail-section-compact">
          <div className="section-label-compact">
            <CheckCircle2 size={18} style={{ color: 'var(--dy-blue)' }} />
            <span>¿Quién firmó el remito? *</span>
          </div>

          <div className="firma-grid-2col">
            <button
              type="button"
              className={`firma-btn-3col btn-cliente ${formState.firmado_cliente ? 'selected' : ''}`}
              onClick={() => updateFormState((prev) => ({ ...prev, firmado_cliente: !prev.firmado_cliente }))}
            >
              <Building2 size={20} />
              <span>Firma Cliente</span>
            </button>

            <button
              type="button"
              className={`firma-btn-3col btn-interm ${formState.firmado_intermediario ? 'selected' : ''}`}
              onClick={() => updateFormState((prev) => ({ ...prev, firmado_intermediario: !prev.firmado_intermediario }))}
            >
              <Truck size={20} />
              <span>Firma Distribuidor / Intermediario</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. EVIDENCIAS (HASTA N FOTO + FIRMA + DNI/ACLARACIÓN) */}
      <div className="evidence-stack">
        {formState.evidencias.map((ev, idx) => {
          const complete = isEvidenciaComplete(ev);
          return (
            <div key={ev.localId} className={`evidence-group-card ${complete ? 'complete' : ''}`}>
              <div className="evidence-group-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="evidence-group-title">Evidencia #{idx + 1}</span>
                  <span className={`evidence-status-pill ${complete ? 'ok' : 'pending'}`}>
                    {complete ? 'Completa' : 'Pendiente'}
                  </span>
                </div>

                {formState.evidencias.length > 1 && (
                  <button
                    type="button"
                    className="ejemplar-remove-btn"
                    onClick={() => handleRemoveEvidencia(ev.localId)}
                    title={`Quitar Evidencia #${idx + 1}`}
                  >
                    <Trash2 size={14} />
                    <span>Quitar</span>
                  </button>
                )}
              </div>

              <div className="evidence-pair-grid">
                <CameraCapture
                  variant="card"
                  required={rules.requirePhoto}
                  emptyLabel="Tocar para tomar una foto"
                  initialPhotoUrl={
                    ev.capturedPhoto?.dataUrl ||
                    ev.foto_preview_url ||
                    ev.foto_url ||
                    null
                  }
                  fallbackPhotoUrl={ev.foto_url && ev.foto_preview_url ? ev.foto_url : null}
                  onPhotoCaptured={(photoData) =>
                    updateEvidencia(ev.localId, { capturedPhoto: photoData })
                  }
                  onPhotoRemoved={() =>
                    updateEvidencia(ev.localId, {
                      capturedPhoto: null,
                      foto_url: null,
                      foto_sharepoint_url: null,
                      foto_nombre_archivo: null,
                      foto_preview_url: null
                    })
                  }
                />

                <SignaturePad
                  variant="card"
                  required={rules.requireSignature}
                  requireSignature={rules.requireSignature}
                  requireDni={rules.requireDni}
                  emptyLabel="Tocar para firmar"
                  signatureDataUrl={
                    ev.capturedFirmaDataUrl ||
                    ev.firma_preview_url ||
                    ev.firma_url ||
                    ev.firma_digital_base64 ||
                    null
                  }
                  aclaracion={ev.firma_receptor_aclaracion || ''}
                  dni={ev.firma_receptor_dni || ''}
                  onConfirm={(sigData) => {
                    if (sigData.signatureChanged) {
                      updateEvidencia(ev.localId, {
                        capturedFirmaDataUrl: sigData.firma_digital_base64 || null,
                        firma_digital_base64: sigData.firma_digital_base64 || null,
                        firma_url: null,
                        firma_sharepoint_url: null,
                        firma_nombre_archivo: null,
                        firma_preview_url: null,
                        tiene_firma_digital: Boolean(sigData.firma_digital_base64),
                        firma_receptor_aclaracion: sigData.firma_receptor_aclaracion,
                        firma_receptor_dni: sigData.firma_receptor_dni
                      });
                    } else {
                      updateEvidencia(ev.localId, {
                        firma_receptor_aclaracion: sigData.firma_receptor_aclaracion,
                        firma_receptor_dni: sigData.firma_receptor_dni
                      });
                    }
                  }}
                  onClear={() =>
                    updateEvidencia(ev.localId, {
                      capturedFirmaDataUrl: null,
                      firma_digital_base64: null,
                      firma_url: null,
                      firma_sharepoint_url: null,
                      firma_nombre_archivo: null,
                      firma_preview_url: null,
                      tiene_firma_digital: false,
                      firma_receptor_aclaracion: '',
                      firma_receptor_dni: ''
                    })
                  }
                />
              </div>
            </div>
          );
        })}

        {formState.evidencias.length < rules.maxEvidencias && (
          <button
            type="button"
            className="evidence-add-btn"
            onClick={handleAddEvidencia}
          >
            <Plus size={18} />
            <span>
              Agregar otra evidencia ({formState.evidencias.length}/{rules.maxEvidencias})
            </span>
          </button>
        )}
      </div>

      {/* 3. OBSERVACIONES Y CHECKLIST */}
      <div className="remito-control-panel">
        <div className="detail-section-compact detail-section-obs">
          <textarea
            className="obs-textarea-compact"
            value={formState.observaciones || ''}
            onChange={(e) => updateFormState({ observaciones: e.target.value })}
            placeholder="Observaciones del remito (opcional)"
          />
        </div>

        {!canConfirm && (
          <div className="remito-checklist">
            <strong>Falta completar:</strong> {missingRequirements.join(' · ')}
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
              El remito <strong>{remito.finne_Comprobante || remito.id}</strong> ya tiene un registro previo. ¿Confirmás guardar los cambios y/o sumar evidencias?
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
              El remito <strong>{remito.finne_Comprobante}</strong> fue guardado correctamente ({formState.evidencias.length} evidencia{formState.evidencias.length === 1 ? '' : 's'}).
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
