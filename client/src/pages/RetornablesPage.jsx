import React, { useState, useEffect, useCallback } from 'react';
import HojaRutaHeader from '../components/HojaRutaHeader';
import AlertModal from '../components/AlertModal';
import ConfirmModal from '../components/ConfirmModal';
import { fetchRetornablesHojaRuta, reabrirClienteInforme } from '../services/api';
import { cacheRetornables, getCachedRetornables } from '../services/offlineStorage';
import { getHojaRutaDraft, patchSectionDraft } from '../services/draftStorage';
import { useAuth } from '../config/AuthContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { RefreshCw, Plus, Minus, Inbox, Lock } from 'lucide-react';

export default function RetornablesPage({ hojaRuta, selectedLugar, onChangeLugar }) {
  const { user } = useAuth();
  const [headerInfo, setHeaderInfo] = useState(hojaRuta);
  const [items, setItems] = useState([]);
  const [informesMap, setInformesMap] = useState({});
  const [reopenTarget, setReopenTarget] = useState(null);
  const [reopening, setReopening] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);
  useBodyScrollLock(Boolean(reopenTarget));

  const loadData = useCallback(async () => {
    if (!hojaRuta?.Transaccionid || !selectedLugar) return;
    try {
      setLoading(true);
      setErrorMsg(null);
      let loadedHeader = hojaRuta;
      let loadedItems = [];
      let loadedInformes = [];

      if (navigator.onLine) {
        try {
          const res = await fetchRetornablesHojaRuta(hojaRuta.Transaccionid, selectedLugar);
          if (res && res.ok) {
            loadedHeader = res.hoja_ruta || hojaRuta;
            loadedItems = res.items || [];
            loadedInformes = res.informes_clientes || [];
            await cacheRetornables(hojaRuta.Transaccionid, res, selectedLugar);
          }
        } catch (apiErr) {
          console.warn('[RetornablesPage] Error API, usando caché local:', apiErr.message);
          const cached = await getCachedRetornables(hojaRuta.Transaccionid, selectedLugar);
          if (cached) {
            loadedHeader = cached.hoja_ruta || hojaRuta;
            loadedItems = cached.items || [];
            loadedInformes = cached.informes_clientes || [];
          } else {
            throw apiErr;
          }
        }
      } else {
        const cached = await getCachedRetornables(hojaRuta.Transaccionid, selectedLugar);
        if (cached) {
          loadedHeader = cached.hoja_ruta || hojaRuta;
          loadedItems = cached.items || [];
          loadedInformes = cached.informes_clientes || [];
        }
      }

      const infMap = {};
      for (const inf of loadedInformes) {
        infMap[Number(inf.Id_cliente)] = inf;
      }
      setInformesMap(infMap);
      setHeaderInfo(loadedHeader);
      const baseItems = (loadedItems || []).map((it, idx) => ({
        ...it,
        localKey: `${it.Id_etapa || idx}__${it.id_cliente || idx}`,
        cajones_entregados: String(it.cajones_entregados ?? 0),
        cajones_devueltos: String(it.cajones_devueltos ?? 0),
        pallets_entregados: String(it.pallets_entregados ?? 0),
        pallets_devueltos: String(it.pallets_devueltos ?? 0)
      }));

      const draft = getHojaRutaDraft(user?.email, hojaRuta.Transaccionid, selectedLugar).retornables;
      if (draft?.dirty && Array.isArray(draft.items)) {
        setItems(draft.items);
      } else {
        setItems(baseItems);
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || err.message || 'Error al cargar retornables.');
    } finally {
      setLoading(false);
    }
  }, [hojaRuta, selectedLugar, user?.email]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const onExternalSaved = (e) => {
      const sameTx = Number(e.detail?.transaccionId) === Number(hojaRuta?.Transaccionid);
      if (sameTx && Array.isArray(e.detail?.sections) && (e.detail.sections.includes('retornables') || e.detail.sections.includes('cierre'))) {
        loadData();
      }
    };
    window.addEventListener('dy-draft-saved', onExternalSaved);
    return () => window.removeEventListener('dy-draft-saved', onExternalSaved);
  }, [hojaRuta?.Transaccionid, loadData]);

  const updateField = (localKey, field, nextValue) => {
    const next = items.map((it) => (it.localKey === localKey ? { ...it, [field]: nextValue } : it));
    setItems(next);
    if (user?.email && hojaRuta?.Transaccionid && selectedLugar) {
      patchSectionDraft(
        user.email,
        hojaRuta.Transaccionid,
        'retornables',
        {
          lugar: selectedLugar,
          items: next,
          dirty: true
        },
        selectedLugar
      );
    }
  };

  const handleConfirmReopen = async () => {
    if (!reopenTarget || !hojaRuta?.Transaccionid) return;
    try {
      setReopening(true);
      await reabrirClienteInforme(hojaRuta.Transaccionid, {
        lugar: selectedLugar,
        id_cliente: reopenTarget.id_cliente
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
      setErrorMsg(err.response?.data?.error || err.message || 'No se pudo reabrir el cliente.');
    } finally {
      setReopening(false);
    }
  };

  const renderCounter = (item, field, labelDesktop, labelMobile, colorClass, disabled = false) => {
    const val = parseInt(item[field] || '0', 10) || 0;
    return (
      <div className={`cajon-counter-box ${colorClass}`}>
        <span className="cajon-counter-label">
          <span className="label-desktop">{labelDesktop}</span>
          <span className="label-mobile">{labelMobile}</span>
        </span>
        <div className={`cajon-stepper ${disabled ? 'is-disabled' : ''}`}>
          <button
            type="button"
            disabled={disabled}
            aria-label={`Restar ${labelDesktop} de ${item.Cliente}`}
            onClick={() => updateField(item.localKey, field, String(Math.max(0, val - 1)))}
          >
            <Minus size={16} />
          </button>
          <input
            type="number"
            min="0"
            step="1"
            disabled={disabled}
            aria-label={`${labelDesktop} de ${item.Cliente}`}
            value={item[field]}
            onChange={(e) => updateField(item.localKey, field, e.target.value)}
          />
          <button
            type="button"
            disabled={disabled}
            aria-label={`Sumar ${labelDesktop} de ${item.Cliente}`}
            onClick={() => updateField(item.localKey, field, String(val + 1))}
          >
            <Plus size={16} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="module-page page-transition">
      <HojaRutaHeader
        hojaRuta={headerInfo}
        selectedLugar={selectedLugar}
        onChangeLugar={onChangeLugar}
      />

      {errorMsg && (
        <AlertModal
          isOpen={Boolean(errorMsg)}
          onClose={() => setErrorMsg(null)}
          type="error"
          title="Error"
          message={errorMsg}
          confirmText="Entendido"
        />
      )}

      {loading ? (
        <div className="hr-empty-state">
          <RefreshCw size={28} className="spin" style={{ color: 'var(--dy-blue)' }} />
          <p>Cargando retornables...</p>
        </div>
      ) : items.length === 0 ? (
        <div className="hr-empty-state">
          <Inbox size={38} style={{ color: 'var(--text-muted)' }} />
          <h3>Sin clientes en este lugar</h3>
          <p>No hay etapas asignadas para registrar cajones o pallets.</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {items.map((item) => {
            const diffCaj = (parseInt(item.cajones_devueltos || '0', 10) || 0) - (parseInt(item.cajones_entregados || '0', 10) || 0);
            const diffPal = (parseInt(item.pallets_devueltos || '0', 10) || 0) - (parseInt(item.pallets_entregados || '0', 10) || 0);
            const diffClass = (d) => (d > 0 ? 'positive' : d < 0 ? 'negative' : 'neutral');
            const isClosed = informesMap[Number(item.id_cliente)]?.estado === 'CERRADO';
            return (
              <div
                key={item.localKey}
                className={`cajon-card ${isClosed ? 'client-card-closed' : ''}`}
                onClick={() => {
                  if (isClosed) {
                    if (headerInfo?.estado_cierre === 'CERRADA') {
                      setErrorMsg('Esta hoja de ruta ya fue cerrada en planta y no puede reabrirse.');
                    } else {
                      setReopenTarget(item);
                    }
                  }
                }}
                style={isClosed ? { cursor: 'pointer' } : undefined}
              >
                <div className="cajon-card-header">
                  <div>
                    <div className="cajon-client-name" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {isClosed && <Lock size={14} />}
                      <span>{item.Cliente}</span>
                    </div>
                    <div className="cajon-client-addr">{item.Lugar_de_Entrega}</div>
                    {isClosed && (
                      <span className="client-closed-badge" style={{ marginTop: 4 }}>Informe cerrado</span>
                    )}
                  </div>
                  <div className="cajon-badges-col">
                    <span className={`cajon-diff-pill ${diffClass(diffCaj)}`}>
                      Caj: {diffCaj > 0 ? `+${diffCaj}` : diffCaj}
                    </span>
                    <span className={`cajon-diff-pill ${diffClass(diffPal)}`}>
                      Pal: {diffPal > 0 ? `+${diffPal}` : diffPal}
                    </span>
                  </div>
                </div>

                <div className="cajon-counters-grid">
                  {renderCounter(item, 'cajones_entregados', 'CAJONES ENTREGADOS', 'Cajones entr.', 'entregados', isClosed)}
                  {renderCounter(item, 'cajones_devueltos', 'CAJONES DEVUELTOS', 'Cajones dev.', 'devueltos', isClosed)}
                  {renderCounter(item, 'pallets_entregados', 'PALLETS ENTREGADOS', 'Pallets entr.', 'pallets-ent', isClosed)}
                  {renderCounter(item, 'pallets_devueltos', 'PALLETS DEVUELTOS', 'Pallets dev.', 'pallets-dev', isClosed)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(reopenTarget)}
        title="¿Reabrir informe del cliente?"
        message={
          reopenTarget
            ? `El informe de ${reopenTarget.Cliente} ya fue cerrado. ¿Deseás reabrirlo para corregir los retornables y volver a enviarlo?`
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
