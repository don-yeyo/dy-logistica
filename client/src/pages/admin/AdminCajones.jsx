import React, { useState, useEffect, useCallback } from 'react';
import { fetchAdminRetornables } from '../../services/api';
import AdminPagination from './AdminPagination';
import { Search } from 'lucide-react';

const DEFAULT_PAGE_SIZE = Number(import.meta.env.VITE_ADMIN_PAGE_SIZE || 15);

export default function AdminCajones() {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [soloDiferencia, setSoloDiferencia] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [pagination, setPagination] = useState({ page: 1, page_size: DEFAULT_PAGE_SIZE, total: 0, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadData = useCallback(async (overrides = {}) => {
    try {
      setLoading(true);
      setError(null);
      const searchVal = overrides.q !== undefined ? overrides.q : q;
      const diffVal = overrides.soloDiferencia !== undefined ? overrides.soloDiferencia : soloDiferencia;
      const nextPage = overrides.page !== undefined ? overrides.page : page;
      const nextSize = overrides.pageSize !== undefined ? overrides.pageSize : pageSize;
      const res = await fetchAdminRetornables({
        q: searchVal,
        solo_con_diferencia: diffVal ? 'true' : 'false',
        page: nextPage,
        page_size: nextSize
      });
      setRows(res.retornables || res.cajones || []);
      if (res.pagination) setPagination(res.pagination);
    } catch (err) {
      setError(err.response?.data?.error || 'Error al cargar control de retornables.');
    } finally {
      setLoading(false);
    }
  }, [q, soloDiferencia, page, pageSize]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  return (
    <div className="admin-section">
      <form
        className="admin-filter-bar"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          loadData({ page: 1 });
        }}
      >
        <div className="admin-input-icon-wrap" style={{ flex: '1 1 260px' }}>
          <Search size={16} />
          <input
            type="text"
            placeholder="Buscar por Hoja de Ruta, cliente o dirección..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="admin-input"
          />
        </div>

        <label className="admin-checkbox-label">
          <input
            type="checkbox"
            checked={soloDiferencia}
            onChange={(e) => {
              const next = e.target.checked;
              setSoloDiferencia(next);
              setPage(1);
              loadData({ soloDiferencia: next, page: 1 });
            }}
          />
          <span>Solo con diferencia</span>
        </label>

        <button type="submit" className="admin-btn admin-btn-primary">Filtrar</button>
        {q && (
          <button
            type="button"
            className="admin-btn admin-btn-ghost"
            onClick={() => {
              setQ('');
              setPage(1);
              loadData({ q: '', page: 1 });
            }}
          >
            Limpiar
          </button>
        )}
      </form>

      {error && <div className="admin-alert admin-alert-error">{error}</div>}

      <div className="admin-card">
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Hoja de Ruta</th>
                <th>Fecha</th>
                <th>Cliente / Lugar de Entrega</th>
                <th>Caj. Ent.</th>
                <th>Caj. Dev.</th>
                <th>Dif. Caj.</th>
                <th>Pal. Ent.</th>
                <th>Pal. Dev.</th>
                <th>Dif. Pal.</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={9} className="admin-empty-cell">Cargando balance de retornables...</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={9} className="admin-empty-cell">No hay movimientos de retornables registrados.</td></tr>
              ) : (
                rows.map((r, idx) => {
                  const dc = Number(r.diferencia_cajones ?? r.diferencia ?? 0);
                  const dp = Number(r.diferencia_pallets ?? 0);
                  return (
                    <tr key={`${r.Transaccionid}-${r.Id_etapa}-${idx}`}>
                      <td data-label="Hoja de Ruta"><strong>{r.Hoja_de_ruta || `Tx #${r.Transaccionid}`}</strong></td>
                      <td data-label="Fecha">{r.Fecha ? String(r.Fecha).slice(0, 10) : '—'}</td>
                      <td data-label="Cliente / Lugar">
                        <div>
                          <div>{r.Cliente || '—'}</div>
                          <small className="admin-muted-text">{r.Lugar_de_Entrega || ''}</small>
                        </div>
                      </td>
                      <td data-label="Caj. Ent.">{r.cajones_entregados ?? 0}</td>
                      <td data-label="Caj. Dev.">{r.cajones_devueltos ?? 0}</td>
                      <td data-label="Dif. Caj.">
                        <span className={`admin-badge ${dc > 0 ? 'admin-badge-green' : dc < 0 ? 'admin-badge-red' : 'admin-badge-gray'}`}>
                          {dc > 0 ? `+${dc}` : dc}
                        </span>
                      </td>
                      <td data-label="Pal. Ent.">{r.pallets_entregados ?? 0}</td>
                      <td data-label="Pal. Dev.">{r.pallets_devueltos ?? 0}</td>
                      <td data-label="Dif. Pal.">
                        <span className={`admin-badge ${dp > 0 ? 'admin-badge-green' : dp < 0 ? 'admin-badge-red' : 'admin-badge-gray'}`}>
                          {dp > 0 ? `+${dp}` : dp}
                        </span>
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
