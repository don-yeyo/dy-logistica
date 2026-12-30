import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from './config/AuthContext';
import Header from './components/Header';
import Drawer from './components/Drawer';
import BottomNav from './components/BottomNav';
import HelpChatModal from './components/HelpChatModal';
import SugerenciaModal from './components/SugerenciaModal';
import AlertModal from './components/AlertModal';
import OfflineBanner from './components/OfflineBanner';
import UpdatePrompt from './components/UpdatePrompt';
import { useBodyScrollLock, hasActiveOverlay } from './hooks/useBodyScrollLock';
import HojasRutaPage from './pages/HojasRutaPage';
import LugaresPage from './pages/LugaresPage';
import NovedadesPage from './pages/NovedadesPage';
import RetornablesPage from './pages/RetornablesPage';
import FirmasPage from './pages/FirmasPage';
import Login from './pages/Login';
import AdminLayout from './pages/admin/AdminLayout';
import AdminDashboard from './pages/admin/AdminDashboard';
import AdminHojasRuta from './pages/admin/AdminHojasRuta';
import AdminDevoluciones from './pages/admin/AdminDevoluciones';
import AdminCajones from './pages/admin/AdminCajones';
import AdminRecepcionPlanta from './pages/admin/AdminRecepcionPlanta';
import AdminConfiguracion from './pages/admin/AdminConfiguracion';
import AdminUsuarios from './pages/admin/AdminUsuarios';
import AdminAuditoria from './pages/admin/AdminAuditoria';
import {
  getDirtySummary,
  markSectionVisited,
  getVisitedSections
} from './services/draftStorage';
import { saveDraftSection } from './services/draftSaver';
import { fetchEstadoLugarHojaRuta, cerrarInformeLugar } from './services/api';
import SaveFab from './components/SaveFab';
import { RefreshCw, AlertTriangle } from 'lucide-react';

const UNSAVED_REMINDER_SECONDS = Math.max(
  parseInt(import.meta.env.VITE_UNSAVED_REMINDER_SECONDS || '60', 10) || 60,
  5
);

const SECTION_LABELS = {
  novedades: 'Novedades',
  retornables: 'Retornables',
  firmas: 'Firmas'
};

