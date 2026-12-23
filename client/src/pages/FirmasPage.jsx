import React, { useState, useEffect, useCallback } from 'react';
import HojaRutaHeader from '../components/HojaRutaHeader';
import CameraCapture from '../components/CameraCapture';
import BarcodeScanner from '../components/BarcodeScanner';
import AlertModal from '../components/AlertModal';
import {
  fetchFirmasEtapa,
  uploadFotoRemito,
  createFirmaRemito,
  updateFirmaRemito,
  deleteFirmaRemito,
  searchRemitoByCode
} from '../services/api';
import {
  cacheFirmasEtapa,
  getCachedFirmasEtapa,
  queuePendingControl,
  getPendingControls
} from '../services/offlineStorage';
import { dataUrlToFile, isConnectivityError } from '../services/draftSaver';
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
  Clock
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
  if (f.Firmado_cliente && f.Firmado_distribuidor) return 'Ambos (Cliente y Distrib.)';
  if (f.Firmado_cliente) return 'Cliente';
  if (f.Firmado_distribuidor) return 'Distribuidor';
  return 'Sin especificar';
}

export default function FirmasPage({ hojaRuta, selectedLugar, onChangeLugar }) {
  const { refreshPendingCount } = useAuth();
  const [etapas, setEtapas] = useState([]);
  const [pendingOffline, setPendingOffline] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  // Flujo de captura paso a paso: 1) firmante + remito opcional -> 2) cámara
  const [captureEtapa, setCaptureEtapa] = useState(null);
  const [captureStep, setCaptureStep] = useState('signer'); // 'signer' | 'scanner' | 'camera'
  const [signerChoice, setSignerChoice] = useState({ cliente: false, distribuidor: false });
  const [selectedRemito, setSelectedRemito] = useState({ id: '', nro: '' });

  // Acciones sobre imágenes existentes
  const [lightboxFirma, setLightboxFirma] = useState(null);
  const [editFirma, setEditFirma] = useState(null);
  const [editSigner, setEditSigner] = useState({ cliente: false, distribuidor: false });
  const [confirmDelete, setConfirmDelete] = useState(null);
  useBodyScrollLock(Boolean(captureEtapa || lightboxFirma || editFirma || confirmDelete));

  const loadData = useCallback(async () => {
    if (!hojaRuta?.Transaccionid || !selectedLugar) return;
    try {
      setLoading(true);
      setErrorMsg(null);
      let loadedEtapas = [];

      if (navigator.onLine) {
        try {
          const res = await fetchFirmasEtapa(hojaRuta.Transaccionid, selectedLugar);
          if (res && res.ok) {
            loadedEtapas = res.etapas || [];
            await cacheFirmasEtapa(hojaRuta.Transaccionid, res, selectedLugar);
          }
        } catch (apiErr) {
          console.warn('[FirmasPage] Error API, usando caché local:', apiErr.message);
          const cached = await getCachedFirmasEtapa(hojaRuta.Transaccionid, selectedLugar);
          if (cached) loadedEtapas = cached.etapas || [];
          else throw apiErr;
        }
      } else {
        const cached = await getCachedFirmasEtapa(hojaRuta.Transaccionid, selectedLugar);
        if (cached) loadedEtapas = cached.etapas || [];
      }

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

  const openCaptureModal = (etapa) => {
    setCaptureEtapa(etapa);
    setSignerChoice({ cliente: false, distribuidor: false });
    const firstRem = etapa.remitos?.[0];
    setSelectedRemito(
      firstRem
        ? { id: String(firstRem.Id_transaccion_remito), nro: firstRem.Numeroremito }
        : { id: '', nro: '' }
    );
    setCaptureStep('signer');
  };

  const closeCaptureModal = () => {
    setCaptureEtapa(null);
    setCaptureStep('signer');
  };

  const handleBarcodeRemito = async (code) => {
    setCaptureStep('signer');
    try {
      if (navigator.onLine) {
        const res = await searchRemitoByCode(code);
        if (res?.ok && res.remito) {
          setSelectedRemito({
            id: String(res.remito.finne_transaccionID),
            nro: res.remito.finne_Comprobante || String(code)
          });
          return;
        }
      }
      setSelectedRemito({ id: /^\d+$/.test(String(code).trim()) ? String(code).trim() : '', nro: String(code).trim() });
    } catch {
      setSelectedRemito({ id: /^\d+$/.test(String(code).trim()) ? String(code).trim() : '', nro: String(code).trim() });
    }
  };

  const handlePhotoCaptured = async (photoData) => {
    if (!captureEtapa || !photoData?.dataUrl) return;
    try {
      setSaving(true);
      setErrorMsg(null);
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
          pendingPhotoDataUrl: photoData.dataUrl
        });
        if (refreshPendingCount) await refreshPendingCount();
        closeCaptureModal();
        setSuccessMsg('Sin conexión: la foto y los datos quedaron en cola local y se subirán automáticamente a SharePoint.');
        await loadData();
      };

      if (!navigator.onLine) {
        await queueOffline();
        return;
      }

      try {
        const fileObj = dataUrlToFile(photoData.dataUrl, `firma_v2_${captureEtapa.Id_etapa}.jpg`);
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

        closeCaptureModal();
        setSuccessMsg(
          geo.lat !== null
            ? `Remito firmado registrado correctamente (GPS ${geo.lat.toFixed(4)}, ${geo.lng.toFixed(4)}).`
            : 'Remito firmado registrado correctamente.'
        );
        await loadData();
      } catch (err) {
        if (isConnectivityError(err)) {
          await queueOffline();
          return;
        }
        throw err;
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || err.message || 'Error al registrar la foto del remito firmado.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEditSigner = async () => {
    if (!editFirma) return;
    if (!editSigner.cliente && !editSigner.distribuidor) {
      setErrorMsg('Debe quedar seleccionada al menos una firma.');
      return;
    }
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

  const canProceedCamera = signerChoice.cliente || signerChoice.distribuidor;

  return (
    <div className="module-page page-transition">
      <HojaRutaHeader
        hojaRuta={hojaRuta}
        selectedLugar={selectedLugar}
        onChangeLugar={onChangeLugar}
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
            return (
              <div key={etapa.Id_etapa} className="dev-client-card">
                <div className="dev-client-header" style={{ cursor: 'default' }}>
                  <div style={{ textAlign: 'left', minWidth: 0 }}>
                    <div className="dev-client-name">
                      <strong>{etapa.Cliente}</strong>
                    </div>
                    <small style={{ color: 'var(--text-muted)' }}>{etapa.Lugar_de_Entrega}</small>
                  </div>
                  <button
                    type="button"
                    className="admin-btn admin-btn-primary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}
                    onClick={() => openCaptureModal(etapa)}
                  >
                    <Camera size={16} />
                    <span>Fotografiar</span>
                  </button>
                </div>

                <div className="dev-client-body">
                  {etapa.firmas.length === 0 && offlineHere.length === 0 ? (
                    <p className="dev-empty-products">Todavía no hay fotos de remitos firmados para este cliente.</p>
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
                            src={f.imagen_preview_url}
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
                              <CheckCircle2 size={12} style={{ color: '#16a34a' }} />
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

      {/* Modal de Captura V2.0: 1) Firmante + Remito -> 2) Scanner -> 3) Cámara */}
      {captureEtapa && (
        <div className="modal-overlay" onClick={closeCaptureModal}>
          <div className="modal-card glass" style={{ maxWidth: 460, width: '95%', alignItems: 'stretch', textAlign: 'left' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>
                {captureStep === 'signer'
                  ? `Quién firmó · ${captureEtapa.Cliente}`
                  : captureStep === 'scanner'
                    ? 'Escanear código de barras del remito'
                    : 'Fotografiar remito firmado'}
              </h3>
              <button type="button" className="mode-toggle" onClick={closeCaptureModal}>
                <X size={18} />
              </button>
            </div>

            {captureStep === 'signer' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                  Seleccioná qué firma(s) contiene la imagen antes de abrir la cámara:
                </p>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`dev-type-chip ${signerChoice.cliente && !signerChoice.distribuidor ? 'active' : ''}`}
                    onClick={() => setSignerChoice({ cliente: true, distribuidor: false })}
                  >
                    Firma Cliente
                  </button>
                  <button
                    type="button"
                    className={`dev-type-chip ${!signerChoice.cliente && signerChoice.distribuidor ? 'active' : ''}`}
                    onClick={() => setSignerChoice({ cliente: false, distribuidor: true })}
                  >
                    Firma Distribuidor
                  </button>
                  <button
                    type="button"
                    className={`dev-type-chip ${signerChoice.cliente && signerChoice.distribuidor ? 'active' : ''}`}
                    onClick={() => setSignerChoice({ cliente: true, distribuidor: true })}
                  >
                    Ambas firmas
                  </button>
                </div>

                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                  <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: 6 }}>
                    Remito asociado (opcional)
                  </label>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                    <input
                      type="text"
                      className="admin-input"
                      placeholder="Nro. remito (ej. R-0005-00500899)"
                      value={selectedRemito.nro}
                      onChange={(e) => setSelectedRemito((prev) => ({ ...prev, nro: e.target.value }))}
                    />
                    <button
                      type="button"
                      className="dev-scan-btn"
                      style={{ flexShrink: 0 }}
                      onClick={() => setCaptureStep('scanner')}
                    >
                      <ScanLine size={16} />
                      <span>Escanear</span>
                    </button>
                  </div>
                  {(captureEtapa.remitos || []).length > 0 && (
                    <select
                      className="admin-input"
                      style={{ width: '100%' }}
                      value={selectedRemito.id}
                      onChange={(e) => {
                        const found = captureEtapa.remitos.find(
                          (r) => String(r.Id_transaccion_remito) === e.target.value
                        );
                        setSelectedRemito(
                          found ? { id: String(found.Id_transaccion_remito), nro: found.Numeroremito } : { id: '', nro: '' }
                        );
                      }}
                    >
                      <option value="">Elegir de la etapa...</option>
                      {captureEtapa.remitos.map((r) => (
                        <option key={r.Id_transaccion_remito} value={String(r.Id_transaccion_remito)}>
                          {r.Numeroremito} (ID {r.Id_transaccion_remito})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <button
                  type="button"
                  className="admin-btn admin-btn-primary"
                  disabled={!canProceedCamera || saving}
                  onClick={() => setCaptureStep('camera')}
                >
                  <Camera size={16} />
                  <span>Continuar a Cámara</span>
                </button>
              </div>
            )}

            {captureStep === 'scanner' && (
              <BarcodeScanner
                onScanSuccess={handleBarcodeRemito}
                manualButtonLabel="Ingresar número manualmente"
                manualSubmitLabel="Usar Remito"
              />
            )}

            {captureStep === 'camera' && (
              <div>
                <p style={{ margin: '0 0 8px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Se intentará registrar automáticamente tu ubicación GPS al guardar la imagen.
                </p>
                <CameraCapture onPhotoCaptured={handlePhotoCaptured} />
                {saving && (
                  <p style={{ textAlign: 'center', marginTop: 8, fontWeight: 600 }}>
                    Subiendo foto a SharePoint...
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Lightbox */}
      {lightboxFirma && (
        <div className="modal-overlay" onClick={() => setLightboxFirma(null)}>
          <div className="modal-card glass" style={{ maxWidth: 680, width: '94%', padding: 14 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', marginBottom: 8 }}>
              <strong>{lightboxFirma.Nro_remito || 'Remito firmado'} · {getSignerLabel(lightboxFirma)}</strong>
              <button type="button" className="mode-toggle" onClick={() => setLightboxFirma(null)}>
                <X size={18} />
              </button>
            </div>
            <img
              src={lightboxFirma.imagen_preview_url}
              alt="Remito firmado"
              style={{ width: '100%', maxHeight: '72vh', objectFit: 'contain', borderRadius: 8 }}
            />
          </div>
        </div>
      )}

      {/* Editar firmante */}
      {editFirma && (
        <div className="modal-overlay" onClick={() => setEditFirma(null)}>
          <div className="modal-card glass" style={{ maxWidth: 400, width: '92%', alignItems: 'stretch', textAlign: 'left' }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 10px', fontSize: '1rem' }}>Cambiar firmante</h3>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: 14 }}>
              <button
                type="button"
                className={`dev-type-chip ${editSigner.cliente && !editSigner.distribuidor ? 'active' : ''}`}
                onClick={() => setEditSigner({ cliente: true, distribuidor: false })}
              >
                Firma Cliente
              </button>
              <button
                type="button"
                className={`dev-type-chip ${!editSigner.cliente && editSigner.distribuidor ? 'active' : ''}`}
                onClick={() => setEditSigner({ cliente: false, distribuidor: true })}
              >
                Firma Distribuidor
              </button>
              <button
                type="button"
                className={`dev-type-chip ${editSigner.cliente && editSigner.distribuidor ? 'active' : ''}`}
                onClick={() => setEditSigner({ cliente: true, distribuidor: true })}
              >
                Ambas firmas
              </button>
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
      {confirmDelete && (
        <div className="modal-overlay" onClick={() => setConfirmDelete(null)}>
          <div className="modal-card glass" style={{ maxWidth: 380, width: '92%' }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 8px' }}>¿Eliminar imagen?</h3>
            <p style={{ margin: '0 0 14px', fontSize: '0.88rem', color: 'var(--text-muted)' }}>
              Se borrará el registro de firma {confirmDelete.Nro_remito || `#${confirmDelete.Id_remito_firmado}`}.
            </p>
            <div className="unsaved-modal-actions" style={{ width: '100%' }}>
              <button type="button" className="unsaved-btn-secondary" onClick={() => setConfirmDelete(null)}>
                Cancelar
              </button>
              <button type="button" className="unsaved-btn-primary" disabled={saving} onClick={handleConfirmDelete}>
                {saving ? 'Eliminando...' : 'Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
