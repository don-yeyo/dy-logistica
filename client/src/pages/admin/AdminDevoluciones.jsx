import React, { useState, useEffect, useCallback } from 'react';
import {
  fetchAdminNovedades,
  fetchAdminMotivosNovedades,
  updateAdminMotivoNovedad
} from '../../services/api';
import AdminPagination from './AdminPagination';
import { Search, RotateCcw, Tags } from 'lucide-react';

const DEFAULT_PAGE_SIZE = Number(import.meta.env.VITE_ADMIN_PAGE_SIZE || 15);
const TIPO_OPTIONS = ['ENTREGA', 'DEVOLUCION', 'ENTREGA o DEVOLUCION', 'NO APLICA'];

export default function AdminDevoluciones() {
  const [tab, setTab] = useState('novedades');
  const [q, setQ] = useState('');
  const [tipo, setTipo] = useState('');
  const [novedades, setNovedades] = useState([]);
  const [motivos, setMotivos] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [pagination, setPagination] = useState({ page: 1, page_size: DEFAULT_PAGE_SIZE, total: 0, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [savingCodigo, setSavingCodigo] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [error, setError] = useState(null);

  const loadNovedades = useCallback(async (overrides = {}) => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetchAdminNovedades({
        q: overrides.q !== undefined ? overrides.q : q,
        tipo: overrides.tipo !== undefined ? overrides.tipo : tipo,
        page: overrides.page !== undefined ? overrides.page : page,
        page_size: overrides.pageSize !== undefined ? overrides.pageSize : pageSize
      });
      setNovedades(res.novedades || []);
      if (res.pagination) setPagination(res.pagination);
    } catch (err) {
      setError(err.response?.data?.error || 'Error al cargar novedades.');
    } finally {
      setLoading(false);
    }
  }, [q, tipo, page, pageSize]);

  const loadMotivos = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetchAdminMotivosNovedades();
      setMotivos(res.motivos || []);
    } catch (err) {
      setError(err.response?.data?.error || 'Error al cargar clasificación de motivos.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'novedades') {
      loadNovedades();
    } else {
      loadMotivos();
    }
  }, [tab, loadNovedades, loadMotivos]);

  const handleMotivoChange = async (codigo, nextTipo) => {
    try {
      setSavingCodigo(codigo);
      setFeedback(null);
      setError(null);
      await updateAdminMotivoNovedad(codigo, { tipo_novedad: nextTipo });
      setMotivos((prev) =>
        prev.map((m) => (Number(m.codigo) === Number(codigo) ? { ...m, tipo_novedad: nextTipo } : m))
      );
      setFeedback(`Motivo #${codigo} actualizado a "${nextTipo}".`);
    } catch (err) {
      setError(err.response?.data?.error || 'No se pudo actualizar el motivo.');
    } finally {
      setSavingCodigo(null);
    }
  };

  return (
    <div className="admin-section">
      <div className="admin-tabs">
        <button type="button" className={`admin-tab ${tab === 'novedades' ? 'active' : ''}`} onClick={() => setTab('novedades')}>
          <RotateCcw size={16} />
          <span>Novedades Registradas ({pagination.total ?? novedades.length})</span>
        </button>
        <button type="button" className={`admin-tab ${tab === 'motivos' ? 'active' : ''}`} onClick={() => setTab('motivos')}>
          <Tags size={16} />
          <span>Clasificación de Motivos ({motivos.length})</span>
        </button>
      </div>

      {error && <div className="admin-alert admin-alert-error">{error}</div>}
      {feedback && <div className="admin-alert admin-alert-success">{feedback}</div>}

      {tab === 'novedades' ? (
        <>
          <form
            className="admin-filter-bar"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              loadNovedades({ page: 1 });
            }}
          >
            <div className="admin-input-icon-wrap" style={{ flex: '1 1 260px' }}>
              <Search size={16} />
              <input
                type="text"
                placeholder="Buscar por Hoja de Ruta, cliente, remito o producto..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="admin-input"
              />
            </div>
            <select value={tipo} onChange={(e) => { setTipo(e.target.value); setPage(1); }} className="admin-input">
              <option value="">Todos los tipos</option>
              <option value="ENTREGA">Entrega</option>
              <option value="DEVOLUCION">Devolución</option>
              <option value="ENTREGA_ACTUAL">Entrega actual</option>
              <option value="DEVOLUCION_ANTERIOR">Devolución anterior</option>
            </select>
            <button type="submit" className="admin-btn admin-btn-primary">Buscar</button>
            {(q || tipo) && (
              <button
                type="button"
                className="admin-btn admin-btn-ghost"
                onClick={() => {
                  setQ('');
                  setTipo('');
                  setPage(1);
                  loadNovedades({ q: '', tipo: '', page: 1 });
                }}
              >
                Limpiar
              </button>
            )}
          </form>

          <div className="admin-card">
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Hoja de Ruta</th>
                    <th>Lugar / Cliente</th>
                    <th>Producto</th>
                    <th>Cant.</th>
                    <th>Motivo</th>
                    <th>Tipo</th>
                    <th>Remito</th>
                    <th>Chofer</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr><td colSpan={9} className="admin-empty-cell">Cargando novedades...</td></tr>
                  ) : novedades.length === 0 ? (
                    <tr><td colSpan={9} className="admin-empty-cell">No hay novedades registradas.</td></tr>
                  ) : (
                    novedades.map((n) => (
                      <tr key={n.NovedadId}>
                        <td data-label="ID">#{n.NovedadId}</td>
                        <td data-label="Hoja de Ruta"><strong>{n.Hoja_de_ruta || `Tx #${n.Transaccionid}`}</strong></td>
                        <td data-label="Lugar / Cliente">
                          <div>
                            <div>{n.Cliente || '—'}</div>
                            <small className="admin-muted-text">{n.Lugar_de_Entrega || ''}</small>
                          </div>
                        </td>
                        <td data-label="Producto">{n.Producto || '—'}</td>
                        <td data-label="Cant."><strong>{n.Cantidad}</strong></td>
                        <td data-label="Motivo">{n.Motivo || `Código ${n.codigo_motivo_dif}`}</td>
                        <td data-label="Tipo"><span className="admin-badge admin-badge-blue">{n.Tipo || '—'}</span></td>
                        <td data-label="Remito">{n.Numeroremito || '—'}</td>
                        <td data-label="Chofer"><small>{n.usuario_email || '—'}</small></td>
                      </tr>
                    ))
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
        </>
      ) : (
        <div className="admin-card">
          <div className="admin-card-header">
            <h3>Clasificación editable de Motivos (v2_MOTIVOS_NOVEDADES)</h3>
            <span className="admin-muted-text" style={{ fontSize: '0.82rem' }}>
              Si el ERP completa MOTIVO_DIFERENCIA.TipoNovedad, tendrá prioridad. Los motivos marcados como &quot;NO APLICA&quot; no se muestran en la app de choferes.
            </span>
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Descripción</th>
                  <th>Tipo ERP</th>
                  <th>Tipo V2.0 (Editable)</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={4} className="admin-empty-cell">Cargando motivos...</td></tr>
                ) : motivos.length === 0 ? (
                  <tr><td colSpan={4} className="admin-empty-cell">Sin motivos configurados.</td></tr>
                ) : (
                  motivos.map((m) => (
                    <tr key={m.codigo}>
                      <td data-label="Código"><code>{m.codigo}</code></td>
                      <td data-label="Descripción"><strong>{m.descripcion}</strong></td>
                      <td data-label="Tipo ERP">{m.tipo_novedad_erp || <span className="admin-muted-text">NULL</span>}</td>
                      <td data-label="Tipo V2.0 (Editable)" className="admin-cell-control">
                        <select
                          className="admin-input"
                          value={m.tipo_novedad}
                          disabled={savingCodigo === m.codigo}
                          aria-label={`Tipo de motivo ${m.descripcion}`}
                          onChange={(e) => handleMotivoChange(m.codigo, e.target.value)}
                        >
                          {TIPO_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
