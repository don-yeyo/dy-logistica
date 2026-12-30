import React, { useState, useEffect, useCallback, useRef } from 'react';
import HojaRutaHeader from '../components/HojaRutaHeader';
import BarcodeScanner from '../components/BarcodeScanner';
import AlertModal from '../components/AlertModal';
import ConfirmModal from '../components/ConfirmModal';
import { compressImage } from '../services/imageCompressor';
import {
  fetchFirmasEtapa,
  uploadFotoRemito,
  createFirmaRemito,
  updateFirmaRemito,
  deleteFirmaRemito,
  searchRemitoByCode,
  reabrirClienteInforme,
  resolveApiAssetUrl
} from '../services/api';
import {
  cacheFirmasEtapa,
  getCachedFirmasEtapa,
  queuePendingControl,
  getPendingControls
} from '../services/offlineStorage';
import { dataUrlToFile, isConnectivityError } from '../services/draftSaver';
import {
  normalizeRemitoNumber,
  parseSafeTransaccionId,
  remitoNumbersMatch,
  findMatchingRemitoInList
} from '../services/remitoNormalizer';
import { useAuth } from '../config/AuthContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import {
  RefreshCw,
  Camera,
  MapPin,
  Trash2,
  Eye,
  Edit3,
  X,
  ScanLine,
  Inbox,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Lock
} from 'lucide-react';

const GEO_TIMEOUT_MS = Math.max(
  parseInt(import.meta.env.VITE_GEO_TIMEOUT_MS || '8000', 10) || 8000,
  2000
);

function captureGeolocation() {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({ lat: null, lng: null });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6))
        });
      },
      () => resolve({ lat: null, lng: null }),
      { enableHighAccuracy: true, timeout: GEO_TIMEOUT_MS, maximumAge: 60000 }
    );
  });
}

function getSignerLabel(f) {
  if (f.Firmado_cliente && f.Firmado_distribuidor) return 'Cliente y Distribuidor / Operador';
  if (f.Firmado_cliente) return 'Firmado por Cliente';
  if (f.Firmado_distribuidor) return 'Firmado por Distribuidor u Operador';
  return 'Sin firma presente';
}

function ToggleSwitch({ checked, disabled = false, label, onChange }) {
  return (
    <label className={`dy-switch-row ${disabled ? 'is-disabled' : ''}`}>
      <span className="dy-switch-label">{label}</span>
      <span className="dy-switch-wrap">
        <input
          type="checkbox"
          checked={Boolean(checked)}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="dy-switch-slider" />
      </span>
    </label>
  );
}

