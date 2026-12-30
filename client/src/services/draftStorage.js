const DRAFT_PREFIX = 'dy_hr_draft::';

export function buildDraftKey(email, transaccionId, lugar = '') {
  if (!email || !transaccionId) return null;
  const cleanEmail = String(email).trim().toLowerCase();
  const cleanLugar = String(lugar || '').trim().toLowerCase();
  return cleanLugar
    ? `${DRAFT_PREFIX}${cleanEmail}::${transaccionId}::${cleanLugar}`
    : `${DRAFT_PREFIX}${cleanEmail}::${transaccionId}`;
}

export function getHojaRutaDraft(email, transaccionId, lugar = '') {
  const key = buildDraftKey(email, transaccionId, lugar);
  if (!key) return {};
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveHojaRutaDraft(email, transaccionId, nextDraft, lugar = '') {
  const key = buildDraftKey(email, transaccionId, lugar);
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify(nextDraft));
  } catch (err) {
    console.warn('[DraftStorage] No se pudo guardar en localStorage:', err?.message);
  }
}

export function dispatchDraftChanged(email, transaccionId, section, lugar = '') {
  if (typeof window === 'undefined') return;
  const emit = () => {
    window.dispatchEvent(
      new CustomEvent('dy-draft-changed', {
        detail: { email, transaccionId, section, lugar }
      })
    );
  };

  if (typeof queueMicrotask === 'function') {
    queueMicrotask(emit);
  } else {
    setTimeout(emit, 0);
  }
}

export function patchSectionDraft(email, transaccionId, section, patch, lugar = '') {
  if (!email || !transaccionId || !section) return;
  const current = getHojaRutaDraft(email, transaccionId, lugar);
  const currentSec = current[section] || {};
  const nextSec = {
    ...currentSec,
    ...patch
  };

  if (patch.dirty === true && !currentSec.dirtySince && !patch.dirtySince) {
    nextSec.dirtySince = Date.now();
  }
  if (patch.dirty === false) {
    nextSec.dirtySince = null;
  }

  const nextDraft = {
    ...current,
    ...(lugar ? { lugarLabel: String(lugar).trim() } : {}),
    [section]: nextSec,
    updatedAt: Date.now()
  };

  saveHojaRutaDraft(email, transaccionId, nextDraft, lugar);
  dispatchDraftChanged(email, transaccionId, section, lugar);
}

export function clearSectionDirty(email, transaccionId, section, uiStateToKeep = {}, lugar = '') {
  if (!email || !transaccionId || !section) return;
  const current = getHojaRutaDraft(email, transaccionId, lugar);
  const prevSec = current[section] || {};
  const cleanedSec = {
    ...uiStateToKeep,
    dirty: false,
    dirtySince: null
  };

  if (prevSec.expandedClientes !== undefined && cleanedSec.expandedClientes === undefined) {
    cleanedSec.expandedClientes = prevSec.expandedClientes;
  }

  const nextDraft = {
    ...current,
    ...(lugar ? { lugarLabel: String(lugar).trim() } : {}),
    [section]: cleanedSec,
    updatedAt: Date.now()
  };

  saveHojaRutaDraft(email, transaccionId, nextDraft, lugar);
  dispatchDraftChanged(email, transaccionId, section, lugar);
}

export function getDirtySummary(email, transaccionId, lugar = '') {
  const draft = getHojaRutaDraft(email, transaccionId, lugar);
  const novedades = Boolean(draft.novedades?.dirty);
  const retornables = Boolean(draft.retornables?.dirty);
  const dirtySections = [];
  const dirtyTimes = [];

  if (novedades) {
    dirtySections.push('novedades');
    if (draft.novedades?.dirtySince) dirtyTimes.push(draft.novedades.dirtySince);
  }
  if (retornables) {
    dirtySections.push('retornables');
    if (draft.retornables?.dirtySince) dirtyTimes.push(draft.retornables.dirtySince);
  }

  return {
    novedades,
    retornables,
    anyDirty: dirtySections.length > 0,
    dirtySections,
    lastDirtyAt: dirtyTimes.length > 0 ? Math.max(...dirtyTimes) : null
  };
}

export function getLugaresDirtyMap(email, transaccionId) {
  const map = {};
  if (!email || !transaccionId) return map;
  const cleanEmail = String(email).trim().toLowerCase();
  const prefix = `${DRAFT_PREFIX}${cleanEmail}::${transaccionId}::`;
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(prefix)) continue;
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const isDirty = Boolean(parsed?.novedades?.dirty || parsed?.retornables?.dirty);
      if (isDirty) {
        const lugarKey = (parsed.lugarLabel || k.slice(prefix.length)).trim().toLowerCase();
        map[lugarKey] = true;
      }
    }
  } catch (err) {
    console.warn('[DraftStorage] Error leyendo dirty por lugar:', err?.message);
  }
  return map;
}

export function markSectionVisited(email, transaccionId, section, lugar = '') {
  if (!email || !transaccionId || !section) return;
  const current = getHojaRutaDraft(email, transaccionId, lugar);
  const visited = { ...(current.visitedSections || {}), [section]: true };
  saveHojaRutaDraft(
    email,
    transaccionId,
    {
      ...current,
      ...(lugar ? { lugarLabel: String(lugar).trim() } : {}),
      visitedSections: visited,
      updatedAt: Date.now()
    },
    lugar
  );
}

export function getVisitedSections(email, transaccionId, lugar = '') {
  const current = getHojaRutaDraft(email, transaccionId, lugar);
  return current.visitedSections || {};
}

export function clearAllDrafts() {
  try {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(DRAFT_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch (err) {
    console.warn('[DraftStorage] Error limpiando borradores:', err?.message);
  }
}
