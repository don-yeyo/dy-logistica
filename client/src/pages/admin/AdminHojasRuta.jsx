import React, { useState, useEffect, useCallback } from 'react';
import { fetchAdminHojasRuta, fetchAdminHojaRutaDetalle, resolveApiAssetUrl } from '../../services/api';
import AdminPagination from './AdminPagination';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { Search, Eye, X, Truck, RotateCcw, Package, FileSignature, MapPin } from 'lucide-react';

const DEFAULT_PAGE_SIZE = Number(import.meta.env.VITE_ADMIN_PAGE_SIZE || 15);

export default function AdminHojasRuta({ initialTransaccionId, onClearInitialTransaccion }) {
  const [hojasRuta, setHojasRuta] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [q, setQ] = useState('');
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');
  const [filtro, setFiltro] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [pagination, setPagination] = useState({ page: 1, page_size: DEFAULT_PAGE_SIZE, total: 0, total_pages: 1 });

  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState('novedades');
  const [lightboxUrl, setLightboxUrl] = useState(null);
  useBodyScrollLock(Boolean(detail || detailLoading || lightboxUrl));

  const loadList = useCallback(async (overrides = {}) => {
    try {
      setLoading(true);
      setError(null);
      const nextPage = overrides.page !== undefined ? overrides.page : page;
      const nextSize = overrides.pageSize !== undefined ? overrides.pageSize : pageSize;
      const res = await fetchAdminHojasRuta({
        q: overrides.q !== undefined ? overrides.q : q,
        fecha_desde: overrides.fecha_desde !== undefined ? overrides.fecha_desde : fechaDesde,
        fecha_hasta: overrides.fecha_hasta !== undefined ? overrides.fecha_hasta : fechaHasta,
        filtro: overrides.filtro !== undefined ? overrides.filtro : filtro,
        page: nextPage,
        page_size: nextSize
      });
      setHojasRuta(res.hojas_ruta || []);
      if (res.pagination) setPagination(res.pagination);
    } catch (err) {
      setError(err.response?.data?.error || 'Error al cargar hojas de ruta.');
    } finally {
      setLoading(false);
    }
  }, [q, fechaDesde, fechaHasta, filtro, page, pageSize]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const openDetail = useCallback(async (transaccionId) => {
    try {
      setDetailLoading(true);
      setDetailTab('novedades');
      const res = await fetchAdminHojaRutaDetalle(transaccionId);
      setDetail(res);
    } catch (err) {
      setError(err.response?.data?.error || 'No se pudo cargar el detalle de la hoja de ruta.');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialTransaccionId) {
      openDetail(initialTransaccionId);
      if (onClearInitialTransaccion) onClearInitialTransaccion();
    }
  }, [initialTransaccionId, openDetail, onClearInitialTransaccion]);

  const handleSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    loadList({ page: 1 });
  };

  const handleReset = () => {
    setQ('');
    setFechaDesde('');
    setFechaHasta('');
    setFiltro('');
    setPage(1);
    loadList({ q: '', fecha_desde: '', fecha_hasta: '', filtro: '', page: 1 });
  };

  return (
    <div className="admin-section">
      <form className="admin-filter-bar" onSubmit={handleSubmit}>
        <div className="admin-input-icon-wrap" style={{ flex: '1 1 240px' }}>
          <Search size={16} />
          <input
            type="text"
            placeholder="Buscar por Hoja de Ruta, viaje, chofer o patente..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="admin-input"
          />
        </div>
        <input type="date" value={fechaDesde} onChange={(e) => setFechaDesde(e.target.value)} className="admin-input" />
        <input type="date" value={fechaHasta} onChange={(e) => setFechaHasta(e.target.value)} className="admin-input" />
        <select value={filtro} onChange={(e) => setFiltro(e.target.value)} className="admin-input">
          <option value="">Todas</option>
          <option value="con_novedades">Con novedades</option>
          <option value="con_firmas">Con firmas</option>
        </select>
        <button type="submit" className="admin-btn admin-btn-primary">Filtrar</button>
        <button type="button" className="admin-btn admin-btn-ghost" onClick={handleReset}>Limpiar</button>
      </form>

      {error && <div className="admin-alert admin-alert-error">{error}</div>}

      <div className="admin-card">
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Hoja de Ruta</th>
                <th>Fecha</th>
                <th>Viaje</th>
                <th>Chofer / Transporte</th>
                <th>Vehículo</th>
                <th>Paradas</th>
                <th>Novedades</th>
                <th>Firmas</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={9} className="admin-empty-cell">Cargando hojas de ruta...</td></tr>
              ) : hojasRuta.length === 0 ? (
                <tr><td colSpan={9} className="admin-empty-cell">No se encontraron hojas de ruta con esos filtros.</td></tr>
              ) : (
                hojasRuta.map((hr) => (
                  <tr key={hr.Transaccionid}>
                    <td data-label="Hoja de Ruta">
                      <div>
                        <strong>{hr.Hoja_de_ruta}</strong>
                        <div className="admin-muted-text" style={{ fontSize: '0.75rem' }}>Tx #{hr.Transaccionid}</div>
                      </div>
                    </td>
                    <td data-label="Fecha">{hr.Fecha ? String(hr.Fecha).slice(0, 10) : '—'}</td>
                    <td data-label="Viaje">{hr.Viaje || '—'}</td>
                    <td data-label="Chofer / Transporte">
                      <div>
                        <div>{hr.Chofer || 'Sin asignar'}</div>
                        <small className="admin-muted-text">{hr.Transporte || ''}</small>
                      </div>
                    </td>
                    <td data-label="Vehículo">{[hr.Patente_camion, hr.Patente_acoplado].filter(Boolean).join(' / ') || '—'}</td>
                    <td data-label="Paradas">{hr.total_paradas}</td>
                    <td data-label="Novedades">
                      <span className={`admin-badge ${Number(hr.total_novedades || 0) > 0 ? 'admin-badge-amber' : 'admin-badge-gray'}`}>
                        {hr.total_novedades ?? 0}
                      </span>
                    </td>
                    <td data-label="Firmas">
                      <span className={`admin-badge ${Number(hr.total_firmas || 0) > 0 ? 'admin-badge-green' : 'admin-badge-gray'}`}>
                        {hr.total_firmas ?? 0}
                      </span>
                    </td>
                    <td className="admin-cell-actions">
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-secondary"
                        onClick={() => openDetail(hr.Transaccionid)}
                      >
                        <Eye size={15} />
                        <span>Detalle</span>
                      </button>
                    </td>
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

      {(detail || detailLoading) && (
        <div className="admin-modal-backdrop">
          <div className="admin-modal admin-modal-xl">
            <div className="admin-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Truck size={20} style={{ color: 'var(--dy-blue)' }} />
                <div>
                  <h3 style={{ margin: 0 }}>
                    {detail?.hoja_ruta ? `Hoja de Ruta ${detail.hoja_ruta.Hoja_de_ruta}` : 'Cargando detalle...'}
                  </h3>
                  {detail?.hoja_ruta && (
                    <small className="admin-muted-text">
                      Chofer: {detail.hoja_ruta.Chofer || 'Sin asignar'} • Viaje: {detail.hoja_ruta.Viaje || '—'} • Fecha:{' '}
                      {detail.hoja_ruta.Fecha ? String(detail.hoja_ruta.Fecha).slice(0, 10) : '—'}
                    </small>
                  )}
                </div>
              </div>
              <button type="button" className="admin-icon-btn" onClick={() => setDetail(null)}>
                <X size={20} />
              </button>
            </div>

            {detailLoading ? (
              <div className="admin-modal-body" style={{ padding: '40px', textAlign: 'center' }}>
                Cargando seguimiento V2.0...
              </div>
            ) : (
              <>
                <div className="admin-tabs">
                  <button type="button" className={`admin-tab ${detailTab === 'novedades' ? 'active' : ''}`} onClick={() => setDetailTab('novedades')}>
                    <RotateCcw size={16} />
                    <span>Novedades ({detail?.novedades?.length || 0})</span>
                  </button>
                  <button type="button" className={`admin-tab ${detailTab === 'retornables' ? 'active' : ''}`} onClick={() => setDetailTab('retornables')}>
                    <Package size={16} />
                    <span>Retornables ({detail?.retornables?.length || 0})</span>
                  </button>
                  <button type="button" className={`admin-tab ${detailTab === 'firmas' ? 'active' : ''}`} onClick={() => setDetailTab('firmas')}>
                    <FileSignature size={16} />
                    <span>Firmas ({detail?.firmas?.length || 0})</span>
                  </button>
                </div>

                <div className="admin-modal-body">
                  {detailTab === 'novedades' && (
                    <div className="admin-table-wrap">
                      <table className="admin-table">
                        <thead>
                          <tr>
                            <th>Lugar / Cliente</th>
                            <th>Producto</th>
                            <th>Cant.</th>
                            <th>Motivo</th>
                            <th>Tipo</th>
                            <th>Remito</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(detail?.novedades || []).length === 0 ? (
                            <tr><td colSpan={6} className="admin-empty-cell">No hay novedades registradas.</td></tr>
                          ) : (
                            detail.novedades.map((n) => (
                              <tr key={n.NovedadId}>
                                <td data-label="Lugar / Cliente">
                                  <div>
                                    <div>{n.Cliente || '—'}</div>
                                    <small className="admin-muted-text">{n.Lugar_de_Entrega || ''}</small>
                                  </div>
                                </td>
                                <td data-label="Producto">{n.Producto || '—'}</td>
                                <td data-label="Cant."><strong>{n.Cantidad}</strong></td>
                                <td data-label="Motivo">{n.Motivo || '—'}</td>
                                <td data-label="Tipo"><span className="admin-badge admin-badge-blue">{n.Tipo || '—'}</span></td>
                                <td data-label="Remito">{n.Numeroremito || '—'}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {detailTab === 'retornables' && (
                    <div className="admin-table-wrap">
                      <table className="admin-table">
                        <thead>
                          <tr>
                            <th>Lugar / Cliente</th>
                            <th>Caj. Ent.</th>
                            <th>Caj. Dev.</th>
                            <th>Dif. Caj.</th>
                            <th>Pal. Ent.</th>
                            <th>Pal. Dev.</th>
                            <th>Dif. Pal.</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(detail?.retornables || []).length === 0 ? (
                            <tr><td colSpan={7} className="admin-empty-cell">No hay retornables registrados.</td></tr>
                          ) : (
                            detail.retornables.map((c, idx) => (
                              <tr key={`${c.Id_etapa || idx}-${c.Cliente || idx}`}>
                                <td data-label="Lugar / Cliente">
                                  <div>
                                    <div>{c.Cliente || '—'}</div>
                                    <small className="admin-muted-text">{c.Lugar_de_Entrega || ''}</small>
                                  </div>
                                </td>
                                <td data-label="Caj. Ent.">{c.cajones_entregados}</td>
                                <td data-label="Caj. Dev.">{c.cajones_devueltos}</td>
                                <td data-label="Dif. Caj.">
                                  <span className={`admin-badge ${c.diferencia_cajones > 0 ? 'admin-badge-green' : c.diferencia_cajones < 0 ? 'admin-badge-red' : 'admin-badge-gray'}`}>
                                    {c.diferencia_cajones > 0 ? `+${c.diferencia_cajones}` : c.diferencia_cajones}
                                  </span>
                                </td>
                                <td data-label="Pal. Ent.">{c.pallets_entregados}</td>
                                <td data-label="Pal. Dev.">{c.pallets_devueltos}</td>
                                <td data-label="Dif. Pal.">
                                  <span className={`admin-badge ${c.diferencia_pallets > 0 ? 'admin-badge-green' : c.diferencia_pallets < 0 ? 'admin-badge-red' : 'admin-badge-gray'}`}>
                                    {c.diferencia_pallets > 0 ? `+${c.diferencia_pallets}` : c.diferencia_pallets}
                                  </span>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {detailTab === 'firmas' && (
                    <div className="admin-table-wrap">
                      <table className="admin-table">
                        <thead>
                          <tr>
                            <th>Foto</th>
                            <th>Lugar / Cliente</th>
                            <th>Remito</th>
                            <th>Firmante</th>
                            <th>GPS</th>
                            <th>Fecha / Hora</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(detail?.firmas || []).length === 0 ? (
                            <tr><td colSpan={6} className="admin-empty-cell">No hay remitos firmados registrados.</td></tr>
                          ) : (
                            detail.firmas.map((f) => (
                              <tr key={f.Id_remito_firmado}>
                                <td data-label="Foto">
                                  <img
                                    src={resolveApiAssetUrl(f.imagen_preview_url)}
                                    alt={`Firma ${f.Nro_remito || f.Id_remito_firmado}`}
                                    style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8, cursor: 'pointer' }}
                                    onClick={() => setLightboxUrl(resolveApiAssetUrl(f.imagen_preview_url))}
                                  />
                                </td>
                                <td data-label="Lugar / Cliente">
                                  <div>
                                    <div>{f.Cliente || '—'}</div>
                                    <small className="admin-muted-text">{f.Lugar_de_Entrega || ''}</small>
                                  </div>
                                </td>
                                <td data-label="Remito">{f.Nro_remito || (f.Id_transaccion_remito ? `ID ${f.Id_transaccion_remito}` : '—')}</td>
                                <td data-label="Firmante">
                                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                    {f.Firmado_cliente && <span className="admin-badge admin-badge-green">Cliente</span>}
                                    {f.Firmado_distribuidor && <span className="admin-badge admin-badge-blue">Distribuidor</span>}
                                  </div>
                                </td>
                                <td data-label="GPS">
                                  {f.Latitud !== null && f.Longitud !== null ? (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.78rem' }}>
                                      <MapPin size={13} />
                                      {Number(f.Latitud).toFixed(4)}, {Number(f.Longitud).toFixed(4)}
                                    </span>
                                  ) : '—'}
                                </td>
                                <td data-label="Fecha / Hora">{f.Fecha_hora ? new Date(f.Fecha_hora).toLocaleString('es-AR') : '—'}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {lightboxUrl && (
        <div className="admin-modal-backdrop">
          <div className="admin-modal" style={{ maxWidth: 820, padding: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
              <button type="button" className="admin-icon-btn" onClick={() => setLightboxUrl(null)}>
                <X size={20} />
              </button>
            </div>
            <img src={lightboxUrl} alt="Remito firmado" style={{ width: '100%', maxHeight: '75vh', objectFit: 'contain', borderRadius: 8 }} />
          </div>
        </div>
      )}
    </div>
  );
}
