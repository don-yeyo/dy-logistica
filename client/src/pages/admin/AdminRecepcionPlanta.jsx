import React, { useState, useEffect, useCallback } from 'react';
import {
  fetchAdminRecepcionPlanta,
  fetchAdminRecepcionPlantaDetalle,
  saveAdminRecepcionPlanta
} from '../../services/api';
import AdminPagination from './AdminPagination';
import ConfirmModal from '../../components/ConfirmModal';
import { Search, ArrowLeft, CheckCircle2, PackageCheck, Save, Lock } from 'lucide-react';

const DEFAULT_PAGE_SIZE = Number(import.meta.env.VITE_ADMIN_PAGE_SIZE || 15);

export default function AdminRecepcionPlanta() {
  const [viajes, setViajes] = useState([]);
  const [q, setQ] = useState('');
  const [estado, setEstado] = useState('PENDIENTE');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [pagination, setPagination] = useState({ page: 1, page_size: DEFAULT_PAGE_SIZE, total: 0, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const [selectedTxId, setSelectedTxId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [devolucionesForm, setDevolucionesForm] = useState([]);
  const [retornablesForm, setRetornablesForm] = useState([]);
  const [observaciones, setObservaciones] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);

  const loadList = useCallback(async (overrides = {}) => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetchAdminRecepcionPlanta({
        q: overrides.q !== undefined ? overrides.q : q,
        estado: overrides.estado !== undefined ? overrides.estado : estado,
        page: overrides.page !== undefined ? overrides.page : page,
        page_size: overrides.pageSize !== undefined ? overrides.pageSize : pageSize
      });
      setViajes(res.viajes || []);
      if (res.pagination) setPagination(res.pagination);
    } catch (err) {
      setError(err.response?.data?.error || 'Error al cargar viajes para recepción en planta.');
    } finally {
      setLoading(false);
    }
  }, [q, estado, page, pageSize]);

  useEffect(() => {
    if (!selectedTxId) loadList();
  }, [loadList, selectedTxId]);

  const openDetail = async (txId) => {
    try {
      setSelectedTxId(txId);
      setDetailLoading(true);
      setError(null);
      setFeedback(null);
      const res = await fetchAdminRecepcionPlantaDetalle(txId);
      setDetail(res.hoja_ruta || null);
      setDevolucionesForm(
        (res.devoluciones || []).map((d) => ({
          ...d,
          cantidad_recibida: String(d.cantidad_recibida ?? d.cantidad_informada ?? 0),
          fecha_vencimiento_recibida: d.fecha_vencimiento_recibida ? String(d.fecha_vencimiento_recibida).slice(0, 10) : '',
          observaciones: d.observaciones || ''
        }))
      );
      setRetornablesForm(
        (res.retornables || []).map((r) => ({
          ...r,
          cantidad_recibida: String(r.cantidad_recibida ?? r.cantidad_informada ?? 0)
        }))
      );
      setObservaciones(res.hoja_ruta?.observaciones || '');
    } catch (err) {
      setError(err.response?.data?.error || 'No se pudo cargar el detalle del viaje.');
      setSelectedTxId(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSave = async (cerrar = false) => {
    if (!selectedTxId) return;
    try {
      setSaving(true);
      setError(null);
      setFeedback(null);
      const res = await saveAdminRecepcionPlanta(selectedTxId, {
        devoluciones: devolucionesForm.map((d) => ({
          NovedadId: d.NovedadId,
          Id_etapa: d.Id_etapa,
          Id_cliente: d.Id_cliente,
          Productoid: d.Productoid,
          cantidad_informada: Number(d.cantidad_informada || 0),
          cantidad_recibida: Math.max(0, parseInt(d.cantidad_recibida || '0', 10) || 0),
          fecha_vencimiento_informada: d.fecha_vencimiento_informada || null,
          fecha_vencimiento_recibida: d.fecha_vencimiento_recibida || null,
          observaciones: d.observaciones || null
        })),
        retornables: retornablesForm.map((r) => ({
          id_remito_cajones_item: r.id_remito_cajones_item,
          cantidad_recibida: Math.max(0, parseInt(r.cantidad_recibida || '0', 10) || 0)
        })),
        observaciones,
        cerrar_hoja_ruta: cerrar
      });
      setConfirmCloseOpen(false);
      setFeedback(res.message || 'Guardado correctamente.');
      if (cerrar) {
        setSelectedTxId(null);
        setDetail(null);
        await loadList();
      } else {
        await openDetail(selectedTxId);
      }
    } catch (err) {
      setConfirmCloseOpen(false);
      setError(err.response?.data?.error || 'No se pudo guardar la recepción en planta.');
    } finally {
      setSaving(false);
    }
  };

  if (selectedTxId) {
    const isCerrada = detail?.estado_cierre === 'CERRADA';
    return (
      <div className="admin-section">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={() => {
              setSelectedTxId(null);
              setDetail(null);
              setFeedback(null);
            }}
          >
            <ArrowLeft size={16} />
            <span>Volver al listado</span>
          </button>

          {detail && (
            <span className={`admin-badge ${isCerrada ? 'admin-badge-gray' : 'admin-badge-amber'}`}>
              {isCerrada ? `CERRADA (${detail.usuario_cierre || ''})` : 'PENDIENTE DE CIERRE'}
            </span>
          )}
        </div>

        {error && <div className="admin-alert admin-alert-error">{error}</div>}
        {feedback && <div className="admin-alert admin-alert-success">{feedback}</div>}

        {detailLoading ? (
          <div className="admin-card" style={{ padding: 24, textAlign: 'center' }}>Cargando detalle del viaje...</div>
        ) : detail && (
          <>
            <div className="admin-card" style={{ padding: 16 }}>
              <h3 style={{ margin: '0 0 6px' }}>
                Hoja de Ruta {detail.Hoja_de_ruta} {detail.Viaje ? `· Viaje ${detail.Viaje}` : ''}
              </h3>
              <p className="admin-muted-text" style={{ margin: 0 }}>
                Chofer: <strong>{detail.Chofer}</strong> · Transporte: <strong>{detail.Transporte}</strong> · Fecha: {detail.Fecha ? String(detail.Fecha).slice(0, 10) : '—'}
              </p>
            </div>

            {/* Retornables devueltos */}
            <div className="admin-card">
              <div className="admin-card-header">
                <h3>Control de Retornables Devueltos (Cajones y Pallets)</h3>
              </div>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Cliente / Lugar</th>
                      <th>Retornable</th>
                      <th>Informado Chofer</th>
                      <th>Recibido en Planta</th>
                      <th>Diferencia</th>
                    </tr>
                  </thead>
                  <tbody>
                    {retornablesForm.length === 0 ? (
                      <tr><td colSpan={5} className="admin-empty-cell">No se informaron retornables devueltos.</td></tr>
                    ) : (
                      retornablesForm.map((r, idx) => {
                        const inf = Number(r.cantidad_informada || 0);
                        const rec = parseInt(r.cantidad_recibida || '0', 10) || 0;
                        const diff = rec - inf;
                        return (
                          <tr key={r.id_remito_cajones_item}>
                            <td data-label="Cliente / Lugar">
                              <div><strong>{r.Cliente || '—'}</strong></div>
                              <small className="admin-muted-text">{r.Lugar_de_Entrega || ''}</small>
                            </td>
                            <td data-label="Retornable">{r.Producto || `Producto #${r.Productoid}`}</td>
                            <td data-label="Informado Chofer"><strong>{inf}</strong></td>
                            <td data-label="Recibido en Planta" className="admin-cell-control">
                              <input
                                type="number"
                                min="0"
                                step="1"
                                disabled={isCerrada}
                                className="admin-input"
                                style={{ width: 96 }}
                                value={r.cantidad_recibida}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setRetornablesForm((prev) =>
                                    prev.map((item, i) => (i === idx ? { ...item, cantidad_recibida: val } : item))
                                  );
                                }}
                              />
                            </td>
                            <td data-label="Diferencia">
                              <span className={`admin-badge ${diff > 0 ? 'admin-badge-green' : diff < 0 ? 'admin-badge-red' : 'admin-badge-gray'}`}>
                                {diff > 0 ? `+${diff}` : diff}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Productos devueltos */}
            <div className="admin-card">
              <div className="admin-card-header">
                <h3>Control de Productos Devueltos</h3>
              </div>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Cliente</th>
                      <th>Producto</th>
                      <th>Motivo</th>
                      <th>Cant. Inf.</th>
                      <th>Cant. Recib.</th>
                      <th>Venc. Inf.</th>
                      <th>Venc. Recib.</th>
                      <th>Dif.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {devolucionesForm.length === 0 ? (
                      <tr><td colSpan={8} className="admin-empty-cell">No se informaron devoluciones de productos.</td></tr>
                    ) : (
                      devolucionesForm.map((d, idx) => {
                        const inf = Number(d.cantidad_informada || 0);
                        const rec = parseInt(d.cantidad_recibida || '0', 10) || 0;
                        const diff = rec - inf;
                        return (
                          <tr key={d.NovedadId}>
                            <td data-label="Cliente">{d.Cliente || '—'}</td>
                            <td data-label="Producto"><strong>{d.Producto || `#${d.Productoid}`}</strong></td>
                            <td data-label="Motivo">{d.Motivo || '—'}</td>
                            <td data-label="Cant. Inf."><strong>{inf}</strong></td>
                            <td data-label="Cant. Recib." className="admin-cell-control">
                              <input
                                type="number"
                                min="0"
                                step="1"
                                disabled={isCerrada}
                                className="admin-input"
                                style={{ width: 84 }}
                                value={d.cantidad_recibida}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setDevolucionesForm((prev) =>
                                    prev.map((item, i) => (i === idx ? { ...item, cantidad_recibida: val } : item))
                                  );
                                }}
                              />
                            </td>
                            <td data-label="Venc. Inf.">{d.fecha_vencimiento_informada || '—'}</td>
                            <td data-label="Venc. Recib." className="admin-cell-control">
                              <input
                                type="date"
                                disabled={isCerrada}
                                className="admin-input"
                                value={d.fecha_vencimiento_recibida}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setDevolucionesForm((prev) =>
                                    prev.map((item, i) => (i === idx ? { ...item, fecha_vencimiento_recibida: val } : item))
                                  );
                                }}
                              />
                            </td>
                            <td data-label="Dif.">
                              <span className={`admin-badge ${diff > 0 ? 'admin-badge-green' : diff < 0 ? 'admin-badge-red' : 'admin-badge-gray'}`}>
                                {diff > 0 ? `+${diff}` : diff}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="admin-card" style={{ padding: 16 }}>
              <div className="admin-field">
                <label htmlFor="rp-observaciones">Observaciones de recepción en planta</label>
                <textarea
                  id="rp-observaciones"
                  rows={3}
                  disabled={isCerrada}
                  className="admin-input"
                  style={{ height: 'auto', padding: '10px 12px' }}
                  placeholder="Anotaciones del sector cajones al recibir la descarga..."
                  value={observaciones}
                  onChange={(e) => setObservaciones(e.target.value)}
                />
              </div>

              {!isCerrada && (
                <div style={{ display: 'flex', gap: 12, marginTop: 14, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="admin-btn admin-btn-secondary"
                    disabled={saving}
                    onClick={() => handleSave(false)}
                  >
                    <Save size={16} />
                    <span>Guardar control</span>
                  </button>
                  <button
                    type="button"
                    className="admin-btn admin-btn-primary"
                    disabled={saving}
                    onClick={() => setConfirmCloseOpen(true)}
                  >
                    <Lock size={16} />
                    <span>Confirmar y Cerrar Hoja de Ruta</span>
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        <ConfirmModal
          isOpen={confirmCloseOpen}
          title="¿Cerrar definitivamente esta Hoja de Ruta?"
          message="Una vez cerrada en planta, el chofer ya no podrá verla en Inicio ni reabrir informes de sus clientes."
          confirmText="Cerrar Hoja de Ruta"
          cancelText="Cancelar"
          loading={saving}
          onConfirm={() => handleSave(true)}
          onCancel={() => !saving && setConfirmCloseOpen(false)}
        />
      </div>
    );
  }

  return (
    <div className="admin-section">
      <form
        className="admin-filter-bar"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          loadList({ page: 1 });
        }}
      >
        <div className="admin-input-icon-wrap" style={{ flex: '1 1 260px' }}>
          <Search size={16} />
          <input
            type="text"
            placeholder="Buscar por Hoja de Ruta, chofer, viaje o transporte..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="admin-input"
          />
        </div>
        <select
          className="admin-input"
          value={estado}
          onChange={(e) => {
            setEstado(e.target.value);
            setPage(1);
          }}
        >
          <option value="PENDIENTE">Pendientes de cierre</option>
          <option value="CERRADA">Cerradas en planta</option>
          <option value="TODAS">Todas</option>
        </select>
        <button type="submit" className="admin-btn admin-btn-primary">Filtrar</button>
      </form>

      {error && <div className="admin-alert admin-alert-error">{error}</div>}
      {feedback && <div className="admin-alert admin-alert-success">{feedback}</div>}

      <div className="admin-card">
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Hoja de Ruta</th>
                <th>Fecha</th>
                <th>Chofer / Transporte</th>
                <th>Clientes Cerrados</th>
                <th>Devol. Inf.</th>
                <th>Retorn. Dev.</th>
                <th>Estado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} className="admin-empty-cell">Cargando viajes...</td></tr>
              ) : viajes.length === 0 ? (
                <tr><td colSpan={8} className="admin-empty-cell">No hay hojas de ruta para mostrar.</td></tr>
              ) : (
                viajes.map((v) => {
                  const isCerrada = v.estado_cierre === 'CERRADA';
                  return (
                    <tr key={v.Transaccionid}>
                      <td data-label="Hoja de Ruta">
                        <strong>{v.Hoja_de_ruta}</strong>
                        {v.Viaje && <div className="admin-muted-text" style={{ fontSize: '0.75rem' }}>Viaje {v.Viaje}</div>}
                      </td>
                      <td data-label="Fecha">{v.Fecha ? String(v.Fecha).slice(0, 10) : '—'}</td>
                      <td data-label="Chofer / Transporte">
                        <div>{v.Chofer}</div>
                        <small className="admin-muted-text">{v.Transporte}</small>
                      </td>
                      <td data-label="Clientes Cerrados">{v.clientes_cerrados ?? 0} / {v.clientes_totales ?? 0}</td>
                      <td data-label="Devol. Inf.">{v.total_devoluciones ?? 0}</td>
                      <td data-label="Retorn. Dev.">{v.total_items_retornables ?? 0}</td>
                      <td data-label="Estado">
                        <span className={`admin-badge ${isCerrada ? 'admin-badge-gray' : 'admin-badge-amber'}`}>
                          {isCerrada ? 'Cerrada' : 'Pendiente'}
                        </span>
                      </td>
                      <td className="admin-cell-actions">
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-primary"
                          onClick={() => openDetail(v.Transaccionid)}
                        >
                          {isCerrada ? <CheckCircle2 size={14} /> : <PackageCheck size={14} />}
                          <span>{isCerrada ? 'Ver cierre' : 'Controlar'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <AdminPagination
          pagination={pagination}
          loading={loading}
          onPageChange={(nextPage) => setPage(nextPage)}
          onPageSizeChange={(nextSize) => {
            setPageSize(nextSize);
            setPage(1);
          }}
        />
      </div>
    </div>
  );
}