export default function App() {
  const {
    user,
    realUser,
    isImpersonating,
    stopImpersonating,
    loading,
    refreshPendingCount
  } = useAuth();
  const showStopImpersonating = Boolean(
    isImpersonating && realUser && realUser.email && realUser.email !== user?.email
  );
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isSugerenciaOpen, setIsSugerenciaOpen] = useState(false);
  const [currentScreen, setCurrentScreen] = useState('hojas_ruta');
  const [selectedHojaRuta, setSelectedHojaRuta] = useState(() => {
    try {
      const saved = localStorage.getItem('dy_selected_hoja_ruta');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [selectedLugar, setSelectedLugar] = useState(() => {
    try {
      return localStorage.getItem('dy_selected_lugar') || '';
    } catch {
      return '';
    }
  });
  const [navWarning, setNavWarning] = useState(null);

  const [dirtySummary, setDirtySummary] = useState({
    novedades: false,
    retornables: false,
    anyDirty: false,
    dirtySections: [],
    lastDirtyAt: null
  });
  const [reminderOpen, setReminderOpen] = useState(false);
  const [reminderResetTick, setReminderResetTick] = useState(0);
  const [reminderDetails, setReminderDetails] = useState({ faltantes: [], clientesSinRegistro: [] });
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [anyExternalOverlayOpen, setAnyExternalOverlayOpen] = useState(false);
  const [confirmingAll, setConfirmingAll] = useState(false);
  const [confirmingSections, setConfirmingSections] = useState([]);
  const [reminderErrorMsg, setReminderErrorMsg] = useState(null);
  const [reminderSuccessMsg, setReminderSuccessMsg] = useState(null);
  const reminderOverlayRef = useRef(null);
  const savingOverlayRef = useRef(null);
  useBodyScrollLock(Boolean(reminderOpen || saveModalOpen || confirmingAll));

  const [adminTab, setAdminTab] = useState('dashboard');
  const [adminDetailTxId, setAdminDetailTxId] = useState(null);

  const syncDirtySummary = useCallback(() => {
    if (user?.rol === 'chofer' && user?.email && selectedHojaRuta?.Transaccionid && selectedLugar) {
      setDirtySummary(getDirtySummary(user.email, selectedHojaRuta.Transaccionid, selectedLugar));
    } else {
      setDirtySummary({
        novedades: false,
        retornables: false,
        anyDirty: false,
        dirtySections: [],
        lastDirtyAt: null
      });
    }
  }, [user?.rol, user?.email, selectedHojaRuta?.Transaccionid, selectedLugar]);

  useEffect(() => {
    if (!user) {
      setSelectedHojaRuta(null);
      setSelectedLugar('');
      setCurrentScreen('hojas_ruta');
      setAdminTab('dashboard');
      setAdminDetailTxId(null);
      setReminderOpen(false);
      return;
    }

    if (user.rol !== 'chofer') {
      setAdminTab(user.rol === 'cajones' ? 'recepcion_planta' : 'dashboard');
      setReminderOpen(false);
    }
  }, [user]);

  useEffect(() => {
    syncDirtySummary();
    const handleDraftChanged = () => syncDirtySummary();
    window.addEventListener('dy-draft-changed', handleDraftChanged);
    return () => window.removeEventListener('dy-draft-changed', handleDraftChanged);
  }, [syncDirtySummary]);

  useEffect(() => {
    const onOverlayChange = (e) => {
      setAnyExternalOverlayOpen(Boolean(e.detail?.hasOpenOverlay));
    };
    setAnyExternalOverlayOpen(hasActiveOverlay());
    window.addEventListener('dy-overlay-change', onOverlayChange);
    return () => window.removeEventListener('dy-overlay-change', onOverlayChange);
  }, []);

  useEffect(() => {
    if (
      user?.rol === 'chofer' &&
      user?.email &&
      selectedHojaRuta?.Transaccionid &&
      selectedLugar &&
      ['novedades', 'retornables', 'firmas'].includes(currentScreen)
    ) {
      markSectionVisited(user.email, selectedHojaRuta.Transaccionid, currentScreen, selectedLugar);
    }
  }, [user?.rol, user?.email, selectedHojaRuta?.Transaccionid, selectedLugar, currentScreen]);

  const anyModalVisible = Boolean(
    anyExternalOverlayOpen ||
    isDrawerOpen ||
    isHelpOpen ||
    isSugerenciaOpen ||
    saveModalOpen ||
    reminderOpen ||
    confirmingAll ||
    navWarning ||
    reminderErrorMsg ||
    reminderSuccessMsg
  );

  useEffect(() => {
    if (
      user?.rol !== 'chofer' ||
      !selectedHojaRuta?.Transaccionid ||
      !selectedLugar ||
      !dirtySummary.anyDirty ||
      anyModalVisible
    ) {
      return undefined;
    }

    let timerId = null;
    let lastHighFreqResetAt = 0;

    const openReminderWithStatus = async () => {
      if (hasActiveOverlay()) {
        resetInactivityTimer();
        return;
      }
      const visited = getVisitedSections(user.email, selectedHojaRuta.Transaccionid, selectedLugar);
      const faltantes = [];
      let clientesSinRegistro = [];

      if (!visited.novedades) faltantes.push('Revisar Novedades');
      if (!visited.retornables) faltantes.push('Registrar Retornables');

      if (navigator.onLine) {
        try {
          const estado = await fetchEstadoLugarHojaRuta(selectedHojaRuta.Transaccionid, selectedLugar);
          if (estado?.ok) {
            if (Array.isArray(estado.remitos_sin_foto_mensajes) && estado.remitos_sin_foto_mensajes.length > 0) {
              faltantes.push(...estado.remitos_sin_foto_mensajes);
            }
            clientesSinRegistro = (estado.clientes || [])
              .filter((c) => c.sin_registros)
              .map((c) => c.Cliente);
          }
        } catch {
          // Si falla la red al abrir el recordatorio, mostrar los pasos locales faltantes
        }
      }

      if (hasActiveOverlay()) {
        resetInactivityTimer();
        return;
      }
      setReminderDetails({ faltantes, clientesSinRegistro });
      setReminderOpen(true);
    };

    const resetInactivityTimer = () => {
      if (timerId) clearTimeout(timerId);
      timerId = setTimeout(openReminderWithStatus, UNSAVED_REMINDER_SECONDS * 1000);
    };

    const handleDiscreteActivity = () => resetInactivityTimer();
    const handleHighFreqActivity = () => {
      const now = Date.now();
      if (now - lastHighFreqResetAt < 300) return;
      lastHighFreqResetAt = now;
      resetInactivityTimer();
    };

    const discreteEvents = ['mousedown', 'pointerdown', 'click', 'touchstart', 'keydown', 'input'];
    const highFreqEvents = ['mousemove', 'pointermove', 'touchmove', 'wheel', 'scroll'];
    const listenerOpts = { capture: true, passive: true };

    discreteEvents.forEach((evt) => window.addEventListener(evt, handleDiscreteActivity, listenerOpts));
    highFreqEvents.forEach((evt) => window.addEventListener(evt, handleHighFreqActivity, listenerOpts));
    resetInactivityTimer();

    return () => {
      if (timerId) clearTimeout(timerId);
      discreteEvents.forEach((evt) => window.removeEventListener(evt, handleDiscreteActivity, listenerOpts));
      highFreqEvents.forEach((evt) => window.removeEventListener(evt, handleHighFreqActivity, listenerOpts));
    };
  }, [
    user?.rol,
    user?.email,
    selectedHojaRuta?.Transaccionid,
    selectedLugar,
    dirtySummary.anyDirty,
    dirtySummary.lastDirtyAt,
    anyModalVisible,
    reminderResetTick
  ]);

  const handleSelectHojaRuta = (hr) => {
    const isNewHr = Number(hr?.Transaccionid) !== Number(selectedHojaRuta?.Transaccionid);
    setSelectedHojaRuta(hr);
    setReminderOpen(false);
    try {
      if (hr) localStorage.setItem('dy_selected_hoja_ruta', JSON.stringify(hr));
      else localStorage.removeItem('dy_selected_hoja_ruta');
      if (!hr || isNewHr) {
        setSelectedLugar('');
        localStorage.removeItem('dy_selected_lugar');
      }
    } catch {
      // Ignorar errores de cuota
    }
    if (hr) setCurrentScreen('lugares');
  };

  const handleSelectLugar = (lugarStr) => {
    const cleanLugar = String(lugarStr || '').trim();
    setSelectedLugar(cleanLugar);
    setReminderOpen(false);
    try {
      if (cleanLugar) localStorage.setItem('dy_selected_lugar', cleanLugar);
      else localStorage.removeItem('dy_selected_lugar');
    } catch {
      // Ignorar errores de cuota
    }
    if (cleanLugar) setCurrentScreen('novedades');
  };

  const handleConfirmAllPending = async () => {
    if (!user?.email || !selectedHojaRuta?.Transaccionid || !selectedLugar) return;
    const sectionsToSave = [...dirtySummary.dirtySections];

    try {
      setReminderOpen(false);
      setSaveModalOpen(false);
      setConfirmingSections(sectionsToSave.length > 0 ? sectionsToSave : ['cierre']);
      setConfirmingAll(true);
      setReminderErrorMsg(null);
      let anyOfflineQueued = false;

      // 1. Guardar borradores pendientes (novedades / retornables)
      for (const sec of sectionsToSave) {
        try {
          const res = await saveDraftSection(sec, {
            email: user.email,
            hojaRuta: selectedHojaRuta,
            lugar: selectedLugar,
            refreshPendingCount
          });
          if (res?.offlineQueued) anyOfflineQueued = true;
        } catch (secErr) {
          setCurrentScreen(sec);
          setReminderErrorMsg(
            secErr?.response?.data?.error ||
              secErr?.message ||
              `Revisá los datos de ${SECTION_LABELS[sec] || sec}.`
          );
          return;
        }
      }

      if (anyOfflineQueued || !navigator.onLine) {
        setReminderSuccessMsg(
          'Sin conexión al servidor: los cambios se guardaron localmente. Volvé a cerrar el informe cuando recuperes señal para enviar el correo.'
        );
        return;
      }

      // 2. Validar completitud antes de cerrar el informe del lugar
      const visited = getVisitedSections(user.email, selectedHojaRuta.Transaccionid, selectedLugar);
      const estado = await fetchEstadoLugarHojaRuta(selectedHojaRuta.Transaccionid, selectedLugar);
      const faltantes = [];

      const clientes = estado?.clientes || [];
      const hasAnyNovDb = clientes.some((c) => Number(c.total_novedades || 0) > 0);
      const hasAnyRetDb = clientes.some((c) => Boolean(c.has_retornables));

      if (!visited.novedades && !hasAnyNovDb) {
        faltantes.push('Pasar por la sección Novedades (aunque no haya novedades)');
      }
      if (!visited.retornables && !hasAnyRetDb) {
        faltantes.push('Pasar por la sección Retornables y verificar cantidades');
      }
      if (Array.isArray(estado?.remitos_sin_foto_mensajes) && estado.remitos_sin_foto_mensajes.length > 0) {
        faltantes.push(...estado.remitos_sin_foto_mensajes);
      }

      if (faltantes.length > 0) {
        setReminderErrorMsg(`Existen pasos pendientes antes de cerrar el informe:\n• ${faltantes.join('\n• ')}`);
        return;
      }

      // 3. Cerrar informe por cada cliente del lugar y enviar correo
      const closeRes = await cerrarInformeLugar(selectedHojaRuta.Transaccionid, {
        lugar: selectedLugar
      });

      window.dispatchEvent(
        new CustomEvent('dy-draft-saved', {
          detail: { transaccionId: selectedHojaRuta.Transaccionid, sections: ['cierre'], lugar: selectedLugar }
        })
      );

      const emailInfo = closeRes?.email_result;
      const emailNote = emailInfo?.sent
        ? (emailInfo.sinEmailResponsable
          ? ' El responsable no tenía email cargado; se envió copia a los destinatarios internos (BCC).'
          : ' Se envió el correo de confirmación al responsable y copias internas.')
        : ' No se pudo enviar el correo en este momento, pero el informe quedó cerrado.';

      setReminderSuccessMsg(`${closeRes?.message || 'Informe cerrado correctamente.'}${emailNote}`);
    } catch (err) {
      setReminderErrorMsg(err?.response?.data?.error || err?.message || 'No se pudo cerrar el informe.');
    } finally {
      setConfirmingAll(false);
      setConfirmingSections([]);
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#0d2c5c', color: '#fff', gap: '14px' }}>
        <RefreshCw size={36} className="spin" />
        <p style={{ fontWeight: 600, fontSize: '1.1rem' }}>Iniciando Don Yeyo Logística...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <Login />
        <UpdatePrompt />
      </>
    );
  }

  if (user.rol !== 'chofer') {
    const adminModuleLabels = {
      dashboard: 'Gestor · Dashboard',
      hojas_ruta: 'Gestor · Hojas de Ruta',
      devoluciones: 'Gestor · Novedades & Motivos',
      cajones: 'Gestor · Retornables',
      recepcion_planta: 'Gestor · Recepción y Cierre',
      configuracion: 'Gestor · Configuración',
      usuarios: 'Gestor · Usuarios',
      auditoria: 'Gestor · Auditoría DB'
    };
    const isCajones = user.rol === 'cajones';
    return (
      <>
        <AdminLayout
          user={user}
          activeTab={isCajones ? 'recepcion_planta' : adminTab}
          onSelectTab={setAdminTab}
          onOpenSugerencia={() => setIsSugerenciaOpen(true)}
        >
          {isCajones ? (
            <AdminRecepcionPlanta />
          ) : (
            <>
              {adminTab === 'dashboard' && (
                <AdminDashboard
                  user={user}
                  onNavigateTab={setAdminTab}
                  onOpenHojaRuta={(txId) => {
                    setAdminDetailTxId(txId);
                    setAdminTab('hojas_ruta');
                  }}
                />
              )}
              {adminTab === 'hojas_ruta' && (
                <AdminHojasRuta
                  initialTransaccionId={adminDetailTxId}
                  onClearInitialTransaccion={() => setAdminDetailTxId(null)}
                />
              )}
              {adminTab === 'devoluciones' && <AdminDevoluciones />}
              {adminTab === 'cajones' && <AdminCajones />}
              {adminTab === 'recepcion_planta' && <AdminRecepcionPlanta />}
              {adminTab === 'configuracion' && <AdminConfiguracion />}
              {adminTab === 'usuarios' && <AdminUsuarios currentUser={user} />}
              {adminTab === 'auditoria' && user.rol === 'sysadmin' && <AdminAuditoria />}
            </>
          )}
        </AdminLayout>

        <SugerenciaModal
          isOpen={isSugerenciaOpen}
          onClose={() => setIsSugerenciaOpen(false)}
          currentModule={adminModuleLabels[adminTab] || 'Gestor de Escritorio'}
        />
        <UpdatePrompt />
      </>
    );
  }

  const handleNavigate = (screenId) => {
    const requiresHojaRuta = ['lugares', 'novedades', 'retornables', 'firmas'].includes(screenId);
    const requiresLugar = ['novedades', 'retornables', 'firmas'].includes(screenId);

    if (requiresHojaRuta && !selectedHojaRuta) {
      setNavWarning({
        title: 'Seleccione una Hoja de Ruta',
        message: 'Debe seleccionar previamente una Hoja de Ruta del listado antes de continuar.'
      });
      setCurrentScreen('hojas_ruta');
      return;
    }

    if (requiresLugar && !selectedLugar) {
      setNavWarning({
        title: 'Seleccione un Lugar de Entrega',
        message: 'Debe seleccionar primero un Lugar de Entrega de la Hoja de Ruta para habilitar las operaciones.'
      });
      setCurrentScreen('lugares');
      return;
    }

    setCurrentScreen(screenId);
  };

  const showGlobalSaveFab =
    Boolean(selectedHojaRuta?.Transaccionid) &&
    Boolean(selectedLugar) &&
    ['novedades', 'retornables', 'firmas'].includes(currentScreen);

  const mobileScreenLabels = {
    hojas_ruta: 'App Móvil · Inicio (Hojas de Ruta)',
    lugares: 'App Móvil · Lugares de Entrega',
    novedades: 'App Móvil · Novedades',
    retornables: 'App Móvil · Retornables',
    firmas: 'App Móvil · Firmas de Remitos'
  };

  return (
    <div className="app-container">
      <Header
        onMenuClick={() => setIsDrawerOpen(true)}
        onOpenHelp={() => setIsHelpOpen(true)}
        onOpenSugerencia={() => setIsSugerenciaOpen(true)}
      />

      <Drawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        onNavigate={handleNavigate}
        onOpenHelp={() => setIsHelpOpen(true)}
        onOpenSugerencia={() => setIsSugerenciaOpen(true)}
        currentScreen={currentScreen}
        selectedHojaRuta={selectedHojaRuta}
        selectedLugar={selectedLugar}
      />

      <OfflineBanner />

      {showStopImpersonating && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: '8px 12px',
            background: '#fef3c7',
            color: '#92400e',
            borderBottom: '1px solid #fcd34d',
            fontSize: '0.78rem',
            fontWeight: 600
          }}
        >
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            Simulando: <strong>{user?.nombre}</strong> ({user?.rol})
          </span>
          <button
            type="button"
            onClick={() => stopImpersonating()}
            style={{
              flexShrink: 0,
              padding: '4px 10px',
              borderRadius: '8px',
              border: '1px solid #d97706',
              background: '#ffffff',
              color: '#92400e',
              fontSize: '0.75rem',
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            Volver a SysAdmin
          </button>
        </div>
      )}

      <main
        className={`main-content${showGlobalSaveFab ? ' has-fab-clearance' : ''}`}
        style={{ flex: 1, display: 'flex', flexDirection: 'column' }}
      >
        {currentScreen === 'lugares' ? (
          <LugaresPage
            key={`lugares-${selectedHojaRuta?.Transaccionid}`}
            hojaRuta={selectedHojaRuta}
            selectedLugar={selectedLugar}
            onSelectLugar={handleSelectLugar}
          />
        ) : currentScreen === 'novedades' ? (
          <NovedadesPage
            key={`novedades-${selectedHojaRuta?.Transaccionid}-${selectedLugar}`}
            hojaRuta={selectedHojaRuta}
            selectedLugar={selectedLugar}
            onChangeLugar={() => handleNavigate('lugares')}
          />
        ) : currentScreen === 'retornables' ? (
          <RetornablesPage
            key={`retornables-${selectedHojaRuta?.Transaccionid}-${selectedLugar}`}
            hojaRuta={selectedHojaRuta}
            selectedLugar={selectedLugar}
            onChangeLugar={() => handleNavigate('lugares')}
          />
        ) : currentScreen === 'firmas' ? (
          <FirmasPage
            key={`firmas-${selectedHojaRuta?.Transaccionid}-${selectedLugar}`}
            hojaRuta={selectedHojaRuta}
            selectedLugar={selectedLugar}
            onChangeLugar={() => handleNavigate('lugares')}
          />
        ) : (
          <HojasRutaPage
            key="hojas_ruta"
            selectedHojaRuta={selectedHojaRuta}
            onSelectHojaRuta={handleSelectHojaRuta}
          />
        )}
      </main>

      {showGlobalSaveFab && (
        <SaveFab
          onClick={() => setSaveModalOpen(true)}
          saving={confirmingAll}
          title="Guardar o cerrar el informe"
        />
      )}

      <BottomNav
        currentScreen={currentScreen}
        onNavigate={handleNavigate}
        hasSelectedHojaRuta={Boolean(selectedHojaRuta)}
        hasSelectedLugar={Boolean(selectedLugar)}
        dirtyModules={dirtySummary}
      />

      {saveModalOpen && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay">
          <div
            className="modal-card glass"
            style={{ maxWidth: '400px', width: '92%', padding: '22px', textAlign: 'left', alignItems: 'stretch' }}
          >
            <h3 style={{ margin: '0 0 8px', fontSize: '1.08rem', color: 'var(--text)' }}>
              Guardar informe de {selectedLugar}
            </h3>
            <p style={{ margin: '0 0 18px', fontSize: '0.88rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              Elegí si deseás cerrar el informe y enviarlo por correo, o continuar informando.
            </p>
            <div className="close-report-actions">
              <button
                type="button"
                className="unsaved-btn-primary"
                style={{ width: '100%', padding: '13px 16px' }}
                disabled={confirmingAll}
                onClick={handleConfirmAllPending}
              >
                Cerrar el informe y enviar
              </button>
              <button
                type="button"
                className="unsaved-btn-secondary"
                style={{ width: '100%', padding: '13px 16px' }}
                disabled={confirmingAll}
                onClick={() => setSaveModalOpen(false)}
              >
                Continuar informando
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {reminderOpen && typeof document !== 'undefined' && createPortal(
        <div
          ref={reminderOverlayRef}
          className="modal-overlay unsaved-reminder-overlay"
        >
          <div
            className="modal-card glass"
            style={{ maxWidth: '420px', width: '92%', padding: '22px', textAlign: 'left', alignItems: 'stretch' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
              <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'rgba(245, 158, 11, 0.16)', color: '#d97706', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <AlertTriangle size={22} />
              </div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--text)' }}>
                Informe pendiente de cierre
              </h3>
            </div>
            <div style={{ margin: '4px 0 16px', fontSize: '0.86rem', color: 'var(--text-main)', lineHeight: 1.45 }}>
              {dirtySummary.dirtySections.length > 0 && (
                <p style={{ margin: '0 0 8px' }}>
                  Hay cambios sin confirmar en{' '}
                  <strong>{dirtySummary.dirtySections.map((s) => SECTION_LABELS[s] || s).join(', ')}</strong>.
                </p>
              )}
              {reminderDetails.faltantes.length > 0 && (
                <div style={{ marginBottom: '8px' }}>
                  <strong>Pasos faltantes:</strong>
                  <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                    {reminderDetails.faltantes.map((f, idx) => (
                      <li key={idx}>{f}</li>
                    ))}
                  </ul>
                </div>
              )}
              {reminderDetails.clientesSinRegistro.length > 0 && (
                <div>
                  <strong>Clientes sin registros aún:</strong>
                  <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                    {reminderDetails.clientesSinRegistro.map((cli, idx) => (
                      <li key={idx}>{cli}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <div className="close-report-actions">
              <button
                type="button"
                className="unsaved-btn-primary"
                style={{ width: '100%', padding: '13px 16px' }}
                disabled={confirmingAll}
                onClick={handleConfirmAllPending}
              >
                {confirmingAll ? 'Cerrando...' : 'Cerrar el informe y enviar'}
              </button>
              <button
                type="button"
                className="unsaved-btn-secondary"
                style={{ width: '100%', padding: '13px 16px' }}
                disabled={confirmingAll}
                onClick={() => {
                  setReminderOpen(false);
                  setReminderResetTick((t) => t + 1);
                }}
              >
                Continuar informando
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      <AlertModal
        isOpen={Boolean(navWarning)}
        onClose={() => setNavWarning(null)}
        type="warning"
        title={navWarning?.title || 'Seleccione una Hoja de Ruta'}
        message={navWarning?.message || ''}
        confirmText="Entendido"
      />
      <AlertModal
        isOpen={Boolean(reminderErrorMsg)}
        onClose={() => setReminderErrorMsg(null)}
        type="error"
        title="No se pudo confirmar"
        message={reminderErrorMsg}
        confirmText="Corregir"
      />
      <AlertModal
        isOpen={Boolean(reminderSuccessMsg)}
        onClose={() => setReminderSuccessMsg(null)}
        type="success"
        title="Cambios Confirmados"
        message={reminderSuccessMsg}
        confirmText="Aceptar"
      />
      <HelpChatModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />
      <SugerenciaModal
        isOpen={isSugerenciaOpen}
        onClose={() => setIsSugerenciaOpen(false)}
        currentModule={mobileScreenLabels[currentScreen] || 'App Móvil Chofer'}
      />
      <UpdatePrompt />

      {confirmingAll && typeof document !== 'undefined' && createPortal(
        <div
          ref={savingOverlayRef}
          className="modal-overlay saving-blocking-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Guardando cambios"
        >
          <div className="modal-card glass saving-blocking-card">
            <div className="saving-spinner-badge">
              <RefreshCw size={32} className="spin" />
            </div>
            <h3 className="saving-blocking-title">Guardando cambios...</h3>
            <p className="saving-blocking-subtitle">
              Confirmando {confirmingSections.map((s) => SECTION_LABELS[s] || s).join(', ') || 'la hoja de ruta'}.
              Por favor, aguardá un instante.
            </p>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
