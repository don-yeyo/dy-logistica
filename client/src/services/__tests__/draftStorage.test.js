import {
  buildDraftKey,
  getHojaRutaDraft,
  patchSectionDraft,
  clearSectionDirty,
  getDirtySummary,
  getLugaresDirtyMap,
  markSectionVisited,
  getVisitedSections,
  clearAllDrafts
} from '../draftStorage';

describe('draftStorage V2.0', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test('buildDraftKey genera claves con y sin lugar', () => {
    expect(buildDraftKey('', 100)).toBeNull();
    expect(buildDraftKey('CHOFER@DY.COM', 100)).toBe('dy_hr_draft::chofer@dy.com::100');
    expect(buildDraftKey('CHOFER@DY.COM', 100, ' Capilla 1 ')).toBe('dy_hr_draft::chofer@dy.com::100::capilla 1');
  });

  test('patchSectionDraft, getDirtySummary, getLugaresDirtyMap, clearSectionDirty y clearAllDrafts', () => {
    patchSectionDraft('a@dy.com', 55, 'novedades', { novedades: [{ Productoid: 1 }], dirty: true }, 'Lugar A');
    patchSectionDraft('a@dy.com', 55, 'retornables', { items: [], dirty: true }, 'Lugar A');

    const summary = getDirtySummary('a@dy.com', 55, 'Lugar A');
    expect(summary.anyDirty).toBe(true);
    expect(summary.novedades).toBe(true);
    expect(summary.retornables).toBe(true);
    expect(summary.dirtySections).toEqual(['novedades', 'retornables']);
    expect(summary.lastDirtyAt).toBeTruthy();

    const dirtyMap = getLugaresDirtyMap('a@dy.com', 55);
    expect(dirtyMap['lugar a']).toBe(true);

    clearSectionDirty('a@dy.com', 55, 'novedades', {}, 'Lugar A');
    expect(getDirtySummary('a@dy.com', 55, 'Lugar A').novedades).toBe(false);
    expect(getDirtySummary('a@dy.com', 55, 'Lugar A').retornables).toBe(true);

    patchSectionDraft('a@dy.com', 55, 'retornables', { dirty: false }, 'Lugar A');
    expect(getDirtySummary('a@dy.com', 55, 'Lugar A').anyDirty).toBe(false);

    expect(getHojaRutaDraft('a@dy.com', 55, 'Lugar A').lugarLabel).toBe('Lugar A');
    patchSectionDraft('a@dy.com', 55, 'novedades', { expandedClientes: { 1: true } }, 'Lugar A');
    clearSectionDirty('a@dy.com', 55, 'novedades', {}, 'Lugar A');
    expect(getHojaRutaDraft('a@dy.com', 55, 'Lugar A').novedades.expandedClientes).toEqual({ 1: true });
    expect(getLugaresDirtyMap('', 55)).toEqual({});
    clearAllDrafts();
    expect(getHojaRutaDraft('a@dy.com', 55, 'Lugar A')).toEqual({});

    markSectionVisited('', 55, 'novedades', 'Lugar A');
    markSectionVisited('a@dy.com', 55, 'novedades', 'Lugar A');
    markSectionVisited('a@dy.com', 55, 'retornables', 'Lugar A');
    expect(getVisitedSections('a@dy.com', 55, 'Lugar A')).toEqual({
      novedades: true,
      retornables: true
    });
    expect(getVisitedSections('a@dy.com', 99, 'Otro')).toEqual({});
  });

  test('tolera JSON corrupto en localStorage', () => {
    localStorage.setItem('dy_hr_draft::x@dy.com::1', '{bad-json');
    expect(getHojaRutaDraft('x@dy.com', 1)).toEqual({});
  });

  test('maneja early returns, dirty=false y errores de cuota en localStorage', () => {
    patchSectionDraft('', 1, 'novedades', { dirty: true });
    clearSectionDirty('', 1, 'novedades');
    patchSectionDraft('b@dy.com', 2, 'novedades', { dirty: false }, 'Lugar B');
    expect(getLugaresDirtyMap('b@dy.com', 2)).toEqual({});

    localStorage.setItem('dy_hr_draft::b@dy.com::2::corrupto', '{bad');
    expect(getLugaresDirtyMap('b@dy.com', 2)).toEqual({});

    const origSet = Storage.prototype.setItem;
    const origKey = Storage.prototype.key;
    Storage.prototype.setItem = jest.fn(() => { throw new Error('QuotaExceededError'); });
    patchSectionDraft('c@dy.com', 3, 'novedades', { dirty: true });
    Storage.prototype.setItem = origSet;

    Storage.prototype.key = jest.fn(() => { throw new Error('denied'); });
    expect(getLugaresDirtyMap('c@dy.com', 3)).toEqual({});
    clearAllDrafts();
    Storage.prototype.key = origKey;

    // dispatchDraftChanged fallback sin queueMicrotask
    const origQm = global.queueMicrotask;
    global.queueMicrotask = undefined;
    patchSectionDraft('d@dy.com', 4, 'retornables', { dirty: true });
    global.queueMicrotask = origQm;
  });
});
