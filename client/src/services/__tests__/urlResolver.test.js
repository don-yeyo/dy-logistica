import { resolveApiAssetUrlWithBase } from '../urlResolver';

describe('resolveApiAssetUrlWithBase', () => {
  test('reescribe rutas /api/... usando VITE_API_URL absoluto con sufijo /api', () => {
    const rel = '/api/remitos/firmas/4/imagen?exp=1798652777&sig=abc123';
    expect(resolveApiAssetUrlWithBase(rel, 'http://localhost:5002/api')).toBe(
      'http://localhost:5002/api/remitos/firmas/4/imagen?exp=1798652777&sig=abc123'
    );
    expect(resolveApiAssetUrlWithBase(rel, 'http://localhost:5002/api/')).toBe(
      'http://localhost:5002/api/remitos/firmas/4/imagen?exp=1798652777&sig=abc123'
    );
    expect(resolveApiAssetUrlWithBase('/api', 'http://localhost:5002/api')).toBe(
      'http://localhost:5002/api'
    );
  });

  test('mantiene rutas /api/... relativas en producción cuando base es /api', () => {
    const rel = '/api/remitos/firmas/4/imagen?exp=1798652777&sig=abc123';
    expect(resolveApiAssetUrlWithBase(rel, '/api')).toBe(rel);
    expect(resolveApiAssetUrlWithBase(rel, '')).toBe(rel);
    expect(resolveApiAssetUrlWithBase(rel)).toBe(rel);
  });

  test('resuelve rutas /api/... usando origin cuando la base absoluta no termina en /api', () => {
    const rel = '/api/remitos/firmas/4/imagen?exp=1&sig=2';
    expect(resolveApiAssetUrlWithBase(rel, 'https://api.donyeyo.com.ar')).toBe(
      'https://api.donyeyo.com.ar/api/remitos/firmas/4/imagen?exp=1&sig=2'
    );
    expect(resolveApiAssetUrlWithBase(rel, 'custom-relative-base')).toBe(rel);
  });

  test('resuelve rutas /uploads/... contra el origin de una base absoluta', () => {
    expect(resolveApiAssetUrlWithBase('/uploads/foto.jpg', 'http://localhost:5002/api')).toBe(
      'http://localhost:5002/uploads/foto.jpg'
    );
    expect(resolveApiAssetUrlWithBase('/uploads/foto.jpg', '/api')).toBe('/uploads/foto.jpg');
  });

  test('no modifica URLs absolutas, data: ni blob:', () => {
    expect(resolveApiAssetUrlWithBase('https://cdn.ejemplo.com/a.jpg', 'http://localhost:5002/api')).toBe(
      'https://cdn.ejemplo.com/a.jpg'
    );
    expect(resolveApiAssetUrlWithBase('data:image/png;base64,AAAA', 'http://localhost:5002/api')).toBe(
      'data:image/png;base64,AAAA'
    );
    expect(resolveApiAssetUrlWithBase('blob:http://localhost:3000/123', 'http://localhost:5002/api')).toBe(
      'blob:http://localhost:3000/123'
    );
  });

  test('maneja entradas vacías, no-string, relativas simples y base malformada de forma segura', () => {
    expect(resolveApiAssetUrlWithBase(null, 'http://localhost:5002/api')).toBe('');
    expect(resolveApiAssetUrlWithBase(undefined, 'http://localhost:5002/api')).toBe('');
    expect(resolveApiAssetUrlWithBase('   ', 'http://localhost:5002/api')).toBe('');
    expect(resolveApiAssetUrlWithBase('img/local.png', 'http://localhost:5002/api')).toBe('img/local.png');
    expect(resolveApiAssetUrlWithBase('/uploads/foto.jpg', 'http://[invalido')).toBe('/uploads/foto.jpg');
    expect(resolveApiAssetUrlWithBase('/api/test', 'http://[invalido')).toBe('/api/test');
  });
});
