const {
  normalizeRemitoNumber,
  parseSafeTransaccionId,
  remitoNumbersMatch,
  findMatchingRemitoInList
} = require('../services/remitoNormalizer');

describe('remitoNormalizer (server)', () => {
  test('normalizeRemitoNumber normaliza todos los formatos fiscales y descarta TransaccionId', () => {
    expect(normalizeRemitoNumber('R-0005-00473032')).toBe('R-0005-00473032');
    expect(normalizeRemitoNumber('r-0005-00473032')).toBe('R-0005-00473032');
    expect(normalizeRemitoNumber('R000500473032')).toBe('R-0005-00473032');
    expect(normalizeRemitoNumber('0005-00473032')).toBe('R-0005-00473032');
    expect(normalizeRemitoNumber('000500473032')).toBe('R-0005-00473032');
    expect(normalizeRemitoNumber('R-5-473032')).toBe('R-0005-00473032');
    expect(normalizeRemitoNumber('5-473032')).toBe('R-0005-00473032');
    expect(normalizeRemitoNumber('R 0005 00473032')).toBe('R-0005-00473032');
    expect(normalizeRemitoNumber('1766310')).toBeNull();
    expect(normalizeRemitoNumber('2220014')).toBeNull();
    expect(normalizeRemitoNumber('')).toBeNull();
    expect(normalizeRemitoNumber(null)).toBeNull();
    expect(normalizeRemitoNumber(undefined)).toBeNull();
  });

  test('parseSafeTransaccionId acepta IDs válidos y rechaza remitos de 12 dígitos u overflow', () => {
    expect(parseSafeTransaccionId('1766310')).toBe(1766310);
    expect(parseSafeTransaccionId(2220014)).toBe(2220014);
    expect(parseSafeTransaccionId('000500505912')).toBeNull();
    expect(parseSafeTransaccionId('R-0005-00473032')).toBeNull();
    expect(parseSafeTransaccionId('9999999999')).toBeNull();
    expect(parseSafeTransaccionId('0')).toBeNull();
    expect(parseSafeTransaccionId('-5')).toBeNull();
    expect(parseSafeTransaccionId('')).toBeNull();
    expect(parseSafeTransaccionId(null)).toBeNull();
  });

  test('remitoNumbersMatch compara variantes equivalentes', () => {
    expect(remitoNumbersMatch('R-0005-00473032', 'R000500473032')).toBe(true);
    expect(remitoNumbersMatch('R-0005-00473032', '0005-00473032')).toBe(true);
    expect(remitoNumbersMatch('R-0005-00473032', '000500473032')).toBe(true);
    expect(remitoNumbersMatch('R-0005-00473032', 'R-0005-00473033')).toBe(false);
    expect(remitoNumbersMatch('1766310', '1766310')).toBe(true);
    expect(remitoNumbersMatch('', 'R-0005-00473032')).toBe(false);
    expect(remitoNumbersMatch(null, 'R-0005-00473032')).toBe(false);
  });

  test('findMatchingRemitoInList resuelve por ID, comprobante normalizado y secuencia única', () => {
    const list = [
      { Id_transaccion_remito: 2220014, Numeroremito: 'R-0005-00505912' },
      { Id_transaccion_remito: 2220015, Numeroremito: 'R-0005-00505913' },
      { Id_transaccion_remito: 2220016, Numeroremito: 'R-0006-00000999' },
      { Id_transaccion_remito: 2220017, Numeroremito: 'R-0007-00000999' }
    ];
    expect(findMatchingRemitoInList('2220014', list)?.Numeroremito).toBe('R-0005-00505912');
    expect(findMatchingRemitoInList('000500505912', list)?.Id_transaccion_remito).toBe(2220014);
    expect(findMatchingRemitoInList('0005-00505912', list)?.Id_transaccion_remito).toBe(2220014);
    expect(findMatchingRemitoInList('R000500505912', list)?.Id_transaccion_remito).toBe(2220014);
    expect(findMatchingRemitoInList('505912', list)?.Numeroremito).toBe('R-0005-00505912');
    expect(findMatchingRemitoInList('999', list)).toBeNull();
    expect(findMatchingRemitoInList('', list)).toBeNull();
    expect(findMatchingRemitoInList('2220014', [])).toBeNull();
    expect(findMatchingRemitoInList('555', [{ Id_transaccion_remito: 1, Numeroremito: 'SIN-FORMATO' }])).toBeNull();
  });
});
