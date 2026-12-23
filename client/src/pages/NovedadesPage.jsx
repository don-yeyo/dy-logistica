import React, { useState, useEffect, useCallback, useMemo } from 'react';
import HojaRutaHeader from '../components/HojaRutaHeader';
import AlertModal from '../components/AlertModal';
import ProductCombobox from '../components/ProductCombobox';
import BarcodeScanner from '../components/BarcodeScanner';
import { fetchNovedadesHojaRuta } from '../services/api';
import { cacheNovedades, getCachedNovedades } from '../services/offlineStorage';
import { getHojaRutaDraft, patchSectionDraft } from '../services/draftStorage';
import { useAuth } from '../config/AuthContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import {
  RefreshCw,
  ChevronDown,
  ChevronRight,
  Plus,
  Minus,
  Trash2,
  UserPlus,
  Search,
  ScanLine,
  X,
  Inbox,
  FileText
} from 'lucide-react';

function normalizeBarcode(val) {
  return String(val || '').trim().replace(/^0+/, '');
}

function makeLocalId(prefix = 'nv') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function NovedadesPage({ hojaRuta, selectedLugar, onChangeLugar }) {
  const { user } = useAuth();
  const [headerInfo, setHeaderInfo] = useState(hojaRuta);
  const [clientesLista, setClientesLista] = useState([]);
  const [novedades, setNovedades] = useState([]);
  const [deletedIds, setDeletedIds] = useState([]);
  const [itemsAEntregar, setItemsAEntregar] = useState([]);
  const [catalogos, setCatalogos] = useState({ productos: [], clientes: [], motivos: [] });
  const [expandedClientes, setExpandedClientes] = useState({});
  const [defaultEtapa, setDefaultEtapa] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);

  const [scanTargetClienteId, setScanTargetClienteId] = useState(null);
  const [showAddClienteModal, setShowAddClienteModal] = useState(false);
  const [clienteSearch, setClienteSearch] = useState('');
  useBodyScrollLock(Boolean(scanTargetClienteId || showAddClienteModal));

  const motivoByCode = useMemo(() => {
    const map = new Map();
    for (const m of catalogos.motivos || []) {
      map.set(Number(m.codigo), m);
    }
    return map;
  }, [catalogos.motivos]);

  const persistDraft = useCallback(
    (nextNovedades, nextDeletedIds, nextClientes, opts = {}) => {
      if (!user?.email || !hojaRuta?.Transaccionid || !selectedLugar) return;
      patchSectionDraft(
        user.email,
        hojaRuta.Transaccionid,
        'novedades',
        {
          lugar: selectedLugar,
          novedades: nextNovedades,
          deletedIds: nextDeletedIds,
          clientesLista: nextClientes,
          motivos: opts.motivos ?? catalogos.motivos,
          itemsAEntregar: opts.itemsAEntregar ?? itemsAEntregar,
          dirty: opts.dirty !== undefined ? opts.dirty : true
        },
        selectedLugar
      );
    },
    [user?.email, hojaRuta?.Transaccionid, selectedLugar, catalogos.motivos, itemsAEntregar]
  );

  const loadData = useCallback(async () => {
    if (!hojaRuta?.Transaccionid || !selectedLugar) return;
    try {
      setLoading(true);
      setErrorMsg(null);
      let loaded = null;

      if (navigator.onLine) {
        try {
          const res = await fetchNovedadesHojaRuta(hojaRuta.Transaccionid, selectedLugar);
          if (res && res.ok) {
            loaded = res;
            await cacheNovedades(hojaRuta.Transaccionid, res, selectedLugar);
          }
        } catch (apiErr) {
          console.warn('[NovedadesPage] Error API, usando caché local:', apiErr.message);
          loaded = await getCachedNovedades(hojaRuta.Transaccionid, selectedLugar);
          if (!loaded) throw apiErr;
        }
      } else {
        loaded = await getCachedNovedades(hojaRuta.Transaccionid, selectedLugar);
      }

      if (!loaded) {
        setClientesLista([]);
        setNovedades([]);
        return;
      }

      setHeaderInfo(loaded.hoja_ruta || hojaRuta);
      const loadedCatalogos = loaded.catalogos || { productos: [], clientes: [], motivos: [] };
      setCatalogos(loadedCatalogos);
      setItemsAEntregar(loaded.items_a_entregar || []);
      const firstEtapa = loaded.etapas?.[0]?.Id_etapa || `${hojaRuta.Transaccionid}-1`;
      setDefaultEtapa(firstEtapa);

      const baseClientes = (loaded.clientes_etapa || []).map((c) => ({
        ...c,
        Id_etapa: c.Id_etapa || firstEtapa
      }));

      const baseNovedades = (loaded.novedades || []).map((n) => ({
        ...n,
        localId: `db-${n.NovedadId}`,
        Cantidad: String(n.Cantidad ?? '1')
      }));

      const draft = getHojaRutaDraft(user?.email, hojaRuta.Transaccionid, selectedLugar).novedades;
      if (draft?.dirty && Array.isArray(draft.novedades)) {
        setNovedades(draft.novedades);
        setDeletedIds(Array.isArray(draft.deletedIds) ? draft.deletedIds : []);
        const mergedClientes = Array.isArray(draft.clientesLista) && draft.clientesLista.length > 0
          ? draft.clientesLista
          : baseClientes;
        setClientesLista(mergedClientes);
      } else {
        setNovedades(baseNovedades);
        setDeletedIds([]);
        setClientesLista(baseClientes);
      }

      const initialExpanded = {};
      (baseClientes || []).forEach((c, idx) => {
        if (idx === 0 || baseNovedades.some((n) => Number(n.Id_cliente) === Number(c.Id_cliente))) {
          initialExpanded[c.Id_cliente] = true;
        }
      });
      setExpandedClientes((prev) => ({ ...initialExpanded, ...prev }));
    } catch (err) {
      setErrorMsg(err.response?.data?.error || err.message || 'Error al cargar novedades.');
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
      if (sameTx && Array.isArray(e.detail?.sections) && e.detail.sections.includes('novedades')) {
        loadData();
      }
    };
    window.addEventListener('dy-draft-saved', onExternalSaved);
    return () => window.removeEventListener('dy-draft-saved', onExternalSaved);
  }, [hojaRuta?.Transaccionid, loadData]);

  const getRemitoMatches = useCallback(
    (idCliente, productoid) => {
      if (!productoid) return [];
      return (itemsAEntregar || []).filter(
        (it) =>
          Number(it.Id_cliente || 0) === Number(idCliente || 0) &&
          Number(it.Productoid || 0) === Number(productoid)
      );
    },
    [itemsAEntregar]
  );

  const applyAutoRemito = useCallback(
    (row) => {
      const motivo = motivoByCode.get(Number(row.codigo_motivo_dif));
      const tipoMotivo = String(motivo?.tipo_novedad || row.tipo_novedad || 'ENTREGA o DEVOLUCION');

      if (tipoMotivo === 'DEVOLUCION' || row.Tipo === 'DEVOLUCION_ANTERIOR') {
        return {
          ...row,
          tipo_novedad: tipoMotivo,
          Tipo: tipoMotivo === 'DEVOLUCION' ? 'DEVOLUCION' : 'DEVOLUCION_ANTERIOR',
          Operacionitemid_remito: null,
          Id_transaccion_remito: null,
          Numeroremito: null
        };
      }

      if (tipoMotivo === 'ENTREGA' || row.Tipo === 'ENTREGA_ACTUAL') {
        const matches = getRemitoMatches(row.Id_cliente, row.Productoid);
        if (matches.length === 1) {
          return {
            ...row,
            tipo_novedad: tipoMotivo,
            Tipo: tipoMotivo === 'ENTREGA' ? 'ENTREGA' : 'ENTREGA_ACTUAL',
            Operacionitemid_remito: matches[0].Operacionitemid_remito,
            Id_transaccion_remito: matches[0].Id_transaccion_remito,
            Numeroremito: matches[0].Numeroremito
          };
        }
        return {
          ...row,
          tipo_novedad: tipoMotivo,
          Tipo: tipoMotivo === 'ENTREGA' ? 'ENTREGA' : 'ENTREGA_ACTUAL'
        };
      }

      return { ...row, tipo_novedad: tipoMotivo };
    },
    [motivoByCode, getRemitoMatches]
  );

  const handleAddProducto = (cliente, productPrefill = null) => {
    const newRow = applyAutoRemito({
      localId: makeLocalId(),
      NovedadId: null,
      Operacionitemid_remito: null,
      Id_transaccion_remito: null,
      Numeroremito: null,
      Id_etapa: cliente.Id_etapa || defaultEtapa,
      Lugar_de_Entrega: cliente.Lugar_de_Entrega || selectedLugar,
      Id_cliente: cliente.Id_cliente,
      Cliente: cliente.Cliente,
      Productoid: productPrefill?.id_producto || null,
      Producto: productPrefill?.nombre || '',
      Cantidad: '1',
      codigo_motivo_dif: '',
      tipo_novedad: '',
      Tipo: ''
    });

    const next = [...novedades, newRow];
    setNovedades(next);
    setExpandedClientes((prev) => ({ ...prev, [cliente.Id_cliente]: true }));
    persistDraft(next, deletedIds, clientesLista);
  };

  const handleUpdateRow = (localId, patch) => {
    const next = novedades.map((row) => {
      if (row.localId !== localId) return row;
      return applyAutoRemito({ ...row, ...patch });
    });
    setNovedades(next);
    persistDraft(next, deletedIds, clientesLista);
  };

  const handleDeleteRow = (row) => {
    const next = novedades.filter((r) => r.localId !== row.localId);
    const nextDeleted = row.NovedadId ? [...deletedIds, row.NovedadId] : deletedIds;
    setNovedades(next);
    setDeletedIds(nextDeleted);
    persistDraft(next, nextDeleted, clientesLista);
  };

  const handleBarcodeProduct = (code) => {
    const targetCid = scanTargetClienteId;
    setScanTargetClienteId(null);
    const cliente = clientesLista.find((c) => Number(c.Id_cliente) === Number(targetCid));
    if (!cliente) return;

    const clean = normalizeBarcode(code);
    const found = (catalogos.productos || []).find((p) => {
      const mtx = normalizeBarcode(p.codigomtx);
      const cod = normalizeBarcode(p.codigo);
      return (mtx && mtx === clean) || (cod && cod === clean) || String(p.id_producto) === String(code).trim();
    });

    if (!found) {
      setErrorMsg(`No se encontró ningún producto con código / MTX "${code}".`);
      return;
    }

    handleAddProducto(cliente, found);
  };

  const filteredCatalogClientes = useMemo(() => {
    const q = clienteSearch.trim().toLowerCase();
    const existingIds = new Set(clientesLista.map((c) => Number(c.Id_cliente)));
    return (catalogos.clientes || [])
      .filter((c) => !existingIds.has(Number(c.id_cliente)))
      .filter((c) => {
        if (!q) return true;
        return (
          String(c.nombre || '').toLowerCase().includes(q) ||
          String(c.codigo || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 60);
  }, [catalogos.clientes, clientesLista, clienteSearch]);

  const handleAddClienteExterno = (org) => {
    const newCli = {
      Id_cliente: org.id_cliente,
      Codigo_Cliente: org.codigo || '',
      Cliente: org.nombre,
      Id_etapa: defaultEtapa,
      Lugar_de_Entrega: selectedLugar,
      en_hoja_actual: false
    };
    const nextClientes = [...clientesLista, newCli];
    setClientesLista(nextClientes);
    setExpandedClientes((prev) => ({ ...prev, [newCli.Id_cliente]: true }));
    setShowAddClienteModal(false);
    setClienteSearch('');
    persistDraft(novedades, deletedIds, nextClientes);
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
          title="Atención"
          message={errorMsg}
          confirmText="Entendido"
        />
      )}

      {loading ? (
        <div className="hr-empty-state">
          <RefreshCw size={28} className="spin" style={{ color: 'var(--dy-blue)' }} />
          <p>Cargando novedades de {selectedLugar}...</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {clientesLista.length === 0 ? (
            <div className="hr-empty-state">
              <Inbox size={38} style={{ color: 'var(--text-muted)' }} />
              <h3>Sin clientes en este lugar</h3>
              <p>Podés agregar un cliente para registrar devoluciones de otros viajes.</p>
            </div>
          ) : (
            clientesLista.map((cli) => {
              const cliRows = novedades.filter((n) => Number(n.Id_cliente) === Number(cli.Id_cliente));
              const isExpanded = Boolean(expandedClientes[cli.Id_cliente]);

              return (
                <div key={cli.Id_cliente} className="dev-client-card">
                  <button
                    type="button"
                    className="dev-client-header"
                    onClick={() =>
                      setExpandedClientes((prev) => ({
                        ...prev,
                        [cli.Id_cliente]: !prev[cli.Id_cliente]
                      }))
                    }
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                      {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                      <div style={{ textAlign: 'left', minWidth: 0 }}>
                        <div className="dev-client-name">
                          Cliente: <strong>{cli.Cliente}</strong>
                        </div>
                        {!cli.en_hoja_actual && (
                          <span className="dev-extra-badge">Otro viaje / Agregado</span>
                        )}
                      </div>
                    </div>
                    <span className="dev-count-badge">{cliRows.length}</span>
                  </button>

                  {isExpanded && (
                    <div className="dev-client-body">
                      {cliRows.length === 0 ? (
                        <p className="dev-empty-products">
                          Sin novedades registradas para este cliente.
                        </p>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                          {cliRows.map((row) => {
                            const motivoMeta = motivoByCode.get(Number(row.codigo_motivo_dif));
                            const tipoMotivo = String(motivoMeta?.tipo_novedad || row.tipo_novedad || '');
                            const needsChoice = tipoMotivo === 'ENTREGA o DEVOLUCION';
                            const needsRemito =
                              tipoMotivo === 'ENTREGA' ||
                              (needsChoice && row.Tipo === 'ENTREGA_ACTUAL');
                            const matches = needsRemito
                              ? getRemitoMatches(row.Id_cliente, row.Productoid)
                              : [];

                            return (
                              <div key={row.localId} className="dev-product-card">
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <ProductCombobox
                                      productos={catalogos.productos}
                                      value={row.Productoid}
                                      selectedLabel={row.Producto}
                                      onSelect={(prod) =>
                                        handleUpdateRow(row.localId, {
                                          Productoid: prod ? prod.id_producto : null,
                                          Producto: prod ? prod.nombre : '',
                                          Operacionitemid_remito: null,
                                          Id_transaccion_remito: null,
                                          Numeroremito: null
                                        })
                                      }
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    className="dev-delete-btn"
                                    title="Eliminar novedad"
                                    aria-label={`Eliminar novedad ${row.Producto || ''}`}
                                    onClick={() => handleDeleteRow(row)}
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                </div>

                                <div className="dev-fields-row" style={{ marginTop: '8px' }}>
                                  <div className="dev-stepper">
                                    <button
                                      type="button"
                                      aria-label="Restar cantidad"
                                      onClick={() => {
                                        const curr = Math.max(1, parseInt(row.Cantidad || '1', 10) - 1);
                                        handleUpdateRow(row.localId, { Cantidad: String(curr) });
                                      }}
                                    >
                                      <Minus size={14} />
                                    </button>
                                    <input
                                      type="number"
                                      min="1"
                                      step="1"
                                      value={row.Cantidad}
                                      aria-label="Cantidad"
                                      onChange={(e) => handleUpdateRow(row.localId, { Cantidad: e.target.value })}
                                    />
                                    <button
                                      type="button"
                                      aria-label="Sumar cantidad"
                                      onClick={() => {
                                        const curr = Math.max(1, parseInt(row.Cantidad || '0', 10) + 1);
                                        handleUpdateRow(row.localId, { Cantidad: String(curr) });
                                      }}
                                    >
                                      <Plus size={14} />
                                    </button>
                                  </div>

                                  <select
                                    className="dev-green-input"
                                    style={{ flex: 1 }}
                                    value={row.codigo_motivo_dif || ''}
                                    aria-label="Motivo de novedad"
                                    onChange={(e) => {
                                      const cod = e.target.value ? Number(e.target.value) : '';
                                      const nextMeta = motivoByCode.get(cod);
                                      handleUpdateRow(row.localId, {
                                        codigo_motivo_dif: cod,
                                        tipo_novedad: nextMeta?.tipo_novedad || '',
                                        Tipo:
                                          nextMeta?.tipo_novedad === 'DEVOLUCION'
                                            ? 'DEVOLUCION'
                                            : nextMeta?.tipo_novedad === 'ENTREGA'
                                              ? 'ENTREGA'
                                              : '',
                                        Operacionitemid_remito: null,
                                        Id_transaccion_remito: null,
                                        Numeroremito: null
                                      });
                                    }}
                                  >
                                    <option value="">Seleccionar motivo...</option>
                                    {(catalogos.motivos || [])
                                      .filter((m) => String(m.tipo_novedad || '').trim().toUpperCase() !== 'NO APLICA')
                                      .map((m) => (
                                        <option key={m.codigo} value={m.codigo}>
                                          {m.descripcion}
                                        </option>
                                      ))}
                                  </select>
                                </div>

                                {needsChoice && (
                                  <div style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
                                    <button
                                      type="button"
                                      className={`dev-type-chip ${row.Tipo === 'ENTREGA_ACTUAL' ? 'active' : ''}`}
                                      onClick={() =>
                                        handleUpdateRow(row.localId, {
                                          Tipo: 'ENTREGA_ACTUAL',
                                          Operacionitemid_remito: null,
                                          Id_transaccion_remito: null,
                                          Numeroremito: null
                                        })
                                      }
                                    >
                                      Entrega actual
                                    </button>
                                    <button
                                      type="button"
                                      className={`dev-type-chip ${row.Tipo === 'DEVOLUCION_ANTERIOR' ? 'active' : ''}`}
                                      onClick={() =>
                                        handleUpdateRow(row.localId, {
                                          Tipo: 'DEVOLUCION_ANTERIOR',
                                          Operacionitemid_remito: null,
                                          Id_transaccion_remito: null,
                                          Numeroremito: null
                                        })
                                      }
                                    >
                                      Devolución de entregas anteriores
                                    </button>
                                  </div>
                                )}

                                {needsRemito && row.Productoid && (
                                  <div style={{ marginTop: '8px' }}>
                                    {matches.length === 1 ? (
                                      <div className="lugar-info-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                        <FileText size={13} />
                                        Remito asignado automáticamente: <strong>{matches[0].Numeroremito}</strong>
                                      </div>
                                    ) : matches.length > 1 ? (
                                      <select
                                        className="dev-green-input"
                                        style={{ width: '100%' }}
                                        value={row.Operacionitemid_remito || ''}
                                        aria-label="Seleccionar remito"
                                        onChange={(e) => {
                                          const opId = Number(e.target.value);
                                          const found = matches.find((m) => Number(m.Operacionitemid_remito) === opId);
                                          handleUpdateRow(row.localId, {
                                            Operacionitemid_remito: opId || null,
                                            Id_transaccion_remito: found?.Id_transaccion_remito || null,
                                            Numeroremito: found?.Numeroremito || null
                                          });
                                        }}
                                      >
                                        <option value="">Seleccionar remito ({matches.length} disponibles)...</option>
                                        {matches.map((m) => (
                                          <option key={m.Operacionitemid_remito} value={m.Operacionitemid_remito}>
                                            Remito {m.Numeroremito} (Cant: {m.Cantidad})
                                          </option>
                                        ))}
                                      </select>
                                    ) : (
                                      <small style={{ color: 'var(--text-muted)' }}>
                                        Sin remito coincidente en este viaje para este producto.
                                      </small>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="dev-actions-row">
                        <button
                          type="button"
                          className="dev-scan-btn"
                          onClick={() => setScanTargetClienteId(cli.Id_cliente)}
                        >
                          <ScanLine size={16} />
                          <span>Escanear producto</span>
                        </button>
                        <button
                          type="button"
                          className="dev-add-btn"
                          onClick={() => handleAddProducto(cli)}
                        >
                          <Plus size={16} />
                          <span>Agregar producto</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}

          <button
            type="button"
            className="dev-add-client-btn"
            onClick={() => setShowAddClienteModal(true)}
          >
            <UserPlus size={17} />
            <span>Agregar cliente de otros viajes</span>
          </button>
        </div>
      )}

      {scanTargetClienteId && (
        <div className="modal-overlay" onClick={() => setScanTargetClienteId(null)}>
          <div className="modal-card glass" style={{ maxWidth: 440, width: '95%' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>Escanear Producto (MTX)</h3>
              <button type="button" className="mode-toggle" onClick={() => setScanTargetClienteId(null)}>
                <X size={18} />
              </button>
            </div>
            <BarcodeScanner
              scanMode="product"
              onScanSuccess={handleBarcodeProduct}
              manualButtonLabel="Ingresar MTX manualmente"
              manualSubmitLabel="Seleccionar Producto"
            />
          </div>
        </div>
      )}

      {showAddClienteModal && (
        <div className="modal-overlay" onClick={() => setShowAddClienteModal(false)}>
          <div className="modal-card glass" style={{ maxWidth: 460, width: '94%', alignItems: 'stretch', textAlign: 'left' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>Clientes activos (ORGANIZACION)</h3>
              <button type="button" className="mode-toggle" onClick={() => setShowAddClienteModal(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="admin-input-icon-wrap" style={{ marginBottom: 10 }}>
              <Search size={16} />
              <input
                type="text"
                className="admin-input"
                placeholder="Buscar por nombre o código..."
                value={clienteSearch}
                onChange={(e) => setClienteSearch(e.target.value)}
                autoFocus
              />
            </div>
            <div className="dev-client-picker-list" style={{ maxHeight: '50vh', overflowY: 'auto' }}>
              {filteredCatalogClientes.length === 0 ? (
                <p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 16 }}>
                  No se encontraron clientes disponibles.
                </p>
              ) : (
                filteredCatalogClientes.map((org) => (
                  <button
                    key={org.id_cliente}
                    type="button"
                    className="dev-client-picker-item"
                    onClick={() => handleAddClienteExterno(org)}
                  >
                    <strong>{org.nombre}</strong>
                    {org.codigo && <small>Cód: {org.codigo}</small>}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
