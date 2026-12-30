import React, { useState, useEffect, useCallback, useMemo } from 'react';
import HojaRutaHeader from '../components/HojaRutaHeader';
import AlertModal from '../components/AlertModal';
import ConfirmModal from '../components/ConfirmModal';
import ProductCombobox from '../components/ProductCombobox';
import MotivoSelect from '../components/MotivoSelect';
import BarcodeScanner from '../components/BarcodeScanner';
import {
  fetchNovedadesHojaRuta,
  fetchProductosClienteHojaRuta,
  reabrirClienteInforme
} from '../services/api';
import {
  cacheNovedades,
  getCachedNovedades,
  cacheProductosCliente,
  getCachedProductosCliente
} from '../services/offlineStorage';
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
  FileText,
  Calendar,
  Lock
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
  const [informesMap, setInformesMap] = useState({});
  const [catalogos, setCatalogos] = useState({ productos: [], clientes: [], motivos: [] });
  const [productosPorCliente, setProductosPorCliente] = useState({});
  const [expandedClientes, setExpandedClientes] = useState({});
  const [defaultEtapa, setDefaultEtapa] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);

  const [scanTarget, setScanTarget] = useState(null); // { clienteId, rowLocalId }
  const [showAddClienteModal, setShowAddClienteModal] = useState(false);
  const [clienteSearch, setClienteSearch] = useState('');
  const [reopenTarget, setReopenTarget] = useState(null);
  const [reopening, setReopening] = useState(false);

  useBodyScrollLock(Boolean(scanTarget || showAddClienteModal || reopenTarget));

  const sortedMotivos = useMemo(() => {
    return (catalogos.motivos || [])
      .map((m) => ({
        ...m,
        tipo_novedad: String(m.tipo_novedad || '').trim().toUpperCase()
      }))
      .filter((m) => m.tipo_novedad === 'ENTREGA' || m.tipo_novedad === 'DEVOLUCION')
      .sort((a, b) => {
        if (a.tipo_novedad !== b.tipo_novedad) {
          return a.tipo_novedad === 'ENTREGA' ? -1 : 1;
        }
        return String(a.descripcion || '').localeCompare(String(b.descripcion || ''), 'es');
      });
  }, [catalogos.motivos]);

  const motivoByCode = useMemo(() => {
    const map = new Map();
    for (const m of sortedMotivos) {
      map.set(Number(m.codigo), m);
    }
    return map;
  }, [sortedMotivos]);

  const isHojaRutaCerrada = headerInfo?.estado_cierre === 'CERRADA';

  const ensureProductosCliente = useCallback(
    async (cli) => {
      if (!cli?.Id_cliente || !hojaRuta?.Transaccionid) return;
      const cid = Number(cli.Id_cliente);
      if (productosPorCliente[cid]) return;

      const cacheKey = `${cli.Codigo_Cliente || cid}`;
      if (navigator.onLine) {
        try {
          const res = await fetchProductosClienteHojaRuta(hojaRuta.Transaccionid, {
            idCliente: cid,
            clienteCodigo: cli.Codigo_Cliente || ''
          });
          if (res?.ok && Array.isArray(res.productos)) {
            setProductosPorCliente((prev) => ({ ...prev, [cid]: res.productos }));
            await cacheProductosCliente(cacheKey, { productos: res.productos, source: res.source });
            return;
          }
        } catch (err) {
          console.warn('[NovedadesPage] Error productos Finnegans, usando caché:', err.message);
        }
      }

      const cached = await getCachedProductosCliente(cacheKey);
      if (cached?.productos?.length) {
        setProductosPorCliente((prev) => ({ ...prev, [cid]: cached.productos }));
      }
    },
    [hojaRuta?.Transaccionid, productosPorCliente]
  );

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
          motivos: opts.motivos ?? sortedMotivos,
          itemsAEntregar: opts.itemsAEntregar ?? itemsAEntregar,
          dirty: opts.dirty !== undefined ? opts.dirty : true
        },
        selectedLugar
      );
    },
    [user?.email, hojaRuta?.Transaccionid, selectedLugar, sortedMotivos, itemsAEntregar]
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

      const infMap = {};
      for (const inf of loaded.informes_clientes || []) {
        infMap[Number(inf.Id_cliente)] = inf;
      }
      setInformesMap(infMap);

      const baseClientes = (loaded.clientes_etapa || []).map((c) => ({
        ...c,
        Id_etapa: c.Id_etapa || firstEtapa
      }));

      const baseNovedades = (loaded.novedades || []).map((n) => ({
        ...n,
        localId: `db-${n.NovedadId}`,
        Cantidad: String(n.Cantidad ?? '1'),
        fecha_vencimiento: n.fecha_vencimiento ? String(n.fecha_vencimiento).slice(0, 10) : ''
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
        const isClosed = infMap[Number(c.Id_cliente)]?.estado === 'CERRADO';
        if (!isClosed && (idx === 0 || baseNovedades.some((n) => Number(n.Id_cliente) === Number(c.Id_cliente)))) {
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
      if (sameTx && Array.isArray(e.detail?.sections) && (e.detail.sections.includes('novedades') || e.detail.sections.includes('cierre'))) {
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

  const getProductosValidosParaFila = useCallback(
    (idCliente, tipoMotivo) => {
      const baseList = productosPorCliente[Number(idCliente)] || catalogos.productos || [];
      if (tipoMotivo !== 'ENTREGA') {
        return baseList;
      }

      const validItems = (itemsAEntregar || []).filter(
        (it) => Number(it.Id_cliente || 0) === Number(idCliente || 0)
      );
      const validIds = new Set(validItems.map((it) => Number(it.Productoid)));
      const validCodes = new Set(
        validItems.map((it) => String(it.Codigo_Producto || '').trim().toUpperCase()).filter(Boolean)
      );

      const fromBase = baseList.filter(
        (p) =>
          validIds.has(Number(p.id_producto)) ||
          validCodes.has(String(p.codigo || '').trim().toUpperCase())
      );

      // Si algún producto de los remitos no vino en la lista base de Finnegans, incluirlo igual
      const includedIds = new Set(fromBase.map((p) => Number(p.id_producto)));
      const extras = [];
      for (const it of validItems) {
        const pid = Number(it.Productoid);
        if (!includedIds.has(pid)) {
          includedIds.add(pid);
          extras.push({
            id_producto: pid,
            codigo: it.Codigo_Producto || '',
            nombre: it.Producto || `Producto #${pid}`,
            codigomtx: it.Codigomtx || ''
          });
        }
      }
      return [...fromBase, ...extras].sort((a, b) =>
        String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es')
      );
    },
    [productosPorCliente, catalogos.productos, itemsAEntregar]
  );

  const applyAutoRemito = useCallback(
    (row) => {
      const motivo = motivoByCode.get(Number(row.codigo_motivo_dif));
      const tipoMotivo = String(motivo?.tipo_novedad || row.tipo_novedad || '').trim().toUpperCase();

      if (tipoMotivo === 'DEVOLUCION') {
        const qtyNum = parseInt(row.Cantidad || '1', 10);
        return {
          ...row,
          tipo_novedad: 'DEVOLUCION',
          Tipo: 'DEVOLUCION',
          Cantidad: Number.isInteger(qtyNum) && qtyNum >= 1 ? String(qtyNum) : '1',
          Operacionitemid_remito: null,
          Id_transaccion_remito: null,
          Numeroremito: null
        };
      }

      if (tipoMotivo === 'ENTREGA') {
        const matches = getRemitoMatches(row.Id_cliente, row.Productoid);
        const qtyNum = parseInt(row.Cantidad || '', 10);
        const safeQty = Number.isInteger(qtyNum) && qtyNum !== 0 ? String(qtyNum) : '-1';
        if (matches.length === 1) {
          return {
            ...row,
            tipo_novedad: 'ENTREGA',
            Tipo: 'ENTREGA',
            Cantidad: row.Cantidad === '-' ? '-' : (row.Cantidad === '' ? '' : safeQty),
            fecha_vencimiento: '',
            Operacionitemid_remito: matches[0].Operacionitemid_remito,
            Id_transaccion_remito: matches[0].Id_transaccion_remito,
            Numeroremito: matches[0].Numeroremito
          };
        }
        return {
          ...row,
          tipo_novedad: 'ENTREGA',
          Tipo: 'ENTREGA',
          Cantidad: row.Cantidad === '-' ? '-' : (row.Cantidad === '' ? '' : safeQty),
          fecha_vencimiento: ''
        };
      }

      return { ...row, tipo_novedad: tipoMotivo };
    },
    [motivoByCode, getRemitoMatches]
  );

  const handleAddNovedad = (cliente) => {
    ensureProductosCliente(cliente);
    const newRow = {
      localId: makeLocalId(),
      NovedadId: null,
      Operacionitemid_remito: null,
      Id_transaccion_remito: null,
      Numeroremito: null,
      Id_etapa: cliente.Id_etapa || defaultEtapa,
      Lugar_de_Entrega: cliente.Lugar_de_Entrega || selectedLugar,
      Id_cliente: cliente.Id_cliente,
      Cliente: cliente.Cliente,
      Productoid: null,
      Producto: '',
      Cantidad: '1',
      codigo_motivo_dif: '',
      tipo_novedad: '',
      Tipo: '',
      fecha_vencimiento: ''
    };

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

  const handleStepCantidad = (row, delta, tipoMotivo) => {
    const current = parseInt(row.Cantidad, 10);
    let nextVal = Number.isInteger(current) ? current + delta : (delta > 0 ? 1 : -1);
    if (tipoMotivo === 'DEVOLUCION') {
      nextVal = Math.max(1, nextVal);
    } else if (nextVal === 0) {
      nextVal = delta > 0 ? 1 : -1;
    }
    handleUpdateRow(row.localId, { Cantidad: String(nextVal) });
  };

  const handleBarcodeProduct = (code) => {
    const target = scanTarget;
    setScanTarget(null);
    if (!target) return;

    const row = novedades.find((r) => r.localId === target.rowLocalId);
    const cliente = clientesLista.find((c) => Number(c.Id_cliente) === Number(target.clienteId));
    if (!row || !cliente) return;

    const motivoMeta = motivoByCode.get(Number(row.codigo_motivo_dif));
    const tipoMotivo = String(motivoMeta?.tipo_novedad || row.tipo_novedad || '').trim().toUpperCase();
    const validList = getProductosValidosParaFila(cliente.Id_cliente, tipoMotivo);

    const clean = normalizeBarcode(code);
    const matchInCatalog = (list) =>
      (list || []).find((p) => {
        const mtx = normalizeBarcode(p.codigomtx);
        const cod = normalizeBarcode(p.codigo);
        return (mtx && mtx === clean) || (cod && cod === clean) || String(p.id_producto) === String(code).trim();
      });

    const foundValid = matchInCatalog(validList);
    if (!foundValid) {
      const existsGlobal = matchInCatalog(catalogos.productos || []);
      if (existsGlobal && tipoMotivo === 'ENTREGA') {
        setErrorMsg(
          `El producto "${existsGlobal.nombre}" (${code}) no figura en los remitos transportados en esta Hoja de Ruta para ${cliente.Cliente}.`
        );
      } else if (existsGlobal && tipoMotivo === 'DEVOLUCION') {
        setErrorMsg(
          `El producto "${existsGlobal.nombre}" (${code}) no está habilitado para el cliente ${cliente.Cliente}.`
        );
      } else {
        setErrorMsg(`No se encontró ningún producto válido con código / MTX "${code}".`);
      }
      return;
    }

    handleUpdateRow(row.localId, {
      Productoid: foundValid.id_producto,
      Producto: foundValid.nombre,
      Operacionitemid_remito: null,
      Id_transaccion_remito: null,
      Numeroremito: null
    });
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
    ensureProductosCliente(newCli);
    setShowAddClienteModal(false);
    setClienteSearch('');
    persistDraft(novedades, deletedIds, nextClientes);
  };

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
              <p>Podés agregar un cliente habitual del destino para registrar devoluciones.</p>
            </div>
          ) : (
            clientesLista.map((cli) => {
              const cliRows = novedades.filter((n) => Number(n.Id_cliente) === Number(cli.Id_cliente));
              const isClosed = informesMap[Number(cli.Id_cliente)]?.estado === 'CERRADO';
              const isExpanded = !isClosed && Boolean(expandedClientes[cli.Id_cliente]);

              return (
                <div
                  key={cli.Id_cliente}
                  className={`dev-client-card ${isClosed ? 'client-card-closed' : ''}`}
                >
                  <button
                    type="button"
                    className="dev-client-header"
                    onClick={() => {
                      if (isClosed) {
                        if (isHojaRutaCerrada) {
                          setErrorMsg('Esta hoja de ruta ya fue cerrada en planta y no puede reabrirse.');
                        } else {
                          setReopenTarget(cli);
                        }
                        return;
                      }
                      const nextExp = !expandedClientes[cli.Id_cliente];
                      if (nextExp) ensureProductosCliente(cli);
                      setExpandedClientes((prev) => ({
                        ...prev,
                        [cli.Id_cliente]: nextExp
                      }));
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                      {isClosed ? <Lock size={16} /> : isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                      <div style={{ textAlign: 'left', minWidth: 0 }}>
                        <div className="dev-client-name">
                          Cliente: <strong>{cli.Cliente}</strong>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                          {isClosed && (
                            <span className="client-closed-badge">Informe cerrado</span>
                          )}
                          {!cli.en_hoja_actual && (
                            <span className="dev-extra-badge">Habitual del destino</span>
                          )}
                        </div>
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
                            const tipoMotivo = String(motivoMeta?.tipo_novedad || row.tipo_novedad || '').trim().toUpperCase();
                            const hasMotivo = tipoMotivo === 'ENTREGA' || tipoMotivo === 'DEVOLUCION';
                            const isEntrega = tipoMotivo === 'ENTREGA';
                            const isDevolucion = tipoMotivo === 'DEVOLUCION';
                            const productosFila = hasMotivo
                              ? getProductosValidosParaFila(cli.Id_cliente, tipoMotivo)
                              : [];
                            const matches = isEntrega
                              ? getRemitoMatches(row.Id_cliente, row.Productoid)
                              : [];

                            return (
                              <div key={row.localId} className="dev-product-card">
                                {/* 1. Motivo primero + eliminar */}
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <MotivoSelect
                                      motivos={sortedMotivos}
                                      value={row.codigo_motivo_dif}
                                      onChange={(m) => {
                                        ensureProductosCliente(cli);
                                        const nextTipo = String(m.tipo_novedad || '').trim().toUpperCase();
                                        handleUpdateRow(row.localId, {
                                          codigo_motivo_dif: m.codigo,
                                          tipo_novedad: nextTipo,
                                          Tipo: nextTipo,
                                          Productoid: null,
                                          Producto: '',
                                          Cantidad: nextTipo === 'ENTREGA' ? '-1' : '1',
                                          fecha_vencimiento: '',
                                          Operacionitemid_remito: null,
                                          Id_transaccion_remito: null,
                                          Numeroremito: null
                                        });
                                      }}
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

                                {/* 2. Producto + botón escanear (deshabilitados hasta elegir motivo) */}
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '8px' }}>
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <ProductCombobox
                                      productos={productosFila}
                                      value={row.Productoid}
                                      selectedLabel={row.Producto}
                                      disabled={!hasMotivo}
                                      placeholder={
                                        !hasMotivo
                                          ? 'Seleccioná primero un motivo...'
                                          : isEntrega
                                            ? 'Buscar producto del remito...'
                                            : 'Buscar producto del cliente...'
                                      }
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
                                    className="dev-scan-inline-btn"
                                    disabled={!hasMotivo}
                                    title={hasMotivo ? 'Escanear código de barras del producto' : 'Seleccioná primero un motivo'}
                                    aria-label="Escanear producto"
                                    onClick={() =>
                                      setScanTarget({
                                        clienteId: cli.Id_cliente,
                                        rowLocalId: row.localId
                                      })
                                    }
                                  >
                                    <ScanLine size={18} />
                                  </button>
                                </div>

                                {/* 3. Cantidad (negativa permitida en ENTREGA, nunca 0; >= 1 en DEVOLUCION) */}
                                <div className="dev-fields-row" style={{ marginTop: '8px', alignItems: 'center' }}>
                                  <div className={`dev-stepper ${!hasMotivo ? 'is-disabled' : ''}`}>
                                    <button
                                      type="button"
                                      disabled={!hasMotivo}
                                      aria-label="Restar cantidad"
                                      onClick={() => handleStepCantidad(row, -1, tipoMotivo)}
                                    >
                                      <Minus size={14} />
                                    </button>
                                    <input
                                      type="number"
                                      disabled={!hasMotivo}
                                      min={isDevolucion ? '1' : undefined}
                                      step="1"
                                      value={row.Cantidad}
                                      aria-label="Cantidad"
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        if (isDevolucion && val !== '' && Number(val) < 1) {
                                          return;
                                        }
                                        if (isEntrega && val === '0') {
                                          return;
                                        }
                                        handleUpdateRow(row.localId, { Cantidad: val });
                                      }}
                                    />
                                    <button
                                      type="button"
                                      disabled={!hasMotivo}
                                      aria-label="Sumar cantidad"
                                      onClick={() => handleStepCantidad(row, 1, tipoMotivo)}
                                    >
                                      <Plus size={14} />
                                    </button>
                                  </div>

                                  {isDevolucion && (
                                    <div className="dev-venc-wrap">
                                      <label className="dev-venc-label" htmlFor={`venc-${row.localId}`}>
                                        <Calendar size={12} />
                                        <span>Fecha de vencimiento *</span>
                                      </label>
                                      <input
                                        id={`venc-${row.localId}`}
                                        type="date"
                                        required
                                        className="dev-green-input dev-venc-input"
                                        value={row.fecha_vencimiento || ''}
                                        onClick={(e) => {
                                          if (typeof e.currentTarget.showPicker === 'function') {
                                            try {
                                              e.currentTarget.showPicker();
                                            } catch {
                                              // Ignorar si el navegador bloquea showPicker
                                            }
                                          }
                                        }}
                                        onChange={(e) =>
                                          handleUpdateRow(row.localId, { fecha_vencimiento: e.target.value })
                                        }
                                      />
                                    </div>
                                  )}
                                </div>

                                {isEntrega && row.Productoid && (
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
                          className="dev-add-btn"
                          style={{ width: '100%' }}
                          onClick={() => handleAddNovedad(cli)}
                        >
                          <Plus size={16} />
                          <span>Agregar novedad</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}

          {!isHojaRutaCerrada && (
            <button
              type="button"
              className="dev-add-client-btn"
              onClick={() => setShowAddClienteModal(true)}
            >
              <UserPlus size={17} />
              <span>Agregar cliente de otros viajes</span>
            </button>
          )}
        </div>
      )}

      {scanTarget && (
        <div className="modal-overlay">
          <div className="modal-card glass" style={{ maxWidth: 440, width: '95%' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>Escanear Producto</h3>
              <button type="button" className="mode-toggle" onClick={() => setScanTarget(null)}>
                <X size={18} />
              </button>
            </div>
            <BarcodeScanner
              scanMode="product"
              onScanSuccess={handleBarcodeProduct}
              tipText="Alinee el código de barras del producto dentro del recuadro"
              manualButtonLabel="Ingresar manualmente"
              manualModalTitle="Ingreso Manual"
              manualModalDescription="Ingrese el número que figura debajo del código de barras del producto."
              manualPlaceholder="Ej: 7795293202158"
              manualSubmitLabel="Seleccionar Producto"
            />
          </div>
        </div>
      )}

      {showAddClienteModal && (
        <div className="modal-overlay">
          <div className="modal-card glass" style={{ maxWidth: 460, width: '94%', alignItems: 'stretch', textAlign: 'left' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>Clientes habituales del destino</h3>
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
                  No hay otros clientes habituales registrados para este lugar de entrega.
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

      <ConfirmModal
        isOpen={Boolean(reopenTarget)}
        title="¿Reabrir informe del cliente?"
        message={
          reopenTarget
            ? `El informe de ${reopenTarget.Cliente} ya fue cerrado. ¿Deseás reabrirlo para corregir datos y volver a enviarlo?`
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
