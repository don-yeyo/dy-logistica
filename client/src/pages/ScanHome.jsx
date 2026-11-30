import React, { useState, useEffect } from 'react';
import BarcodeScanner from '../components/BarcodeScanner';
import AlertModal from '../components/AlertModal';
import HojaRutaHeader from '../components/HojaRutaHeader';
import { searchRemitoByCode } from '../services/api';
import { searchCachedRemitoByCode, getCachedRemitos } from '../services/offlineStorage';
import {
  Scan,
  List,
  Clock,
  History,
  RefreshCw,
  ChevronRight,
  Truck,
  Building2,
  XCircle,
  CheckCircle2
} from 'lucide-react';

export default function ScanHome({
  hojaRuta,
  selectedLugar = '',
  onChangeLugar,
  onOpenList,
  onSelectRemito
}) {
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [recentControls, setRecentControls] = useState([]);

  const loadRecentHistory = async () => {
    try {
      const cached = await getCachedRemitos();
      const controlled = cached
        .filter((r) => r.estado_firma && r.estado_firma !== 'PENDIENTE')
        .sort(
          (a, b) =>
            new Date(b.fecha_control || b.finne_Fecha) - new Date(a.fecha_control || a.finne_Fecha)
        )
        .slice(0, 5);
      setRecentControls(controlled);
    } catch (e) {
      console.debug('Error loading recent controls:', e);
    }
  };

  useEffect(() => {
    loadRecentHistory();
  }, []);

  const handleCodeDetected = async (code) => {
    if (!code) return;
    try {
      setSearching(true);
      setSearchError(null);

      let foundRemito = null;

      if (navigator.onLine) {
        try {
          const res = await searchRemitoByCode(code);
          if (res && res.ok && res.remito) {
            foundRemito = res.remito;
          }
        } catch (apiErr) {
          console.warn('[ScanHome] Búsqueda en API falló, probando caché local:', apiErr.message);
          foundRemito = await searchCachedRemitoByCode(code);
        }
      } else {
        foundRemito = await searchCachedRemitoByCode(code);
      }

      if (foundRemito) {
        onSelectRemito(foundRemito);
      } else {
        setSearchError({
          code,
          message: `No se encontró ningún remito activo con el código o TransaccionId "${code}".`
        });
      }
    } catch (err) {
      console.error('[ScanHome] Error al procesar código:', err);
      setSearchError({
        code,
        message: 'Error al consultar el remito. Verifique su conexión o intente nuevamente.'
      });
    } finally {
      setSearching(false);
    }
  };

  const getStatusBadge = (estado) => {
    switch (estado) {
      case 'FIRMADO_AMBOS':
        return (
          <span className="status-pill signed-client">
            <CheckCircle2 size={12} /> Ambos
          </span>
        );
      case 'FIRMADO_CLIENTE':
        return (
          <span className="status-pill signed-client">
            <Building2 size={12} /> Cliente
          </span>
        );
      case 'FIRMADO_INTERMEDIARIO':
        return (
          <span className="status-pill signed-interm">
            <Truck size={12} /> Distrib.
          </span>
        );
      case 'NO_FIRMADO':
        return (
          <span className="status-pill not-signed">
            <XCircle size={12} /> Sin firma
          </span>
        );
      default:
        return (
          <span className="status-pill pending">
            <Clock size={12} /> Pendiente
          </span>
        );
    }
  };

  return (
    <div className="scan-home-container module-page">
      {hojaRuta && (
        <HojaRutaHeader
          hojaRuta={hojaRuta}
          selectedLugar={selectedLugar}
          onChangeLugar={onChangeLugar}
        />
      )}

      {/* Cabecera Camera-First + Botón secundario Ver pendientes */}
      <div className="scan-home-header">
        <div className="scan-home-header-bar">
          <div className="scan-home-title-row">
            <div className="scan-icon-bubble">
              <Scan size={22} />
            </div>
            <div>
              <h2 className="scan-main-title">Escanear Remito</h2>
              <p className="scan-sub-caption">Cualquier remito activo del recorrido o reemplazos</p>
            </div>
          </div>

          {onOpenList && (
            <button
              type="button"
              className="scan-list-btn"
              onClick={onOpenList}
            >
              <List size={16} />
              <span>Ver pendientes</span>
            </button>
          )}
        </div>
      </div>

      {/* Visor de Cámara y Escáner */}
      <div className="scan-viewport-card">
        <BarcodeScanner
          isPaused={searching}
          onScanSuccess={handleCodeDetected}
          onError={(err) => console.warn('Scanner error:', err)}
        />
      </div>

      {/* Indicador de Búsqueda Activa */}
      {searching && (
        <div className="scan-loading-card">
          <RefreshCw size={24} className="spin" style={{ color: 'var(--dy-blue)' }} />
          <span>Buscando remito en sistema...</span>
        </div>
      )}

      {/* Modal / Alerta de Remito No Encontrado */}
      <AlertModal
        isOpen={Boolean(searchError)}
        onClose={() => setSearchError(null)}
        type="warning"
        title="Remito No Encontrado"
        message={searchError?.message}
        details={searchError?.code ? `Código leído: ${searchError.code}` : null}
        buttonText="Reintentar Escaneo"
      />

      {/* Historial Reciente de Remitos Controlados */}
      {recentControls.length > 0 && (
        <div className="recent-scans-section">
          <div className="section-label" style={{ marginBottom: '10px' }}>
            <History size={16} style={{ color: 'var(--dy-blue)' }} />
            <span>Remitos controlados recientemente ({recentControls.length})</span>
          </div>

          <div className="recent-scans-list">
            {recentControls.map((remito) => (
              <div
                key={remito.id}
                className="recent-scan-item"
                onClick={() => onSelectRemito(remito)}
              >
                <div className="recent-scan-left">
                  <div className="recent-scan-cbte">
                    {remito.finne_Comprobante || `ID: ${remito.id}`}
                  </div>
                  <div className="recent-scan-client">
                    {remito.finne_Cliente}
                  </div>
                  {remito.nro_hoja_ruta && (
                    <div className="recent-scan-ejemplar">
                      HR: <strong>{remito.nro_hoja_ruta}</strong>
                    </div>
                  )}
                </div>

                <div className="recent-scan-right">
                  {getStatusBadge(remito.estado_firma)}
                  <ChevronRight size={18} style={{ color: '#94a3b8' }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
