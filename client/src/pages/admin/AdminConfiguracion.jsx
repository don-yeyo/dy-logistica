import React, { useState, useEffect, useCallback } from 'react';
import {
  fetchAdminConfiguracion,
  updateAdminConfiguracion,
  fetchAdminOrganizaciones,
  updateAdminOrganizacionEmail
} from '../../services/api';
import { Save, Search, Mail } from 'lucide-react';

export default function AdminConfiguracion() {
  const [bccValue, setBccValue] = useState('');
  const [loadingCfg, setLoadingCfg] = useState(true);
  const [savingBcc, setSavingBcc] = useState(false);

  const [orgQuery, setOrgQuery] = useState('');
  const [orgs, setOrgs] = useState([]);
  const [emailDrafts, setEmailDrafts] = useState({});
  const [loadingOrgs, setLoadingOrgs] = useState(false);
  const [savingOrgId, setSavingOrgId] = useState(null);

  const [feedback, setFeedback] = useState(null);
  const [error, setError] = useState(null);

  const loadConfig = useCallback(async () => {
    try {
      setLoadingCfg(true);
      const res = await fetchAdminConfiguracion();
      const row = (res.configuracion || []).find((c) => c.clave === 'INFORME_EMAIL_BCC');
      setBccValue(row?.valor || '');
    } catch (err) {
      setError(err.response?.data?.error || 'Error al cargar la configuración.');
    } finally {
      setLoadingCfg(false);
    }
  }, []);

  const searchOrgs = useCallback(async (q = '') => {
    try {
      setLoadingOrgs(true);
      const res = await fetchAdminOrganizaciones({ q });
      const list = res.organizaciones || [];
      setOrgs(list);
      const drafts = {};
      for (const o of list) {
        drafts[o.Organizacionid] = o.email_override || o.EMail || '';
      }
      setEmailDrafts(drafts);
    } catch (err) {
      setError(err.response?.data?.error || 'Error al buscar organizaciones.');
    } finally {
      setLoadingOrgs(false);
    }
  }, []);

  useEffect(() => {
    loadConfig();
    searchOrgs('');
  }, [loadConfig, searchOrgs]);

  const handleSaveBcc = async (e) => {
    e.preventDefault();
    try {
      setSavingBcc(true);
      setError(null);
      setFeedback(null);
      await updateAdminConfiguracion('INFORME_EMAIL_BCC', bccValue.trim());
      setFeedback('Copias ocultas (BCC) actualizadas correctamente.');
    } catch (err) {
      setError(err.response?.data?.error || 'No se pudo guardar la configuración BCC.');
    } finally {
      setSavingBcc(false);
    }
  };

  const handleSaveOrgEmail = async (orgId) => {
    try {
      setSavingOrgId(orgId);
      setError(null);
      setFeedback(null);
      const email = String(emailDrafts[orgId] || '').trim();
      await updateAdminOrganizacionEmail(orgId, email);
      setFeedback('Correo de notificación de la organización actualizado.');
      await searchOrgs(orgQuery);
    } catch (err) {
      setError(err.response?.data?.error || 'No se pudo actualizar el correo de la organización.');
    } finally {
      setSavingOrgId(null);
    }
  };

  return (
    <div className="admin-section">
      {error && <div className="admin-alert admin-alert-error">{error}</div>}
      {feedback && <div className="admin-alert admin-alert-success">{feedback}</div>}

      <div className="admin-card" style={{ padding: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <Mail size={18} style={{ color: 'var(--dy-blue)' }} />
          <h3 style={{ margin: 0 }}>Copia Oculta (BCC) al cerrar informes</h3>
        </div>
        <p className="admin-muted-text" style={{ marginTop: 0, fontSize: '0.84rem' }}>
          Ingresá los correos separados por coma que recibirán copia oculta cada vez que un chofer cierre o corrija un informe de entrega.
        </p>

        <form onSubmit={handleSaveBcc} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <input
            type="text"
            className="admin-input"
            style={{ flex: '1 1 320px' }}
            disabled={loadingCfg}
            placeholder="logistica@donyeyo.com.ar, supervision@donyeyo.com.ar"
            value={bccValue}
            onChange={(e) => setBccValue(e.target.value)}
          />
          <button type="submit" className="admin-btn admin-btn-primary" disabled={savingBcc || loadingCfg}>
            <Save size={16} />
            <span>{savingBcc ? 'Guardando...' : 'Guardar BCC'}</span>
          </button>
        </form>
      </div>

      <div className="admin-card">
        <div className="admin-card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 style={{ margin: 0 }}>Correos de Responsables / Clientes (Override ERP)</h3>
            <span className="admin-muted-text" style={{ fontSize: '0.8rem' }}>
              Si una organización no tiene correo en ORGANIZACION.EMail del ERP, podés configurarlo aquí.
            </span>
          </div>
          <form
            style={{ display: 'flex', gap: 8 }}
            onSubmit={(e) => {
              e.preventDefault();
              searchOrgs(orgQuery);
            }}
          >
            <div className="admin-input-icon-wrap">
              <Search size={15} />
              <input
                type="text"
                className="admin-input"
                placeholder="Buscar organización..."
                value={orgQuery}
                onChange={(e) => setOrgQuery(e.target.value)}
              />
            </div>
            <button type="submit" className="admin-btn admin-btn-secondary">Buscar</button>
          </form>
        </div>

        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>ID / Código</th>
                <th>Organización</th>
                <th>Email ERP</th>
                <th>Email de Notificación</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loadingOrgs ? (
                <tr><td colSpan={5} className="admin-empty-cell">Buscando organizaciones...</td></tr>
              ) : orgs.length === 0 ? (
                <tr><td colSpan={5} className="admin-empty-cell">Sin resultados.</td></tr>
              ) : (
                orgs.map((o) => (
                  <tr key={o.Organizacionid}>
                    <td data-label="ID / Código">#{o.Organizacionid} · {o.Codigo || '—'}</td>
                    <td data-label="Organización"><strong>{o.Nombre}</strong></td>
                    <td data-label="Email ERP">{o.EMail || <span className="admin-muted-text">Vacío</span>}</td>
                    <td data-label="Email de Notificación" className="admin-cell-control">
                      <input
                        type="text"
                        className="admin-input"
                        style={{ width: '100%', minWidth: 220 }}
                        placeholder="correo@cliente.com"
                        value={emailDrafts[o.Organizacionid] ?? ''}
                        onChange={(e) =>
                          setEmailDrafts((prev) => ({ ...prev, [o.Organizacionid]: e.target.value }))
                        }
                      />
                    </td>
                    <td className="admin-cell-actions">
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-primary"
                        disabled={savingOrgId === o.Organizacionid}
                        onClick={() => handleSaveOrgEmail(o.Organizacionid)}
                      >
                        <Save size={14} />
                        <span>{savingOrgId === o.Organizacionid ? '...' : 'Guardar'}</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
