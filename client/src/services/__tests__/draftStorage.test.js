import {
  buildDraftKey,
  getHojaRutaDraft,
  dispatchDraftChanged,
  patchSectionDraft,
  patchRemitoItemDraft,
  clearSectionDirty,
  getDirtySummary,
  getLugaresDirtyMap,
  clearAllDrafts
} from '../draftStorage';

describe('draftStorage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test('buildDraftKey y guardas con parámetros faltantes', () => {
    expect(buildDraftKey(null, 10)).toBeNull();
    expect(buildDraftKey('a@b.com', null)).toBeNull();
    expect(buildDraftKey('CHOFER@donyeyo.com.ar', 2140486)).toBe('dy_hr_draft::chofer@donyeyo.com.ar::2140486');
    expect(buildDraftKey('CHOFER@donyeyo.com.ar', 2140486, ' BULNES 1756 ')).toBe(
      'dy_hr_draft::chofer@donyeyo.com.ar::2140486::bulnes 1756'
    );

    expect(patchSectionDraft(null, 1, 'entregas', {})).toBeUndefined();
    expect(patchRemitoItemDraft(null, 1, 2, {})).toBeUndefined();
    expect(clearSectionDirty(null, 1, 'entregas')).toBeUndefined();
    expect(getLugaresDirtyMap(null, 1)).toEqual({});
  });

  test('getHojaRutaDraft retorna {} si no existe o hay JSON corrupto', () => {
    expect(getHojaRutaDraft('a@b.com', 1)).toEqual({});
    localStorage.setItem('dy_hr_draft::a@b.com::1', '{invalid-json');
    expect(getHojaRutaDraft('a@b.com', 1)).toEqual({});
  });

  test('patchSectionDraft, getDirtySummary, getLugaresDirtyMap y clearSectionDirty', () => {
    const email = 'chofer@donyeyo.com.ar';
    const txId = 2140486;
    const lugar = 'BULNES 1756';

    patchSectionDraft(email, txId, 'entregas', { dirty: true, openLugares: { [lugar]: true }, entregadoMap: { 10: '5' } }, lugar);
    patchSectionDraft(email, txId, 'entregas', { dirty: true, entregadoMap: { 10: '6' } }, lugar);
    patchSectionDraft(email, txId, 'devoluciones', { dirty: true, expandedLugares: { [lugar]: true }, expandedClientes: { c1: false } }, lugar);
    patchSectionDraft(email, txId, 'cajones', { dirty: true }, lugar);
    patchRemitoItemDraft(email, txId, 777, { remitoId: 777 }, lugar);

    // Segundo lugar limpio para probar rama isDirty false en getLugaresDirtyMap y entrada ajena
    patchSectionDraft(email, txId, 'entregas', { dirty: false }, 'OTRO LUGAR');
    localStorage.setItem(`dy_hr_draft::${email}::${txId}::empty_raw`, '');
    localStorage.setItem(`dy_hr_draft::${email}::${txId}::bad_json`, '{broken');

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(getLugaresDirtyMap(email, txId)).toEqual({ 'bulnes 1756': true });
    warnSpy.mockRestore();

    localStorage.removeItem(`dy_hr_draft::${email}::${txId}::bad_json`);

    const summary = getDirtySummary(email, txId, lugar);
    expect(summary.anyDirty).toBe(true);
    expect(summary.dirtySections).toEqual(['entregas', 'devoluciones', 'cajones', 'remitos']);
    expect(summary.lastDirtyAt).toBeGreaterThan(0);

    const dirtyMap = getLugaresDirtyMap(email, txId);
    expect(dirtyMap['bulnes 1756']).toBe(true);
    expect(dirtyMap['otro lugar']).toBeUndefined();

    clearSectionDirty(email, txId, 'entregas', {}, lugar);
    expect(getHojaRutaDraft(email, txId, lugar).entregas.openLugares).toEqual({ [lugar]: true });

    clearSectionDirty(email, txId, 'devoluciones', {}, lugar);
    const cleaned = getHojaRutaDraft(email, txId, lugar).devoluciones;
    expect(cleaned.dirty).toBe(false);
    expect(cleaned.expandedLugares).toEqual({ [lugar]: true });
    expect(cleaned.expandedClientes).toEqual({ c1: false });

    patchRemitoItemDraft(email, txId, 777, null, lugar);
    expect(getHojaRutaDraft(email, txId, lugar).remitos.dirty).toBe(false);

    // Dirty sin dirtySince
    patchSectionDraft(email, txId, 'cajones', { dirty: true, dirtySince: null }, lugar);
    const partialSum = getDirtySummary(email, txId, lugar);
    expect(partialSum.dirtySections).toEqual(['cajones']);

    clearAllDrafts();
    expect(getHojaRutaDraft(email, txId, lugar)).toEqual({});
  });

  test('dispatchDraftChanged cubre microtask y fallback setTimeout', async () => {
    const listener = jest.fn();
    window.addEventListener('dy-draft-changed', listener);

    dispatchDraftChanged('a@b.com', 1, 'entregas', 'L1');
    const origMicrotask = global.queueMicrotask;
    global.queueMicrotask = undefined;
    dispatchDraftChanged('a@b.com', 1, 'cajones');
    global.queueMicrotask = origMicrotask;

    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(listener).toHaveBeenCalledTimes(2);
    window.removeEventListener('dy-draft-changed', listener);
  });

  test('maneja errores de cuota de localStorage y clearAllDrafts error sin lanzar excepción', () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const setItemSpy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    expect(() =>
      patchSectionDraft('a@b.com', 1, 'entregas', { dirty: true }, 'L1')
    ).not.toThrow();

    const removeItemSpy = jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('RemoveError');
    });
    localStorage.__proto__; // asegurar acceso
    expect(() => clearAllDrafts()).not.toThrow();
    expect(warnSpy).toHaveBeenCalled();

    removeItemSpy.mockRestore();
    setItemSpy.mockRestore();
    warnSpy.mockRestore();
  });
});