export default function FirmasPage({ hojaRuta, selectedLugar, onChangeLugar }) {
  const { refreshPendingCount } = useAuth();
  const cameraInputRef = useRef(null);

  const [etapas, setEtapas] = useState([]);
  const [informesMap, setInformesMap] = useState({});
  const [estadoCierre, setEstadoCierre] = useState('PENDIENTE');
  const [reopenTarget, setReopenTarget] = useState(null);
  const [reopening, setReopening] = useState(false);
  const [pendingOffline, setPendingOffline] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  // Flujo mobile-first: 1) abrir scanner directo -> 2) modal Remitos de [cliente] -> 3) cámara nativa directa
  const [captureEtapa, setCaptureEtapa] = useState(null);
  const [captureStep, setCaptureStep] = useState('scanner'); // 'scanner' | 'form'
  const [signerChoice, setSignerChoice] = useState({ cliente: false, distribuidor: false });
  const [selectedRemito, setSelectedRemito] = useState({ id: '', nro: '' });
  const [resolvingRemito, setResolvingRemito] = useState(false);
  const [remitoHint, setRemitoHint] = useState(null);
  const [photoSavedForScan, setPhotoSavedForScan] = useState(false);
  const [missingPhotoWarning, setMissingPhotoWarning] = useState(null);

  // Acciones sobre imágenes existentes
  const [lightboxFirma, setLightboxFirma] = useState(null);
  const [editFirma, setEditFirma] = useState(null);
  const [editSigner, setEditSigner] = useState({ cliente: false, distribuidor: false });
  const [confirmDelete, setConfirmDelete] = useState(null);

  useBodyScrollLock(Boolean(captureEtapa || lightboxFirma || editFirma || confirmDelete || missingPhotoWarning || reopenTarget));

  const loadData = useCallback(async () => {
    if (!hojaRuta?.Transaccionid || !selectedLugar) return;
    try {
      setLoading(true);
      setErrorMsg(null);
      let loadedEtapas = [];
      let loadedInformes = [];
      let loadedEstadoCierre = 'PENDIENTE';

      if (navigator.onLine) {
        try {
          const res = await fetchFirmasEtapa(hojaRuta.Transaccionid, selectedLugar);
          if (res && res.ok) {
            loadedEtapas = res.etapas || [];
            loadedInformes = res.informes_clientes || [];
            loadedEstadoCierre = res.estado_cierre || 'PENDIENTE';
            await cacheFirmasEtapa(hojaRuta.Transaccionid, res, selectedLugar);
          }
        } catch (apiErr) {
          console.warn('[FirmasPage] Error API, usando caché local:', apiErr.message);
          const cached = await getCachedFirmasEtapa(hojaRuta.Transaccionid, selectedLugar);
          if (cached) {
            loadedEtapas = cached.etapas || [];
            loadedInformes = cached.informes_clientes || [];
            loadedEstadoCierre = cached.estado_cierre || 'PENDIENTE';
          } else throw apiErr;
        }
      } else {
        const cached = await getCachedFirmasEtapa(hojaRuta.Transaccionid, selectedLugar);
        if (cached) {
          loadedEtapas = cached.etapas || [];
          loadedInformes = cached.informes_clientes || [];
          loadedEstadoCierre = cached.estado_cierre || 'PENDIENTE';
        }
      }

      const infMap = {};
      for (const inf of loadedInformes) {
        infMap[Number(inf.Id_cliente)] = inf;
      }
      setInformesMap(infMap);
      setEstadoCierre(loadedEstadoCierre);

      const pending = await getPendingControls();
      const pendingFirmas = (pending || []).filter(
        (p) =>
          (!p.op_type || p.op_type === 'firma_v2') &&
          Number(p.Transaccionid) === Number(hojaRuta.Transaccionid)
      );

      setEtapas(loadedEtapas);
      setPendingOffline(pendingFirmas);
    } catch (err) {
      setErrorMsg(err.response?.data?.error || err.message || 'Error al cargar firmas de remitos.');
    } finally {
      setLoading(false);
    }
  }, [hojaRuta?.Transaccionid, selectedLugar]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const onExternalSaved = (e) => {
      const sameTx = Number(e.detail?.transaccionId) === Number(hojaRuta?.Transaccionid);
      if (sameTx && Array.isArray(e.detail?.sections) && e.detail.sections.includes('cierre')) {
        loadData();
      }
    };
    window.addEventListener('dy-draft-saved', onExternalSaved);
    return () => window.removeEventListener('dy-draft-saved', onExternalSaved);
  }, [hojaRuta?.Transaccionid, loadData]);

  const handleConfirmReopen = async () => {
    if (!reopenTarget || !hojaRuta?.Transaccionid) return;
    try {
      setReopening(true);
      await reabrirClienteInforme(hojaRuta.Transaccionid, {
        lugar: selectedLugar,
        id_cliente: reopenTarget.Id_cliente
      });
      setReopenTarget(null);
      window.dispatchEvent(
        new CustomEvent('dy-draft-saved', {
          detail: { transaccionId: hojaRuta.Transaccionid, sections: ['cierre'], lugar: selectedLugar }
        })
      );
      await loadData();
    } catch (err) {
      setReopenTarget(null);
      setErrorMsg(err.response?.data?.error || err.message || 'No se pudo reabrir el informe del cliente.');
    } finally {
      setReopening(false);
    }
  };

  const openCaptureModal = (etapa) => {
    setCaptureEtapa(etapa);
    setSignerChoice({ cliente: false, distribuidor: false });
    setSelectedRemito({ id: '', nro: '' });
    setResolvingRemito(false);
    setRemitoHint(null);
    setPhotoSavedForScan(false);
    setCaptureStep('scanner');
  };

  const forceCloseCaptureModal = () => {
    setCaptureEtapa(null);
    setCaptureStep('scanner');
    setResolvingRemito(false);
    setRemitoHint(null);
    setPhotoSavedForScan(false);
    setMissingPhotoWarning(null);
  };

  const attemptCloseCaptureModal = () => {
    if (saving) return;
    if (selectedRemito.nro && !photoSavedForScan) {
      setMissingPhotoWarning(`Falta fotografía de Remito ${selectedRemito.nro}`);
      return;
    }
    forceCloseCaptureModal();
  };

  const handleBarcodeRemito = async (code) => {
    const clean = String(code || '').trim();
    setPhotoSavedForScan(false);
    setRemitoHint(null);
    setCaptureStep('form');
    if (!clean) {
      setSelectedRemito({ id: '', nro: '' });
      return;
    }

    // 1) Intentar resolver instantáneamente contra los remitos de la etapa actual o del lugar (funciona offline)
    const etapaMatch = findMatchingRemitoInList(clean, captureEtapa?.remitos || []);
    const anyMatch =
      etapaMatch ||
      findMatchingRemitoInList(
        clean,
        etapas.flatMap((e) => e.remitos || [])
      );
    if (anyMatch) {
      setSelectedRemito({
        id: anyMatch.Id_transaccion_remito ? String(anyMatch.Id_transaccion_remito) : '',
        nro: anyMatch.Numeroremito || normalizeRemitoNumber(clean) || clean
      });
      return;
    }

    // 2) Consultar al backend para traducir TransaccionId / variantes de formato al comprobante fiscal
    setResolvingRemito(true);
    try {
      if (navigator.onLine) {
        const res = await searchRemitoByCode(clean);
        if (res?.ok && res.remito) {
          setSelectedRemito({
            id: String(res.remito.finne_transaccionID),
            nro: res.remito.finne_Comprobante || normalizeRemitoNumber(clean) || clean
          });
          return;
        }
      }
      const normalized = normalizeRemitoNumber(clean);
      if (normalized) {
        setSelectedRemito({ id: '', nro: normalized });
      } else {
        const safeId = parseSafeTransaccionId(clean);
        setSelectedRemito({ id: safeId ? String(safeId) : '', nro: clean });
        setRemitoHint(
          'No se encontró el comprobante en la BD local para este código; se usará el código leído o podés volver a escanear / ingresar el N° de remito.'
        );
      }
    } catch {
      const normalized = normalizeRemitoNumber(clean);
      if (normalized) {
        setSelectedRemito({ id: '', nro: normalized });
      } else {
        const safeId = parseSafeTransaccionId(clean);
        setSelectedRemito({ id: safeId ? String(safeId) : '', nro: clean });
        setRemitoHint(
          'No se encontró el comprobante en la BD local para este código; se usará el código leído o podés volver a escanear / ingresar el N° de remito.'
        );
      }
    } finally {
      setResolvingRemito(false);
    }
  };

  const handleDirectCameraClick = () => {
    if (!selectedRemito.nro || saving) return;
    if (cameraInputRef.current) {
      cameraInputRef.current.value = '';
      cameraInputRef.current.click();
    }
  };

  const handlePhotoFileSelected = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !captureEtapa) return;

    try {
      setSaving(true);
      setErrorMsg(null);
      const compressed = await compressImage(file, { quality: 0.70 });
      const geo = await captureGeolocation();
      const baseRecord = {
        Id_etapa: captureEtapa.Id_etapa,
        Transaccionid: Number(hojaRuta.Transaccionid),
        Lugar_de_Entrega: captureEtapa.Lugar_de_Entrega || selectedLugar,
        Id_cliente: captureEtapa.Id_cliente || null,
        Cliente: captureEtapa.Cliente || '',
        Fecha_hora: new Date().toISOString(),
        Latitud: geo.lat,
        Longitud: geo.lng,
        Firmado_cliente: signerChoice.cliente ? 1 : 0,
        Firmado_distribuidor: signerChoice.distribuidor ? 1 : 0,
        Id_transaccion_remito: selectedRemito.id ? Number(selectedRemito.id) : null,
        Nro_remito: selectedRemito.nro || null
      };

      const queueOffline = async () => {
        await queuePendingControl({
          op_type: 'firma_v2',
          ...baseRecord,
          pendingPhotoDataUrl: compressed.dataUrl
        });
        if (refreshPendingCount) await refreshPendingCount();
        setPhotoSavedForScan(true);
        forceCloseCaptureModal();
        setSuccessMsg('Sin conexión: la foto quedó en cola local y se subirá automáticamente a SharePoint.');
        await loadData();
      };

      if (!navigator.onLine) {
        await queueOffline();
        return;
      }

      try {
        const fileObj = dataUrlToFile(compressed.dataUrl, `firma_v2_${captureEtapa.Id_etapa}.jpg`);
        const fd = new FormData();
        fd.append('foto', fileObj);
        fd.append('id_etapa', captureEtapa.Id_etapa);
        if (baseRecord.Id_transaccion_remito) fd.append('remito_id', String(baseRecord.Id_transaccion_remito));
        if (baseRecord.Nro_remito) fd.append('comprobante', String(baseRecord.Nro_remito));

        const uploadRes = await uploadFotoRemito(fd);
        if (!uploadRes?.ok || !uploadRes.foto) {
          throw new Error('No se pudo subir la imagen del remito firmado.');
        }

        await createFirmaRemito({
          ...baseRecord,
          Url_imagen: uploadRes.foto.effectiveUrl || uploadRes.foto.sharepointUrl || uploadRes.foto.url,
          Sharepoint_url: uploadRes.foto.sharepointUrl || null,
          Nombre_archivo: uploadRes.foto.fileName || null
        });

        setPhotoSavedForScan(true);
        forceCloseCaptureModal();
        setSuccessMsg(`Fotografía de Remito ${selectedRemito.nro} registrada correctamente.`);
        await loadData();
      } catch (err) {
        if (isConnectivityError(err)) {
          await queueOffline();
          return;
        }
        throw err;
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || err.message || 'Error al registrar la foto del remito.');
    } finally {
      setSaving(false);
      if (cameraInputRef.current) cameraInputRef.current.value = '';
    }
  };

  const handleSaveEditSigner = async () => {
    if (!editFirma) return;
    try {
      setSaving(true);
      await updateFirmaRemito(editFirma.Id_remito_firmado, {
        Firmado_cliente: editSigner.cliente,
        Firmado_distribuidor: editSigner.distribuidor
      });
      setEditFirma(null);
      await loadData();
    } catch (err) {
      setErrorMsg(err.response?.data?.error || err.message || 'No se pudo actualizar el firmante.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    try {
      setSaving(true);
      await deleteFirmaRemito(confirmDelete.Id_remito_firmado);
      setConfirmDelete(null);
      await loadData();
    } catch (err) {
      setErrorMsg(err.response?.data?.error || err.message || 'No se pudo eliminar la imagen.');
    } finally {
      setSaving(false);
    }
  };

  const getMissingRemitosForEtapa = (etapa) => {
    const offlineHere = pendingOffline.filter((p) => String(p.Id_etapa) === String(etapa.Id_etapa));
    const firmasAll = [...(etapa.firmas || []), ...offlineHere];
    return (etapa.remitos || []).filter((r) => {
      const rid = Number(r.Id_transaccion_remito);
      const isCovered = firmasAll.some((f) => {
        if (f.Id_transaccion_remito && Number(f.Id_transaccion_remito) === rid) return true;
        if (f.Nro_remito && String(f.Nro_remito).trim() === String(rid)) return true;
        if (f.Nro_remito && r.Numeroremito && remitoNumbersMatch(f.Nro_remito, r.Numeroremito)) return true;
        return false;
      });
      return !isCovered;
    });
  };

  const hasValidScan = Boolean(selectedRemito.nro);

  return (
    <div className="module-page page-transition">
      <HojaRutaHeader
        hojaRuta={hojaRuta}
        selectedLugar={selectedLugar}
        onChangeLugar={onChangeLugar}
      />

      {/* Input de cámara oculto para disparar cámara nativa en 1 solo click */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={handlePhotoFileSelected}
      />

      {errorMsg && (
        <AlertModal
          isOpen={Boolean(errorMsg)}
          onClose={() => setErrorMsg(null)}
          type="error"
          title="Atención"
          message={errorMsg}
          confirmText="Entendido"
        />
      )}

      {successMsg && (
        <AlertModal
          isOpen={Boolean(successMsg)}
          onClose={() => setSuccessMsg(null)}
          type="success"
          title="Registro guardado"
          message={successMsg}
          confirmText="Aceptar"
        />
      )}

      {loading ? (
        <div className="hr-empty-state">
          <RefreshCw size={28} className="spin" style={{ color: 'var(--dy-blue)' }} />
          <p>Cargando remitos firmados...</p>
        </div>
      ) : etapas.length === 0 ? (
        <div className="hr-empty-state">
          <Inbox size={38} style={{ color: 'var(--text-muted)' }} />
          <h3>Sin clientes en este lugar</h3>
          <p>No hay etapas disponibles para capturar remitos firmados.</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {etapas.map((etapa) => {
            const offlineHere = pendingOffline.filter((p) => String(p.Id_etapa) === String(etapa.Id_etapa));
            const missingRemitos = getMissingRemitosForEtapa(etapa);
            const hasRegisteredRemito = etapa.firmas.length > 0 || offlineHere.length > 0;
            const isClosed = informesMap[Number(etapa.Id_cliente)]?.estado === 'CERRADO';

            return (
              <div
                key={etapa.Id_etapa}
                className={`dev-client-card ${isClosed ? 'client-card-closed' : ''}`}
                style={isClosed ? { cursor: 'pointer' } : undefined}
                onClick={() => {
                  if (isClosed) {
                    if (estadoCierre === 'CERRADA') {
                      setErrorMsg('Esta hoja de ruta ya fue cerrada en planta y no puede reabrirse.');
                    } else {
                      setReopenTarget(etapa);
                    }
                  }
                }}
              >
                <div className="dev-client-header firma-client-header" style={{ cursor: isClosed ? 'pointer' : 'default' }}>
                  <div style={{ textAlign: 'left', minWidth: 0 }}>
                    <div className="dev-client-name" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {isClosed && <Lock size={14} />}
                      <strong>{etapa.Cliente}</strong>
                    </div>
                    <small style={{ color: 'var(--text-muted)' }}>{etapa.Lugar_de_Entrega}</small>
                    {isClosed && (
                      <div style={{ marginTop: 4 }}>
                        <span className="client-closed-badge">Informe cerrado</span>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="admin-btn admin-btn-primary firma-register-btn"
                    disabled={isClosed}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!isClosed) openCaptureModal(etapa);
                    }}
                  >
                    <Camera size={16} />
                    <span>{hasRegisteredRemito ? 'Registrar otro Remito' : 'Registrar Remito'}</span>
                  </button>
                </div>

                <div className="dev-client-body">
                  {missingRemitos.length > 0 && (
                    <div className="firma-missing-list">
                      {missingRemitos.map((mr) => (
                        <span key={mr.Id_transaccion_remito} className="firma-missing-pill">
                          <AlertTriangle size={12} />
                          Falta fotografía de Remito {mr.Numeroremito}
                        </span>
                      ))}
                    </div>
                  )}

                  {etapa.firmas.length === 0 && offlineHere.length === 0 ? (
                    <p className="dev-empty-products">Todavía no hay fotos de remitos para este cliente.</p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {offlineHere.map((pf) => (
                        <div key={`offline-${pf.queue_id}`} className="dev-product-card" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                          {pf.pendingPhotoDataUrl && (
                            <img
                              src={pf.pendingPhotoDataUrl}
                              alt="Pendiente de subir"
                              style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8 }}
                            />
                          )}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                              {pf.Nro_remito || 'Remito sin número'}
                            </div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                              {getSignerLabel(pf)}
                            </div>
                            <span className="lugar-status-pill dirty" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 4 }}>
                              <Clock size={12} /> Pendiente de sincronizar
                            </span>
                          </div>
                        </div>
                      ))}

                      {etapa.firmas.map((f) => (
                        <div key={f.Id_remito_firmado} className="dev-product-card" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                          <img
                            src={resolveApiAssetUrl(f.imagen_preview_url)}
                            alt={`Remito ${f.Nro_remito || f.Id_remito_firmado}`}
                            className="firma-thumb-img"
                            style={{ width: 68, height: 68, objectFit: 'cover', borderRadius: 8, cursor: 'pointer', flexShrink: 0 }}
                            onClick={() => setLightboxFirma(f)}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                              {f.Nro_remito || (f.Id_transaccion_remito ? `Remito #${f.Id_transaccion_remito}` : 'Remito firmado')}
                            </div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <CheckCircle2 size={12} style={{ color: f.Firmado_cliente || f.Firmado_distribuidor ? '#16a34a' : '#64748b' }} />
                              <span>{getSignerLabel(f)}</span>
                            </div>
                            {f.Latitud !== null && f.Longitud !== null && (
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                                <MapPin size={11} />
                                {Number(f.Latitud).toFixed(4)}, {Number(f.Longitud).toFixed(4)}
                              </div>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="mode-toggle"
                              title="Ver imagen"
                              aria-label="Ver imagen"
                              onClick={() => setLightboxFirma(f)}
                            >
                              <Eye size={16} />
                            </button>
                            <button
                              type="button"
                              className="mode-toggle"
                              title="Cambiar firmante"
                              aria-label="Cambiar firmante"
                              onClick={() => {
                                setEditFirma(f);
                                setEditSigner({
                                  cliente: Boolean(f.Firmado_cliente),
                                  distribuidor: Boolean(f.Firmado_distribuidor)
                                });
                              }}
                            >
                              <Edit3 size={16} />
                            </button>
                            <button
                              type="button"
                              className="dev-delete-btn"
                              title="Eliminar imagen"
                              aria-label="Eliminar imagen"
                              onClick={() => setConfirmDelete(f)}
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal 1 (se abre primero): Escanear código de barras del remito */}
      {captureEtapa && captureStep === 'scanner' && (
        <div className="modal-overlay">
          <div className="modal-card glass" style={{ maxWidth: 460, width: '95%', alignItems: 'stretch', textAlign: 'left' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>Escanear código de barras del remito</h3>
              <button type="button" className="mode-toggle" onClick={() => setCaptureStep('form')}>
                <X size={18} />
              </button>
            </div>
            <BarcodeScanner
              onScanSuccess={handleBarcodeRemito}
              manualButtonLabel="Ingresar número manualmente"
              manualSubmitLabel="Usar Remito"
              manualInputMode="text"
              manualPlaceholder="Ej: 2220014 o R-0005-00473032"
              manualModalDescription="Ingrese el número del código de barras (ID de transacción) o el número de comprobante (ej. R-0005-00473032, 0005-00473032 o 000500473032)."
            />
          </div>
        </div>
      )}

      {/* Modal 2: Remitos de [cliente] */}
      {captureEtapa && captureStep === 'form' && (
        <div className="modal-overlay">
          <div className="modal-card glass" style={{ maxWidth: 460, width: '95%', alignItems: 'stretch', textAlign: 'left' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>Remitos de {captureEtapa.Cliente}</h3>
              <button type="button" className="mode-toggle" onClick={attemptCloseCaptureModal}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className={`firma-scanned-box ${hasValidScan ? 'has-code' : ''}`}>
                <span className="firma-scanned-label">Código escaneado</span>
                <input
                  type="text"
                  readOnly
                  className="firma-scanned-input"
                  value={resolvingRemito ? 'Buscando comprobante...' : hasValidScan ? selectedRemito.nro : 'Sin código escaneado'}
                  aria-label="Código de remito escaneado"
                />
              </div>
              {remitoHint && !resolvingRemito && (
                <small style={{ color: 'var(--text-muted)', fontSize: '0.78rem', lineHeight: 1.35 }}>
                  {remitoHint}
                </small>
              )}

              <button
                type="button"
                className="dev-scan-btn"
                style={{ width: '100%', justifyContent: 'center' }}
                disabled={saving || resolvingRemito}
                onClick={() => setCaptureStep('scanner')}
              >
                <ScanLine size={17} />
                <span>Volver a Escanear</span>
              </button>

              <div className="firma-switches-group">
                <ToggleSwitch
                  checked={signerChoice.cliente}
                  disabled={!hasValidScan || saving || resolvingRemito}
                  label="Firmado por Cliente"
                  onChange={(val) => setSignerChoice((prev) => ({ ...prev, cliente: val }))}
                />
                <ToggleSwitch
                  checked={signerChoice.distribuidor}
                  disabled={!hasValidScan || saving || resolvingRemito}
                  label="Firmado por Distribuidor u Operador"
                  onChange={(val) => setSignerChoice((prev) => ({ ...prev, distribuidor: val }))}
                />
              </div>

              <button
                type="button"
                className="admin-btn admin-btn-primary"
                style={{ width: '100%', justifyContent: 'center', padding: '12px 14px', fontSize: '0.94rem' }}
                disabled={!hasValidScan || saving || resolvingRemito}
                onClick={handleDirectCameraClick}
              >
                {saving ? (
                  <>
                    <RefreshCw size={17} className="spin" />
                    <span>Subiendo a SharePoint...</span>
                  </>
                ) : (
                  <>
                    <Camera size={17} />
                    <span>Tomar Fotografía del Remito</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Aviso de fotografía pendiente al intentar cerrar sin adjuntar foto */}
      <ConfirmModal
        isOpen={Boolean(missingPhotoWarning)}
        title="Fotografía pendiente"
        message={missingPhotoWarning || ''}
        confirmText="Tomar fotografía"
        cancelText="Cerrar igual"
        onConfirm={() => {
          setMissingPhotoWarning(null);
          handleDirectCameraClick();
        }}
        onCancel={forceCloseCaptureModal}
      />

      {/* Lightbox */}
      {lightboxFirma && (
        <div className="modal-overlay">
          <div className="modal-card glass" style={{ maxWidth: 680, width: '94%', padding: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', marginBottom: 8 }}>
              <strong>{lightboxFirma.Nro_remito || 'Remito firmado'} · {getSignerLabel(lightboxFirma)}</strong>
              <button type="button" className="mode-toggle" onClick={() => setLightboxFirma(null)}>
                <X size={18} />
              </button>
            </div>
            <img
              src={resolveApiAssetUrl(lightboxFirma.imagen_preview_url)}
              alt="Remito firmado"
              style={{ width: '100%', maxHeight: '72vh', objectFit: 'contain', borderRadius: 8 }}
            />
          </div>
        </div>
      )}

      {/* Editar firmante */}
      {editFirma && (
        <div className="modal-overlay">
          <div className="modal-card glass" style={{ maxWidth: 400, width: '92%', alignItems: 'stretch', textAlign: 'left' }}>
            <h3 style={{ margin: '0 0 12px', fontSize: '1rem' }}>Cambiar firmante</h3>
            <div className="firma-switches-group" style={{ marginBottom: 14 }}>
              <ToggleSwitch
                checked={editSigner.cliente}
                disabled={saving}
                label="Firmado por Cliente"
                onChange={(val) => setEditSigner((prev) => ({ ...prev, cliente: val }))}
              />
              <ToggleSwitch
                checked={editSigner.distribuidor}
                disabled={saving}
                label="Firmado por Distribuidor u Operador"
                onChange={(val) => setEditSigner((prev) => ({ ...prev, distribuidor: val }))}
              />
            </div>
            <div className="unsaved-modal-actions">
              <button type="button" className="unsaved-btn-secondary" onClick={() => setEditFirma(null)}>
                Cancelar
              </button>
              <button type="button" className="unsaved-btn-primary" disabled={saving} onClick={handleSaveEditSigner}>
                {saving ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmar eliminación */}
      <ConfirmModal
        isOpen={Boolean(confirmDelete)}
        title="¿Eliminar imagen?"
        message={
          confirmDelete
            ? `Se borrará el registro de firma ${confirmDelete.Nro_remito || `#${confirmDelete.Id_remito_firmado}`}.`
            : ''
        }
        confirmText={saving ? 'Eliminando...' : 'Eliminar'}
        cancelText="Cancelar"
        variant="danger"
        loading={saving}
        onConfirm={handleConfirmDelete}
        onCancel={() => !saving && setConfirmDelete(null)}
      />

      <ConfirmModal
        isOpen={Boolean(reopenTarget)}
        title="¿Reabrir informe del cliente?"
        message={
          reopenTarget
            ? `El informe de ${reopenTarget.Cliente} ya fue cerrado. ¿Deseás reabrirlo para modificar remitos o firmas y volver a enviarlo?`
            : ''
        }
        confirmText="Reabrir informe"
        cancelText="Cancelar"
        loading={reopening}
        onConfirm={handleConfirmReopen}
        onCancel={() => !reopening && setReopenTarget(null)}
      />
    </div>
  );
}
