import {
  normalizeRemitoNumber,
  parseSafeTransaccionId,
  remitoNumbersMatch,
  findMatchingRemitoInList
} from '../remitoNormalizer';

describe('remitoNormalizer (client)', () => {
  test('normalizeRemitoNumber normaliza variantes de remito fiscal y descarta TransaccionId', () => {
    expect(normalizeRemitoNumber('R-0005-00473032')).toBe('R-0005-00473032');
    expect(normalizeRemitoNumber('R000500473032')).toBe('R-0005-00473032');
    expect(normalizeRemitoNumber('0005-00473032')).toBe('R-0005-00473032');
    expect(normalizeRemitoNumber('000500473032')).toBe('R-0005-00473032');
    expect(normalizeRemitoNumber('R-0050-008001')).toBe('R-0050-00008001');
    expect(normalizeRemitoNumber('005000008001')).toBe('R-0050-00008001');
    expect(normalizeRemitoNumber('5-473032')).toBe('R-0005-00473032');
    expect(normalizeRemitoNumber('1766310')).toBeNull();
    expect(normalizeRemitoNumber('2220014')).toBeNull();
    expect(normalizeRemitoNumber('')).toBeNull();
    expect(normalizeRemitoNumber(null)).toBeNull();
  });

  test('parseSafeTransaccionId distingue IDs reales de números de comprobante', () => {
    expect(parseSafeTransaccionId('1766310')).toBe(1766310);
    expect(parseSafeTransaccionId('2220014')).toBe(2220014);
    expect(parseSafeTransaccionId('000500473032')).toBeNull();
    expect(parseSafeTransaccionId('R000500473032')).toBeNull();
    expect(parseSafeTransaccionId('9999999999')).toBeNull();
    expect(parseSafeTransaccionId('0')).toBeNull();
    expect(parseSafeTransaccionId(undefined)).toBeNull();
  });

  test('remitoNumbersMatch reconoce todos los equivalentes solicitados', () => {
    expect(remitoNumbersMatch('R-0005-00473032', 'R-0005-00473032')).toBe(true);
    expect(remitoNumbersMatch('R000500473032', 'R-0005-00473032')).toBe(true);
    expect(remitoNumbersMatch('0005-00473032', 'R-0005-00473032')).toBe(true);
    expect(remitoNumbersMatch('000500473032', 'R-0005-00473032')).toBe(true);
    expect(remitoNumbersMatch('000500473032', '0005-00473032')).toBe(true);
    expect(remitoNumbersMatch('000500473032', 'R-0005-00473099')).toBe(false);
    expect(remitoNumbersMatch('ABC', '')).toBe(false);
    expect(remitoNumbersMatch(null, 'R-0005-00473032')).toBe(false);
  });

  test('findMatchingRemitoInList resuelve por ID, variantes de formato y número secuencial único', () => {
    const remitos = [
      { Id_transaccion_remito: 2220014, Numeroremito: 'R-0005-00505912' },
      { Id_transaccion_remito: 2220099, Numeroremito: 'R-0005-00505999' },
      { Id_transaccion_remito: 2220100, Numeroremito: 'R-0006-00000123' },
      { Id_transaccion_remito: 2220101, Numeroremito: 'R-0007-00000123' }
    ];
    expect(findMatchingRemitoInList('2220014', remitos)?.Numeroremito).toBe('R-0005-00505912');
    expect(findMatchingRemitoInList('000500505912', remitos)?.Id_transaccion_remito).toBe(2220014);
    expect(findMatchingRemitoInList('R000500505912', remitos)?.Id_transaccion_remito).toBe(2220014);
    expect(findMatchingRemitoInList('0005-00505912', remitos)?.Id_transaccion_remito).toBe(2220014);
    expect(findMatchingRemitoInList('505912', remitos)?.Numeroremito).toBe('R-0005-00505912');
    expect(findMatchingRemitoInList('123', remitos)).toBeNull();
    expect(findMatchingRemitoInList('', remitos)).toBeNull();
    expect(findMatchingRemitoInList('2220014', null)).toBeNull();
    expect(findMatchingRemitoInList('505', [{ Id_transaccion_remito: 1, Numeroremito: 'OTRO' }])).toBeNull();
  });
});
