import React, { useState, useEffect, useCallback } from 'react';
import { fetchAdminDashboard } from '../../services/api';
import {
  Truck,
  RotateCcw,
  Package,
  Users,
  ArrowRight,
  FileSignature,
  ShieldAlert,
  Layers
} from 'lucide-react';

export default function AdminDashboard({ user, onOpenHojaRuta, onNavigateTab }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const loadDashboard = useCallback(async () => {
    try {
      setError(null);
      const res = await fetchAdminDashboard();
      setData(res);
    } catch (err) {
      setError(err.response?.data?.error || 'No se pudieron cargar las métricas del dashboard.');
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const kpis = data?.kpis || {};
  const ultimasHr = data?.ultimas_hojas_ruta || [];
  const ultimosAudit = data?.ultimos_eventos_auditoria || [];

  return (
    <div className="admin-section">
      {error && <div className="admin-alert admin-alert-error">{error}</div>}

      <div className="admin-kpi-grid">
        <div className="admin-kpi-card" onClick={() => onNavigateTab('hojas_ruta')} role="button" tabIndex={0}>
          <div className="admin-kpi-icon kpi-blue">
            <Truck size={22} />
          </div>
          <div className="admin-kpi-body">
            <span className="admin-kpi-label">Hojas de Ruta Activas</span>
            <strong className="admin-kpi-value">{kpis.total_hojas_ruta_activas ?? '—'}</strong>
            <span className="admin-kpi-foot">Fuente: HOJAS_DE_RUTA_A_ENTREGAR</span>
          </div>
        </div>

        <div className="admin-kpi-card" onClick={() => onNavigateTab('devoluciones')} role="button" tabIndex={0}>
          <div className="admin-kpi-icon kpi-red">
            <RotateCcw size={22} />
          </div>
          <div className="admin-kpi-body">
            <span className="admin-kpi-label">Novedades Registradas</span>
            <strong className="admin-kpi-value">{kpis.total_novedades ?? 0}</strong>
            <span className="admin-kpi-foot">
              Ent: {kpis.novedades_entrega ?? 0} • Dev: {kpis.novedades_devolucion ?? 0} • {Number(kpis.total_unidades_novedades || 0).toLocaleString('es-AR')} un.
            </span>
          </div>
        </div>

        <div className="admin-kpi-card" onClick={() => onNavigateTab('cajones')} role="button" tabIndex={0}>
          <div className="admin-kpi-icon kpi-indigo">
            <Package size={22} />
          </div>
          <div className="admin-kpi-body">
            <span className="admin-kpi-label">Balance de Cajones</span>
            <strong
              className="admin-kpi-value"
              style={{
                color: Number(kpis.cajones_diferencia || 0) > 0
                  ? '#15803d'
                  : Number(kpis.cajones_diferencia || 0) < 0
                    ? '#dc2626'
                    : undefined
              }}
            >
              {Number(kpis.cajones_diferencia || 0) > 0 ? `+${kpis.cajones_diferencia}` : (kpis.cajones_diferencia ?? 0)}
            </strong>
            <span className="admin-kpi-foot">
              Ent: {kpis.cajones_entregados ?? 0} | Dev: {kpis.cajones_devueltos ?? 0}
            </span>
          </div>
        </div>

        <div className="admin-kpi-card" onClick={() => onNavigateTab('cajones')} role="button" tabIndex={0}>
          <div className="admin-kpi-icon kpi-amber">
            <Layers size={22} />
          </div>
          <div className="admin-kpi-body">
            <span className="admin-kpi-label">Balance de Pallets</span>
            <strong
              className="admin-kpi-value"
              style={{
                color: Number(kpis.pallets_diferencia || 0) > 0
                  ? '#15803d'
                  : Number(kpis.pallets_diferencia || 0) < 0
                    ? '#dc2626'
                    : undefined
              }}
            >
              {Number(kpis.pallets_diferencia || 0) > 0 ? `+${kpis.pallets_diferencia}` : (kpis.pallets_diferencia ?? 0)}
            </strong>
            <span className="admin-kpi-foot">
              Ent: {kpis.pallets_entregados ?? 0} | Dev: {kpis.pallets_devueltos ?? 0}
            </span>
          </div>
        </div>

        <div className="admin-kpi-card" onClick={() => onNavigateTab('hojas_ruta')} role="button" tabIndex={0}>
          <div className="admin-kpi-icon kpi-green">
            <FileSignature size={22} />
          </div>
          <div className="admin-kpi-body">
            <span className="admin-kpi-label">Remitos Firmados (Fotos)</span>
            <strong className="admin-kpi-value">{kpis.total_firmas ?? 0}</strong>
            <span className="admin-kpi-foot">Respaldados en SharePoint con GPS</span>
          </div>
        </div>

        <div className="admin-kpi-card" onClick={() => onNavigateTab('usuarios')} role="button" tabIndex={0}>
          <div className="admin-kpi-icon kpi-slate">
            <Users size={22} />
          </div>
          <div className="admin-kpi-body">
            <span className="admin-kpi-label">Usuarios Activos</span>
            <strong className="admin-kpi-value">
              {(kpis.usuarios_por_rol?.sysadmin || 0) +
                (kpis.usuarios_por_rol?.logistica || 0) +
                (kpis.usuarios_por_rol?.chofer || 0)}
            </strong>
            <span className="admin-kpi-foot">
              {kpis.usuarios_por_rol?.chofer || 0} choferes • {kpis.usuarios_por_rol?.logistica || 0} logística • {kpis.usuarios_por_rol?.sysadmin || 0} sysadmin
            </span>
          </div>
        </div>
      </div>

      <div className="admin-card">
        <div className="admin-card-header">
          <h3>Últimas Hojas de Ruta a Entregar</h3>
          <button
            type="button"
            className="admin-link-btn"
            onClick={() => onNavigateTab('hojas_ruta')}
          >
            Ver todas <ArrowRight size={15} />
          </button>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Hoja de Ruta</th>
                <th>Fecha</th>
                <th>Viaje</th>
                <th>Chofer / Transporte</th>
                <th>Paradas</th>
                <th>Novedades</th>
                <th>Firmas</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {ultimasHr.length === 0 ? (
                <tr>
                  <td colSpan={8} className="admin-empty-cell">
                    No hay hojas de ruta activas en este momento.
                  </td>
                </tr>
              ) : (
                ultimasHr.map((hr) => (
                  <tr key={hr.Transaccionid}>
                    <td data-label="Hoja de Ruta"><strong>{hr.Hoja_de_ruta}</strong></td>
                    <td data-label="Fecha">{hr.Fecha ? String(hr.Fecha).slice(0, 10) : '—'}</td>
                    <td data-label="Viaje">{hr.Viaje || '—'}</td>
                    <td data-label="Chofer / Transporte">
                      <div>
                        <div>{hr.Chofer || 'Sin asignar'}</div>
                        <small className="admin-muted-text">{hr.Transporte || ''}</small>
                      </div>
                    </td>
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
                        onClick={() => onOpenHojaRuta(hr.Transaccionid)}
                      >
                        Seguimiento
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {user?.rol === 'sysadmin' && (
        <div className="admin-card">
          <div className="admin-card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ShieldAlert size={18} style={{ color: 'var(--dy-red)' }} />
              <h3>Actividad Reciente de Auditoría (Triggers DB)</h3>
            </div>
            <button
              type="button"
              className="admin-link-btn"
              onClick={() => onNavigateTab('auditoria')}
            >
              Ver bitácora completa <ArrowRight size={15} />
            </button>
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Fecha/Hora</th>
                  <th>Tabla</th>
                  <th>Operación</th>
                  <th>PK</th>
                  <th>Usuario App</th>
                  <th>Rol</th>
                </tr>
              </thead>
              <tbody>
                {ultimosAudit.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="admin-empty-cell">
                      Aún no se registran eventos en la tabla AUDITORIA.
                    </td>
                  </tr>
                ) : (
                  ultimosAudit.map((ev) => (
                    <tr key={ev.id_auditoria}>
                      <td data-label="ID">#{ev.id_auditoria}</td>
                      <td data-label="Fecha/Hora">{ev.fecha_hora ? new Date(ev.fecha_hora).toLocaleString('es-AR') : '—'}</td>
                      <td data-label="Tabla"><code>{ev.tabla_nombre}</code></td>
                      <td data-label="Operación">
                        <span className={`admin-badge op-${String(ev.operacion || '').toLowerCase()}`}>
                          {ev.operacion}
                        </span>
                      </td>
                      <td data-label="PK"><code>{ev.registro_pk}</code></td>
                      <td data-label="Usuario App">{ev.usuario_app || ev.usuario_db || '—'}</td>
                      <td data-label="Rol">{ev.usuario_rol || '—'}</td>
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
